import ManagedSettings

/// Handles the shield's buttons. "Answer a question" remembers which app was tapped and sends a
/// notification that opens GMAT Coach on a question; the shield stays up until it's answered right.
class ShieldActionExtension: ShieldActionDelegate {
    override func handle(action: ShieldAction, for application: ApplicationToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        respond(action, completionHandler) { Gate.rememberTap(app: application) }
    }

    override func handle(action: ShieldAction, for webDomain: WebDomainToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        respond(action, completionHandler) { Gate.rememberTap(domain: webDomain) }
    }

    override func handle(action: ShieldAction, for category: ActivityCategoryToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        respond(action, completionHandler) { Gate.rememberTap() }
    }

    private func respond(_ action: ShieldAction, _ completionHandler: @escaping (ShieldActionResponse) -> Void, remember: () -> Void) {
        switch action {
        case .primaryButtonPressed:
            remember()
            Gate.notifyToAnswer()
            completionHandler(.defer)
        case .secondaryButtonPressed:
            completionHandler(.close)
        @unknown default:
            completionHandler(.close)
        }
    }
}
