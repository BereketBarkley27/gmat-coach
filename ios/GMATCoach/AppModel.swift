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
        if screen == nil, let p = Gate.pending, Date().timeIntervalSince(p.at) < 5 * 60 {
            screen = .gate
        }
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

    func saveSelection() {
        Gate.selection = selection
        if gatedCount > 0 && !enabled { setEnabled(true) } else { Gate.applyShields() }
    }

    func setEnabled(_ on: Bool) {
        enabled = on
        Gate.enabled = on
        Gate.applyShields()
    }

    func setMinutes(_ minutes: Int) {
        unlockMinutes = minutes
        Gate.unlockMinutes = minutes
    }
}
