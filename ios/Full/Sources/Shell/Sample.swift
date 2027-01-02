#if DEBUG
    import BuzzKit
    import SwiftUI

    /// Invented data for the UI tests and pictures (`-buzz-sample NAME`). It
    /// never reads a saved address and never falls back to a real hub.
    struct Sample: View {
        let name: String
        @State private var hub: Hub
        @State private var navigator: Navigator

        init(name: String) {
            self.name = name
            if name.hasPrefix("exercise") {
                _hub = State(initialValue: Hub(
                    try! HubAddress("https://hub.example"),
                    folder: FileManager.default.temporaryDirectory.appending(path: UUID().uuidString), transport: name == "exercise-tasks" ? TaskExercise() : ExerciseHub(name)))
            } else {
                var data = SampleData.snapshot
                data.supervisor = "Daybreak"
                data.tabs = ["garden"]
                data.agents[1].facts.ownerNote = "Ask before changing the gauge"
                data.agents[0].activity.contextPercent = 41
                data.agents[4].activity.error = "The model is overloaded"
                // Each part adds its own in its own file.
                data.addTaskSamples()
                data.addChatSamples()
                data.addAgentSamples()
                if name == "more-questions" {
                    data = Snapshot(agents: data.agents, questions: [
                        Question(agent: "Dewdrop", text: SampleData.question, message: SampleData.messages[3])
                    ])
                }
                _hub = State(initialValue: Hub.preview(
                    data, unread: ["Dewdrop": 1, "Daybreak": 1], comments: [42: SampleData.comments], screens: ["Dewdrop": SampleData.screen]))
            }
            let start: Navigator = switch name {
            case "chat", "light-chat", "exercise-chat", "exercise-voice", "exercise-files": Navigator(.agents, path: [.chat("Dewdrop")])
            case "text": Navigator(.agents, path: [.chat("Seedling")])
            case "agents": Navigator(.agents)
            case "terminal": Navigator(.agents, path: [.chat("Dewdrop"), .screen("Dewdrop")])
            case "chats": Navigator(.chats)
            case "tasks", "exercise-tasks", "exercise-late": Navigator(.tasks)
            default: Navigator(.overview)
            }
            if name == "exercise-late" { start.task = 42 }
            _navigator = State(initialValue: start)
        }

        var body: some View {
            Shell(hub: hub, address: "https://hub.example", navigator: navigator) { _ in }
                .dynamicTypeSize(ProcessInfo.processInfo.arguments.contains("-largest-text") ? .accessibility5... : .xSmall...)
                .buzzTheme(name.hasPrefix("light") ? BuzzTheme.all.first(where: \.light)! : BuzzTheme.all[0])
                .onAppear {
                    if name == "exercise-voice" || name == "exercise-late" { hub.dictation.recorder = SavedSound() }
                    if name == "exercise-late" { hub.addLateSample() }
                    hub.start()
                }
                .task {
                    if name == "exercise-files" { await hub.addSampleFiles() }
                    if name == "exercise-tasks" { try? await hub.attach(Data("meadow,mm\nnorth,4.1\n".utf8), name: "rain.csv", to: .newTask(.anywhere)) }
                }
                .onChange(of: name == "more-questions" && !hub.drafts[.answer(agent: "Dewdrop", message: 34)].isBlank) { _, began in
                    guard began, var data = hub.snapshot else { return }
                    data.questions = (40...51).map { id in
                        let message = Message(id: id, from: "Dewdrop", "Include batch \(id)?")
                        return Question(agent: message.sender, text: message.text, message: message)
                    }
                    hub.replacePreview(data)
                }
                // XCTest waits for animations before tapping the underlying button.
                // Request Settings as soon as dismissal starts in this sample.
                .onChange(of: navigator.showsWebsite) { _, showing in
                    if name == "website-settings", !showing { navigator.showsSettings = true }
                }
        }
    }
#endif
