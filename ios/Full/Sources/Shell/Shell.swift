import BuzzKit
import SwiftUI

/// One window: a side list with a detail when there is room, else tabs.
struct Shell: View {
    let hub: Hub
    var address = ""
    let connect: (String) async throws -> Void
    @State private var navigator: Navigator
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.buzz) private var palette

    init(hub: Hub, address: String = "", navigator: Navigator = Navigator(), connect: @escaping (String) async throws -> Void) {
        self.hub = hub
        self.address = address
        self.connect = connect
        _navigator = State(initialValue: navigator)
    }

    var body: some View {
        Group {
            if width == .regular { WideShell(hub: hub) } else { NarrowShell(hub: hub) }
        }
        .inspector(isPresented: Binding(get: { navigator.task != nil }, set: { if !$0 { navigator.task = nil } })) {
            if let task = navigator.task {
                TaskPanel(hub: hub, id: task).id(task)
                    .inspectorColumnWidth(min: 300, ideal: 380, max: 520)
                    .environment(navigator)
                    .buzzTheme(palette)
            }
        }
        .sheet(isPresented: $navigator.showsSettings) {
            ConnectView(previous: address, connect: connect)
                .safeAreaInset(edge: .bottom) { DataSettings(hub: hub) }
                .buzzTheme(palette)
        }
        .fullScreenCover(isPresented: $navigator.showsWebsite, onDismiss: navigator.websiteDismissed) {
            if let name = navigator.web {
                WebTabPage(hub: hub, name: name) { navigator.showsWebsite = false }
                    .buzzTheme(palette)
                    .onDisappear(perform: navigator.websiteDisappeared)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) { ConnectionBar(hub: hub) }
        .modifier(HubExtras(hub: hub))
        .environment(navigator)
        .environment(\.openTask, TaskOpener(newest: hub.snapshot?.tasks.map(\.id).max() ?? 0) { navigator.task = $0 })
        .focusedSceneValue(navigator)
        .focusedSceneValue(\.agentWindow, AgentWindow(hub: hub, narrow: width != .regular))
    }
}

private struct WideShell: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette

    var body: some View {
        @Bindable var navigator = navigator
        NavigationSplitView(
            columnVisibility: Binding(
                get: { navigator.showsSideList ? .all : .detailOnly },
                set: { navigator.showsSideList = $0 != .detailOnly })
        ) {
            SideList(hub: hub).navigationSplitViewColumnWidth(min: 260, ideal: 300, max: 380)
        } detail: {
            NavigationStack(path: $navigator.detail) {
                Group {
                    switch navigator.place {
                    case .page(let page): PageView(hub: hub, page: page)
                    case .agent(let name): AgentPage(hub: hub, name: name)
                    case nil:
                        ContentUnavailableView("Choose an agent", systemImage: "person.2")
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .background(palette.bg)
                    }
                }
                .routes(hub)
            }
            // Each place has its own scroll position and its own path.
            .id(navigator.place)
        }
        .navigationSplitViewStyle(.balanced)
    }
}

private struct NarrowShell: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator

    var body: some View {
        @Bindable var navigator = navigator
        TabView(selection: $navigator.page) {
            ForEach(Navigator.Page.allCases, id: \.self) { page in
                Tab(page.title, systemImage: page.symbol, value: page) {
                    NavigationStack(path: Binding(get: { navigator[page] }, set: { navigator[page] = $0 })) {
                        PageView(hub: hub, page: page).routes(hub)
                    }
                }
                .badge(page == .overview ? hub.waitingCount : 0)
            }
        }
    }
}

/// What a page shows at its start.
private struct PageView: View {
    let hub: Hub
    let page: Navigator.Page

    var body: some View {
        switch page {
        case .overview: OverviewPage(hub: hub)
        case .agents: AgentsPage(hub: hub)
        case .chats: ChatsPage(hub: hub)
        case .tasks: TasksPage(hub: hub)
        case .more: MorePage(hub: hub)
        }
    }
}

