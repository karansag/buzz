#if DEBUG
    import BuzzKit
    import SwiftUI

    /// UI tests enter here instead of the production root. Even a
    /// misspelled sample argument must never fall back to a stored hub.
    struct Sample: View {
        let name: String
        @State private var hub = Hub.preview(
            SampleData.snapshot, unread: ["Dewdrop": 1, "Daybreak": 1],
            comments: [42: SampleData.comments], screens: ["Dewdrop": SampleData.screen]
        )

        @State private var settings = false
        @State private var texts = Hub.preview(SampleData.texts, comments: [42: SampleData.comments])
        @State private var formulas = Hub.preview(SampleData.formulas)
        @State private var limits = Hub.preview(SampleData.limits)

        var body: some View {
            content.buzzTheme(
                name.hasPrefix("light") ? BuzzTheme.all.first(where: \.light)! : BuzzTheme.all[0])
        }

        @ViewBuilder private var content: some View {
            switch name {
            case "connect":
                ConnectView { _ in }
            case "resize":
                GeometryReader { size in
                    Home(hub: hub, changeHub: {})
                        .frame(width: size.size.width > 900 ? size.size.width : 390)
                        .frame(maxWidth: .infinity)
                }
            case "large":
                Home(hub: hub, changeHub: {}).dynamicTypeSize(.accessibility3)
            case "agents", "light":
                Home(hub: hub, changeHub: {})
            case "usage":
                Home(hub: hub) { settings = true }
                    .sheet(isPresented: $settings) {
                        ConnectView(previous: "https://hub.example", settings: { DataSettings(hub: hub) }, connect: { _ in })
                    }
                    // An interrupted switch test cannot affect other sample screens.
                    .defaultAppStorage(UserDefaults(suiteName: "BuzzUsageSample")!)
            case "exercise", "exercise-chat", "exercise-thread", "exercise-voice", "exercise-voice-slow", "exercise-late", "exercise-listen", "exercise-silent", "exercise-resize", "passage-pages", "passage-end", "files", "light-files", "stuck-files", "exercise-tasks":
                Exercise(name: name)
            case "waiting":
                Home(hub: hub, tab: .waiting, changeHub: {})
            case "tasks":
                Home(hub: hub, tab: .tasks, changeHub: {})
            case "chat", "light-chat":
                SampleChat(hub: hub)
            case "text", "light-text":
                SampleChat(hub: texts, path: [.chat("Seedling")])
            case "math", "light-math", "math-limits":
                SampleChat(hub: name == "math-limits" ? limits : formulas, path: [.chat("Seedling")])
            case "large-math":
                SampleChat(hub: formulas, path: [.chat("Seedling")]).dynamicTypeSize(.accessibility3)
            case "large-text":
                SampleChat(hub: texts, path: [.chat("Seedling")]).dynamicTypeSize(.accessibility3)
            case "passage":
                NavigationStack {
                    PassageFrame(hub: texts, agent: "Seedling", target: 1290) { MessageRow(hub: texts, message: $0, showTime: true) }
                }
            case "text-thread":
                NavigationStack { ThreadView(hub: texts, id: 42) }
            case "text-waiting":
                Home(hub: texts, tab: .waiting, changeHub: {})
            case "thread":
                NavigationStack { ThreadView(hub: hub, id: 42) }
            case "screen":
                NavigationStack { Terminal(hub: hub, agent: "Dewdrop") }
            default:
                Text("Unknown sample")
            }
        }
    }

    // Start at the detail with a real back stack, independent of tapping a list row.
    private struct SampleChat: View {
        let hub: Hub
        @State var path: [Route] = [.chat("Dewdrop")]

        var body: some View {
            NavigationStack(path: $path) {
                AgentsView(hub: hub).navigationDestination(for: Route.self) { route in
                    switch route {
                    case .chat(let name): ChatView(hub: hub, agent: name)
                    case .screen(let name): Terminal(hub: hub, agent: name)
                    case .thread(let id): ThreadView(hub: hub, id: id)
                    }
                }
            }
        }
    }

    private struct Exercise: View {
        let name: String
        @State private var hub: Hub

        init(name: String) {
            self.name = name
            _hub = State(initialValue: Hub(
                try! HubAddress("https://hub.example"),
                folder: FileManager.default.temporaryDirectory.appending(path: UUID().uuidString),
                transport: name == "exercise-tasks" ? TaskExercise() : ExerciseHub(name)
            ))
        }

        var body: some View {
            Group {
                if hub.snapshot == nil {
                    ProgressView()
                } else if name == "exercise-resize" {
                    // Exercise the same live hierarchy on either side of the
                    // split threshold without depending on Stage Manager.
                    GeometryReader { size in
                        Home(hub: hub, changeHub: {})
                            .frame(width: size.size.width > 900 ? size.size.width : 390)
                            .frame(maxWidth: .infinity)
                    }
                } else if ["exercise-chat", "exercise-voice", "exercise-listen", "exercise-voice-slow", "exercise-silent", "files", "light-files", "stuck-files"].contains(name) {
                    SampleChat(hub: hub)
                } else if name == "exercise-thread" || name == "exercise-late" {
                    NavigationStack { ThreadView(hub: hub, id: 42) }
                } else if name.hasPrefix("passage-") {
                    NavigationStack {
                        PassageFrame(hub: hub, agent: "Dewdrop", target: name == "passage-end" ? 200 : 80) { MessageRow(hub: hub, message: $0, showTime: true) }
                    }
                } else if name == "exercise-tasks" {
                    Home(hub: hub, tab: .tasks, changeHub: {})
                } else {
                    Home(hub: hub, tab: .waiting, changeHub: {})
                }
            }
            .onAppear {
                let sound = SavedSound()
                if name == "exercise-listen" { sound.sample = SavedSound.longSample }
                sound.isAllowed = name != "exercise-silent"
                hub.dictation.recorder = sound
                if name == "exercise-late" { hub.addLateSample() }
                hub.start()
            }
            .task {
                if name.hasSuffix("files") { await hub.addSampleFiles() }
                if name == "stuck-files" { _ = hub.drafts.startAdding(to: .agent("Dewdrop")) } // it never comes
            }
        }
    }
#endif
