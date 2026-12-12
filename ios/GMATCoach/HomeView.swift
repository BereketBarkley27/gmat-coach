import FamilyControls
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var picking = false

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
                        Text("A wrong answer shows you the trap it fell for, then another question.")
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
            .familyActivityPicker(isPresented: $picking, selection: $model.selection)
            .onChange(of: model.selection) { _, _ in model.saveSelection() }
        }
        .fullScreenCover(item: $model.screen) { screen in
            QuestionScreen(screen: screen)
        }
    }
}
