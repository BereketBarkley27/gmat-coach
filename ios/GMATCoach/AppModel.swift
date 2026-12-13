import FamilyControls
import SwiftUI
import UserNotifications

@MainActor
final class AppModel: ObservableObject {
    static let shared = AppModel()

    enum Screen: String, Identifiable {
        case gate, question, practice, progress
        var id: String { rawValue }

        var page: String {
            switch self {
            case .gate, .question: return "index.html"
            case .practice: return "exam.html?mode=practice"
            case .progress: return "coach.html"
            }
        }
    }

    @Published var screen: Screen?
    @Published var authorized = AuthorizationCenter.shared.authorizationStatus == .approved
    @Published var selection = Gate.selection
    @Published var enabled = Gate.enabled
    @Published var unlockMinutes = Gate.unlockMinutes
    @Published var setupError: String?
    @Published var loosen = Gate.loosen
    #if DEBUG
    private var demoLoosenDone = false
    #endif

    var gatedCount: Int { selection.applicationTokens.count + selection.categoryTokens.count + selection.webDomainTokens.count }

    /// Opening the app soon after tapping a shield goes straight to the question.
    func becameActive() {
        #if DEBUG
        // Testing aid: `-screen question|practice|progress` opens that screen at launch.
        if screen == nil, let i = CommandLine.arguments.firstIndex(of: "-screen"), i + 1 < CommandLine.arguments.count {
            screen = Screen(rawValue: CommandLine.arguments[i + 1])
        }
        #endif
        authorized = AuthorizationCenter.shared.authorizationStatus == .approved
        #if DEBUG
        // Testing aid: `-demoLoosen <minutes ago>` shows the settings with a waiting change.
        if let i = CommandLine.arguments.firstIndex(of: "-demoLoosen"), i + 1 < CommandLine.arguments.count,
           let ago = Double(CommandLine.arguments[i + 1]), !demoLoosenDone {
            demoLoosenDone = true
            authorized = true
            Gate.loosen = Gate.Loosen(disable: true, minutes: 30, requestedAt: Date().addingTimeInterval(-ago * 60),
                                      uptime: ProcessInfo.processInfo.systemUptime - ago * 60)
        }
        #endif
        if screen == nil, let p = Gate.pending, Date().timeIntervalSince(p.at) < 5 * 60 {
            screen = .gate
        }
        loosen = Gate.loosen
        Gate.applyShields()
    }

    func requestAccess() async {
        setupError = nil
        do {
            try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        } catch {
            setupError = "Screen Time access wasn't turned on. You can try again, or allow it in Settings › Screen Time."
        }
        authorized = AuthorizationCenter.shared.authorizationStatus == .approved
    }

    // Making it stricter applies at once. Making it easier waits 15 minutes and must then be
    // confirmed, the same rule as the Chrome lock.

    /// Called when the app picker closes. Added apps are covered now; removed ones wait.
    func choose(_ picked: FamilyActivitySelection) {
        let current = Gate.selection
        let now = Gate.union(current, picked)
        Gate.selection = now
        selection = now
        if !Gate.isSuperset(picked, of: current) {
            request { $0.selection = picked }
        } else if var l = Gate.loosen, let waiting = l.selection {
            // Apps added while a removal waits stay covered after it's confirmed.
            var added = picked
            added.applicationTokens.subtract(current.applicationTokens)
            added.categoryTokens.subtract(current.categoryTokens)
            added.webDomainTokens.subtract(current.webDomainTokens)
            l.selection = Gate.union(waiting, added)
            Gate.loosen = l
            loosen = Gate.loosen
        }
        if gatedCount > 0 && !enabled { enabled = true; Gate.enabled = true }
        Gate.applyShields()
    }

    func setEnabled(_ on: Bool) {
        if on {
            enabled = true
            Gate.enabled = true
            request { $0.disable = false }
            Gate.applyShields()
        } else if enabled {
            request { $0.disable = true }
        }
    }

    func setMinutes(_ minutes: Int) {
        if minutes <= unlockMinutes {
            unlockMinutes = minutes
            Gate.unlockMinutes = minutes
            request { $0.minutes = nil }
        } else {
            request { $0.minutes = minutes }
        }
    }

    /// Adds to the waiting change. Anything new restarts its 15 minutes.
    private func request(_ change: (inout Gate.Loosen) -> Void) {
        let blank = Gate.Loosen(requestedAt: Date(), uptime: ProcessInfo.processInfo.systemUptime)
        var next = Gate.loosen ?? blank
        let before = next
        change(&next)
        if next != before {
            next.requestedAt = blank.requestedAt
            next.uptime = blank.uptime
        }
        Gate.loosen = next
        loosen = Gate.loosen
    }

    func confirmLoosen() {
        guard let l = Gate.loosen, l.readyIn() == 0 else { return }
        if let s = l.selection { Gate.selection = s; selection = s }
        if let m = l.minutes { Gate.unlockMinutes = m; unlockMinutes = m }
        if l.disable { Gate.enabled = false; enabled = false }
        Gate.loosen = nil
        loosen = nil
        Gate.applyShields()
    }

    func cancelLoosen() {
        Gate.loosen = nil
        loosen = nil
    }

    /// Re-reads the waiting change so it disappears once it has expired.
    func refreshLoosen() {
        let current = Gate.loosen
        if current != loosen { loosen = current }
    }
}
