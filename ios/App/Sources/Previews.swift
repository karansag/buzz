#if DEBUG
    import BuzzKit
    import SwiftUI

    /// Previews and UI tests enter here instead of the production root. Even a
    /// misspelled sample argument must never fall back to a stored hub.
    struct Sample: View {
        let name: String
        @State private var hub = Hub.preview(
            SampleData.snapshot, unread: ["Dewdrop": 1, "Daybreak": 1],
            comments: [42: SampleData.comments], screens: ["Dewdrop": SampleData.screen]
        )

        var body: some View {
            switch name {
            case "connect":
                ConnectView { _ in }
            case "agents":
                Home(hub: hub, changeHub: {})
            case "waiting":
                Home(hub: hub, tab: .waiting, changeHub: {})
            case "tasks":
                Home(hub: hub, tab: .tasks, changeHub: {})
            case "chat":
                NavigationStack {
                    ChatView(hub: hub, agent: "Dewdrop")
                        .navigationDestination(for: Route.self) { _ in Terminal(hub: hub, agent: "Dewdrop") }
                }
            case "thread":
                NavigationStack { ThreadView(hub: hub, id: 42) }
            case "screen":
                NavigationStack { Terminal(hub: hub, agent: "Dewdrop") }
            default:
                Text("Unknown sample")
            }
        }
    }

    @MainActor
    private func variants(_ name: String) -> some View {
        Group {
            Sample(name: name).preferredColorScheme(.light).previewDisplayName("Light")
            Sample(name: name).preferredColorScheme(.dark).previewDisplayName("Dark")
            Sample(name: name).dynamicTypeSize(.accessibility3).previewDisplayName("Large text")
        }
    }

    struct ConnectPreviews: PreviewProvider {
        static var previews: some View { variants("connect") }
    }

    struct AgentsPreviews: PreviewProvider {
        static var previews: some View { variants("agents") }
    }

    struct WaitingPreviews: PreviewProvider {
        static var previews: some View { variants("waiting") }
    }

    struct TasksPreviews: PreviewProvider {
        static var previews: some View { variants("tasks") }
    }

    struct ChatPreviews: PreviewProvider {
        static var previews: some View { variants("chat") }
    }

    struct ThreadPreviews: PreviewProvider {
        static var previews: some View { variants("thread") }
    }

    struct ScreenPreviews: PreviewProvider {
        static var previews: some View { variants("screen") }
    }
#endif
