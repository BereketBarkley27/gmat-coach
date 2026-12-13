import FamilyControls
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var picking = false
    @State private var draft = FamilyActivitySelection()

    var body: some View {
        NavigationStack {
            List {
                if !model.authorized {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Ask a GMAT question before your apps")
                                .font(.headline)
                            Text("Pick apps like Instagram or YouTube. Each time you open one, it stays covered until you answer a GMAT question correctly, then it opens for a few minutes.")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                            Button("Allow Screen Time access") { Task { await model.requestAccess() } }
                                .buttonStyle(.borderedProminent)
                                .padding(.top, 4)
                            if let error = model.setupError {
                                Text(error).font(.footnote).foregroundStyle(.red)
                            }
                        }
                        .padding(.vertical, 6)
                    }
                } else {
                    Section {
                        Button {
                            draft = model.selection
                            picking = true
                        } label: {
                            HStack {
                                Label("Choose apps", systemImage: "apps.iphone")
                                Spacer()
                                Text(model.gatedCount == 0 ? "None yet" : "\(model.gatedCount) chosen")
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Toggle("Ask before opening them", isOn: Binding(get: { model.enabled }, set: { model.setEnabled($0) }))
                            .disabled(model.gatedCount == 0)
                        Picker("After a right answer, open for", selection: Binding(get: { model.unlockMinutes }, set: { model.setMinutes($0) })) {
                            ForEach(Gate.unlockChoices, id: \.self) { Text("\($0) min").tag($0) }
                        }
                    } header: {
                        Text("Apps that ask a question")
                    } footer: {
                        Text("A wrong answer shows you the trap it fell for, then another question. Making this stricter works right away; making it easier waits 15 minutes.")
                    }

                    if let loosen = model.loosen {
                        LoosenSection(loosen: loosen)
                    }
                }

                Section("Practice") {
                    Button { model.screen = .question } label: { Label("Answer one question", systemImage: "questionmark.circle") }
                    Button { model.screen = .practice } label: { Label("Practice a set", systemImage: "list.number") }
                    Button { model.screen = .progress } label: { Label("Progress and mistakes", systemImage: "chart.bar") }
                }

                Section {
                } footer: {
                    Text("Questions are original practice items. GMAT™ is a trademark of the Graduate Management Admission Council (GMAC), which doesn't endorse this app.")
                }
            }
            .navigationTitle("GMAT Coach")
            .familyActivityPicker(isPresented: $picking, selection: $draft)
            .onChange(of: picking) { _, open in if !open { model.choose(draft) } }
        }
        .fullScreenCover(item: $model.screen) { screen in
            QuestionScreen(screen: screen)
        }
    }
}

/// A change that makes apps easier to open, counting down to when it can be confirmed.
private struct LoosenSection: View {
    @EnvironmentObject private var model: AppModel
    let loosen: Gate.Loosen

    var body: some View {
        Section {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let left = loosen.readyIn(now: context.date)
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(changes, id: \.self) { Label($0, systemImage: "clock") }
                    if left > 0 {
                        Text("You can confirm in \(Self.clock(left))")
                            .font(.headline.monospacedDigit())
                    } else {
                        Button("Confirm now") { model.confirmLoosen() }
                            .buttonStyle(.borderedProminent)
                        Text("Come back by \(expiry) or it's dropped.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.vertical, 4)
                .onChange(of: left == 0) { _, _ in model.refreshLoosen() }
            }
            Button("Cancel this change", role: .destructive) { model.cancelLoosen() }
        } header: {
            Text("Waiting change")
        } footer: {
            Text("Changes that make it easier to open your apps wait 15 minutes, then you have until an hour after asking to confirm them. Still want it then? Confirm it.")
        }
    }

    private var changes: [String] {
        var out: [String] = []
        if loosen.disable { out.append("Stop asking before apps open") }
        if let s = loosen.selection {
            let n = s.applicationTokens.count + s.categoryTokens.count + s.webDomainTokens.count
            out.append(n == 0 ? "Remove all chosen apps" : "Change chosen apps to \(n)")
        }
        if let m = loosen.minutes { out.append("Open for \(m) min after a right answer") }
        return out
    }

    private var expiry: String {
        loosen.requestedAt.addingTimeInterval(Gate.loosenExpiry).formatted(date: .omitted, time: .shortened)
    }

    private static func clock(_ seconds: TimeInterval) -> String {
        let s = Int(seconds.rounded(.up))
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}