extension View {
    fileprivate func routes(_ hub: Hub) -> some View {
        navigationDestination(for: Navigator.Route.self) { route in
            switch route {
            case .chat(let name): AgentPage(hub: hub, name: name)
            case .passage(let name, let id): PassagePage(hub: hub, name: name, target: id)
            case .screen(let name): TerminalPage(hub: hub, name: name)
            }
        }
    }

    /// Text is hard to read over the whole width of an iPad.
    func readingWidth(_ most: CGFloat = 780) -> some View {
        frame(maxWidth: most).frame(maxWidth: .infinity)
    }
}

extension Navigator.Page {
    var title: String {
        switch self {
        case .overview: "Overview"
        case .agents: "Agents"
        case .chats: "Chats"
        case .tasks: "Tasks"
        case .more: "More"
        }
    }

    var symbol: String {
        switch self {
        case .overview: "tray"
        case .agents: "person.2"
        case .chats: "bubble.left.and.bubble.right"
        case .tasks: "checklist"
        case .more: "ellipsis"
        }
    }
}

extension Hub {
    /// What waits for the owner: questions, and screens that ask or are stuck.
    var waitingCount: Int { questions.count + (snapshot?.screenAlerts.count ?? 0) }
}

private struct ConnectionBar: View {
    @Environment(\.buzz) private var palette
    let hub: Hub

    var body: some View {
        switch hub.connection {
        case .live: EmptyView()
        case .connecting: bar("Connecting…")
        case .away(_, let why): bar(why.localizedDescription + (hub.mayNeedTailscale ? " Check that Tailscale is on." : ""))
        }
    }

    private func bar(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(text, systemImage: "wifi.exclamationmark")
            if let date = hub.snapshot?.date {
                Text("Last updated \(date, style: .relative) ago").foregroundStyle(palette.textDim)
            }
        }
        .font(.footnote)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.alert.opacity(0.15))
        .background(palette.bg)
    }
}

/// The menus and the keys of a hardware keyboard. Holding Cmd shows them.
struct PageCommands: Commands {
    @FocusedValue(\.agentWindow) private var window
    @FocusedValue(Navigator.self) private var navigator: Navigator?

    var body: some Commands {
        SidebarCommands()
        CommandGroup(replacing: .appSettings) {
            Button("Settings…") { navigator?.showsSettings = true }
                .keyboardShortcut(",")
                .disabled(isOff)
        }
        CommandMenu("Go") {
            Button("Find an Agent") { navigator?.find(narrow: window?.narrow ?? true) }
                .keyboardShortcut("k")
                .disabled(navigator?.canFind(narrow: window?.narrow ?? true) != true)
            Divider()
            page(.overview, "1")
            page(.chats, "2")
            page(.tasks, "3")
            Divider()
            neighbor(forward: false)
            neighbor(forward: true)
            Divider()
            Button("Close Task") { navigator?.task = nil }
                .keyboardShortcut("w", modifiers: [.command, .shift])
                .disabled(navigator?.task == nil)
        }
    }

    /// A website tab stands alone: no native field may open beside it.
    private var isOff: Bool { navigator == nil || navigator?.web != nil }

    private func neighbor(forward: Bool) -> some View {
        let narrow = window?.narrow ?? true
        let current = navigator?.currentChat(narrow: narrow)
        let next = current.flatMap { window?.hub.snapshot?.neighbor(of: $0, forward: forward) }
        return Button(forward ? "Next Team Member" : "Previous Team Member") {
            if let current, let next { navigator?.switchAgent(from: current, to: next, narrow: narrow) }
        }
        .keyboardShortcut(forward ? .rightArrow : .leftArrow, modifiers: [.command, .option])
        .disabled(next == nil)
    }

    private func page(_ page: Navigator.Page, _ key: KeyEquivalent) -> some View {
        Button(page.title) { navigator?.open(page) }
            .keyboardShortcut(key)
            .disabled(isOff)
    }
}
