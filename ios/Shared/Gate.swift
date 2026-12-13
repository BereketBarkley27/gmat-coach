import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings
import UserNotifications

/// State shared by the app and its Screen Time extensions, kept in the App Group.
///
/// The chosen apps stay covered by Apple's shield. Answering a question right opens the app the
/// person tapped for `unlockMinutes`; a DeviceActivity schedule ending at that moment wakes the
/// monitor extension, which covers it again.
enum Gate {
    static let appGroup = "group.com.bereketbarkley27.gmatcoach"
    static let defaults = UserDefaults(suiteName: appGroup) ?? .standard
    static let store = ManagedSettingsStore()
    static let unlockChoices = [5, 10, 15, 30]

    private enum Key {
        static let selection = "selection"
        static let enabled = "enabled"
        static let minutes = "unlockMinutes"
        static let unlocks = "unlocks"
        static let pending = "pending"
        static let loosen = "loosen"
    }

    /// Changes that make apps easier to open wait this long, then can be confirmed until `loosenExpiry`.
    static let loosenWait: TimeInterval = 15 * 60
    static let loosenExpiry: TimeInterval = 60 * 60

    /// One app or website opened for a while after a correct answer.
    struct Unlock: Codable {
        var app: ApplicationToken?
        var domain: WebDomainToken?
        var until: Date
    }

    /// The app or website whose shield button was tapped last, waiting for a correct answer.
    struct Pending: Codable {
        var app: ApplicationToken?
        var domain: WebDomainToken?
        var at: Date
    }

    /// A requested change that makes apps easier to open: turning asking off, removing apps, or a
    /// longer unlock. It applies only when confirmed 15–60 minutes after it was asked for.
    struct Loosen: Codable, Equatable {
        var selection: FamilyActivitySelection?
        var disable: Bool = false
        var minutes: Int?
        var requestedAt: Date
        /// Time since boot when asked, so moving the clock forward doesn't skip the wait.
        var uptime: TimeInterval

        var isEmpty: Bool { selection == nil && !disable && minutes == nil }

        func readyIn(now: Date = Date(), uptimeNow: TimeInterval = ProcessInfo.processInfo.systemUptime) -> TimeInterval {
            var waited = now.timeIntervalSince(requestedAt)
            // No restart since asking: boot time can't be moved, so trust the smaller of the two.
            if uptimeNow >= uptime { waited = min(waited, uptimeNow - uptime) }
            return max(0, Gate.loosenWait - waited)
        }

        func expired(now: Date = Date()) -> Bool {
            let age = now.timeIntervalSince(requestedAt)
            return age > Gate.loosenExpiry || age < -60
        }
    }

    // MARK: Stored settings

    static var selection: FamilyActivitySelection {
        get { decode(FamilyActivitySelection.self, Key.selection) ?? FamilyActivitySelection() }
        set { encode(newValue, Key.selection) }
    }

    static var enabled: Bool {
        get { defaults.bool(forKey: Key.enabled) }
        set { defaults.set(newValue, forKey: Key.enabled) }
    }

    static var unlockMinutes: Int {
        get { let m = defaults.integer(forKey: Key.minutes); return unlockChoices.contains(m) ? m : 15 }
        set { defaults.set(newValue, forKey: Key.minutes) }
    }

    static var unlocks: [Unlock] {
        get { decode([Unlock].self, Key.unlocks) ?? [] }
        set { encode(newValue, Key.unlocks) }
    }

    static var pending: Pending? {
        get { decode(Pending.self, Key.pending) }
        set { if let newValue { encode(newValue, Key.pending) } else { defaults.removeObject(forKey: Key.pending) } }
    }

    static var loosen: Loosen? {
        get {
            guard let l = decode(Loosen.self, Key.loosen) else { return nil }
            if l.expired() { defaults.removeObject(forKey: Key.loosen); return nil }
            return l
        }
        set { if let newValue, !newValue.isEmpty { encode(newValue, Key.loosen) } else { defaults.removeObject(forKey: Key.loosen) } }
    }

