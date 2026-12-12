import FamilyControls
import SwiftUI

/// A question, practice set or the progress page, shown full screen.
struct QuestionScreen: View {
    let screen: AppModel.Screen
    @EnvironmentObject private var model: AppModel
    @State private var unlocked: Gate.Unlock?
    @State private var sharing: URL?

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(title).font(.subheadline.weight(.semibold))
                Spacer()
                Button("Done") { model.screen = nil }.fontWeight(.semibold)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .foregroundStyle(.white)
            .background(Color(red: 0x1e / 255, green: 0x3a / 255, blue: 0x5f / 255))

            WebPage(page: screen.page, onFinished: finished, onExport: { sharing = $0 })
                .ignoresSafeArea(edges: .bottom)
        }
        .overlay(alignment: .bottom) {
            if let unlocked { UnlockedBanner(unlock: unlocked) { model.screen = nil } }
        }
        .sheet(item: $sharing) { ShareSheet(items: [$0]) }
    }

    private var title: String {
        switch screen {
        case .gate: return "Get it right to open your app"
        case .question: return "One question"
        case .practice: return "Practice set"
        case .progress: return "Progress"
        }
    }

    private func finished(mode: String, passed: Bool) {
        guard screen == .gate, mode == "phone", passed else { return }
        let pending = Gate.pending
        if Gate.unlockPending() {
            unlocked = Gate.Unlock(app: pending?.app, domain: pending?.domain, until: Date().addingTimeInterval(TimeInterval(Gate.unlockMinutes * 60)))
        }
    }
}

private struct UnlockedBanner: View {
    let unlock: Gate.Unlock
    let done: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                if let app = unlock.app {
                    Label(app).labelStyle(.titleAndIcon)
                } else if let domain = unlock.domain {
                    Label(domain).labelStyle(.titleOnly)
                }
                Text("is open until \(unlock.until.formatted(date: .omitted, time: .shortened))")
            }
            .font(.subheadline.weight(.semibold))
            Text("Go back to it now, or keep practicing.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Button("Close", action: done).buttonStyle(.borderedProminent)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
        .padding(12)
        .padding(.bottom, 56)
    }
}

private struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}
