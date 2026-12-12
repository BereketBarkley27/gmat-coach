import ManagedSettings
import ManagedSettingsUI
import UIKit

/// The screen iPhone shows over a covered app or website.
class ShieldConfigurationExtension: ShieldConfigurationDataSource {
    override func configuration(shielding application: Application) -> ShieldConfiguration {
        make(name: application.localizedDisplayName)
    }

    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration {
        make(name: application.localizedDisplayName)
    }

    override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration {
        make(name: webDomain.domain)
    }

    override func configuration(shielding webDomain: WebDomain, in category: ActivityCategory) -> ShieldConfiguration {
        make(name: webDomain.domain)
    }

    private func make(name: String?) -> ShieldConfiguration {
        let navy = UIColor(red: 0x1e / 255, green: 0x3a / 255, blue: 0x5f / 255, alpha: 1)
        let target = name ?? "this app"
        return ShieldConfiguration(
            backgroundBlurStyle: .systemUltraThinMaterialDark,
            backgroundColor: navy,
            icon: UIImage(systemName: "graduationcap.fill")?.withTintColor(.white, renderingMode: .alwaysOriginal),
            title: ShieldConfiguration.Label(text: "GMAT question first", color: .white),
            subtitle: ShieldConfiguration.Label(
                text: "Get one question right to open \(target) for \(Gate.unlockMinutes) minutes.",
                color: UIColor(white: 0.85, alpha: 1)
            ),
            primaryButtonLabel: ShieldConfiguration.Label(text: "Answer a question", color: navy),
            primaryButtonBackgroundColor: .white,
            secondaryButtonLabel: ShieldConfiguration.Label(text: "Not now", color: .white)
        )
    }
}