    static func isSuperset(_ a: FamilyActivitySelection, of b: FamilyActivitySelection) -> Bool {
        a.applicationTokens.isSuperset(of: b.applicationTokens)
            && a.categoryTokens.isSuperset(of: b.categoryTokens)
            && a.webDomainTokens.isSuperset(of: b.webDomainTokens)
    }

    static func union(_ a: FamilyActivitySelection, _ b: FamilyActivitySelection) -> FamilyActivitySelection {
        var s = a
        s.applicationTokens.formUnion(b.applicationTokens)
        s.categoryTokens.formUnion(b.categoryTokens)
        s.webDomainTokens.formUnion(b.webDomainTokens)
        return s
    }

    static var gatedCount: Int {
        let s = selection
        return s.applicationTokens.count + s.categoryTokens.count + s.webDomainTokens.count
    }

    // MARK: Shields

    /// Covers every chosen app, category and website except the ones still unlocked.
    /// `grace` lets the monitor extension treat an unlock that ends within a few seconds as over.
    static func applyShields(now: Date = Date(), grace: TimeInterval = 0) {
        guard enabled, gatedCount > 0 else {
            store.clearAllSettings()
            return
        }
        let active = unlocks.filter { $0.until.timeIntervalSince(now) > grace }
        unlocks = active
        let openApps = Set(active.compactMap(\.app))
        let openDomains = Set(active.compactMap(\.domain))
        let s = selection

        let apps = s.applicationTokens.subtracting(openApps)
        store.shield.applications = apps.isEmpty ? nil : apps
        let domains = s.webDomainTokens.subtracting(openDomains)
        store.shield.webDomains = domains.isEmpty ? nil : domains
        if s.categoryTokens.isEmpty {
            store.shield.applicationCategories = nil
            store.shield.webDomainCategories = nil
        } else {
            store.shield.applicationCategories = .specific(s.categoryTokens, except: openApps)
            store.shield.webDomainCategories = .specific(s.categoryTokens, except: openDomains)
        }
    }

    /// Called after a correct answer. Opens the app or website the person came from.
    /// Returns false when there was nothing waiting (practice from inside the app).
    @discardableResult
    static func unlockPending(now: Date = Date()) -> Bool {
        guard let p = pending, now.timeIntervalSince(p.at) < 30 * 60, p.app != nil || p.domain != nil else {
            pending = nil
            return false
        }
        let until = now.addingTimeInterval(TimeInterval(unlockMinutes * 60))
        var list = unlocks.filter { $0.until > now }
        list.append(Unlock(app: p.app, domain: p.domain, until: until))
        unlocks = list
        pending = nil
        applyShields(now: now)
        scheduleRelock(at: until, now: now)
        return true
    }

    /// DeviceActivity schedules must be at least 15 minutes long, so a short unlock gets a window
    /// that started in the past and ends exactly when the unlock does.
    static func scheduleRelock(at end: Date, now: Date = Date()) {
        let start = min(now, end.addingTimeInterval(-16 * 60))
        let parts: Set<Calendar.Component> = [.year, .month, .day, .hour, .minute, .second]
        let calendar = Calendar.current
        let schedule = DeviceActivitySchedule(
            intervalStart: calendar.dateComponents(parts, from: start),
            intervalEnd: calendar.dateComponents(parts, from: end),
            repeats: false
        )
        let name = DeviceActivityName("relock-\(Int(end.timeIntervalSince1970))")
        try? DeviceActivityCenter().startMonitoring(name, during: schedule)
    }

    // MARK: Shield button

    static func rememberTap(app: ApplicationToken? = nil, domain: WebDomainToken? = nil) {
        pending = Pending(app: app, domain: domain, at: Date())
    }

    /// The shield can't open this app itself, so it posts a notification that does.
    static func notifyToAnswer() {
        let content = UNMutableNotificationContent()
        content.title = "Your GMAT question is ready"
        content.body = "Tap to answer. Get it right to open the app for \(unlockMinutes) minutes."
        content.sound = .default
        content.userInfo = ["gate": true]
        let request = UNNotificationRequest(identifier: "gate-question", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }

    // MARK: Storage helpers

    private static func decode<T: Decodable>(_ type: T.Type, _ key: String) -> T? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    private static func encode<T: Encodable>(_ value: T, _ key: String) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: key) }
    }
}
