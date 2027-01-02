import BuzzKit
import Combine
import SwiftUI

enum Route: Hashable {
    case chat(String)
    case screen(String)
    case thread(Int)
}

enum SectionTab: String, CaseIterable {
    case agents = "Agents"
    case waiting = "Waiting"
    case tasks = "Tasks"
    case usage = "Usage"

    var symbol: String {
        switch self {
        case .agents: "person.2"
        case .waiting: "tray"
        case .tasks: "checklist"
        case .usage: "chart.bar"
        }
    }
}

struct Home: View {
    let hub: Hub
    let changeHub: () -> Void
    @State private var tab: SectionTab
    @AppStorage("lowData") private var low = false
    @State private var typing = false
    @State private var account: String?
    @Environment(\.buzz) private var palette

    init(hub: Hub, tab: SectionTab = .agents, changeHub: @escaping () -> Void) {
        self.hub = hub
        self.changeHub = changeHub
        _tab = State(initialValue: tab)
    }

    var body: some View {
        Group {
            if UIDevice.current.userInterfaceIdiom == .pad {
                TabletHome(hub: hub, tab: tab, account: $account) { split in lists(split: split) }
            } else {
                lists(split: false)
            }
        }
        .onChange(of: low, initial: true) { _, value in hub.lowData = value }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            typing = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            typing = false
        }
    }

    private func lists(split: Bool) -> some View {
        TabView(selection: $tab) {
            Tab("Agents", systemImage: "person.2", value: SectionTab.agents) {
                stack {
                    AgentsView(hub: hub)
                        .toolbar {
                            ToolbarItem(placement: .topBarLeading) {
                                Button("Settings", systemImage: "gearshape", action: changeHub)
                            }
                        }
                }
            }
            Tab("Waiting", systemImage: "tray", value: SectionTab.waiting) {
                stack { WaitingView(hub: hub) }
            }
            Tab("Tasks", systemImage: "checklist", value: SectionTab.tasks) {
                stack { TasksView(hub: hub) }
            }
            Tab("Usage", systemImage: "chart.bar", value: SectionTab.usage) {
                stack {
                    UsagePage(hub: hub, selected: $account, part: split ? .picker : .all)
                }
            }
        }
    }

    private func stack<Root: View>(@ViewBuilder _ root: () -> Root) -> some View {
        NavigationStack {
            root()
                .safeAreaInset(edge: .bottom, spacing: 0) { if !typing { tabs } }
                .navigationDestination(for: Route.self) { route in
                    route.detail(hub)
                }
        }
        .toolbar(.hidden, for: .tabBar)
    }

    private var tabs: some View {
        HStack(spacing: 0) {
            ForEach(SectionTab.allCases, id: \.self) { item in
                let count = item == .waiting ? hub.questions.count + (hub.snapshot?.screenAlerts.count ?? 0) : 0
                Button {
                    tab = item
                } label: {
                    VStack(spacing: 3) {
                        Image(systemName: item.symbol)
                            .environment(\.symbolVariants, tab == item ? .fill : .none)
                            .overlay(alignment: .topTrailing) {
                                if count > 0 {
                                    Text("\(count)")
                                        .font(.system(.caption2, design: .monospaced).bold())
                                        .foregroundStyle(palette.onAccent)
                                        .padding(.horizontal, 4)
                                        .frame(minWidth: 16, minHeight: 16)
                                        .background(palette.accent, in: Capsule())
                                        .fixedSize().offset(x: 14, y: -5)
                                }
                            }
                        Text(item.rawValue).font(.system(.caption, design: .monospaced))
                            .lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .foregroundStyle(tab == item ? palette.accent : palette.textDim)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(item.rawValue)
                .accessibilityValue(count > 0 ? String(count) : "")
                .accessibilityAddTraits(tab == item ? .isSelected : [])
                .accessibilityIdentifier("tab-\(item.rawValue)")
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .padding(.vertical, 6)
        .background(palette.bg2)
        .overlay(alignment: .top) { palette.line.frame(height: 1) }
    }
}

extension Route {
    @MainActor
    @ViewBuilder func detail(_ hub: Hub) -> some View {
        switch self {
        case .chat(let agent): ChatView(hub: hub, agent: agent)
        case .thread(let id): ThreadView(hub: hub, id: id)
        case .screen(let agent): Terminal(hub: hub, agent: agent)
        }
    }
}

extension EnvironmentValues {
    @Entry var returnedRows: [SectionTab: Route] = [:]
    @Entry var sidebarSelection: Binding<Route?>? = nil
}

// Scope the reader to one list. At the split threshold the selection
// changes visibility before the list has its new dimensions.
struct RevealSelection: ViewModifier {
    @Environment(\.sidebarSelection) private var selection
    @Environment(\.returnedRows) private var returned
    let tab: SectionTab

    private func reveal(_ route: Route?, in reader: ScrollViewProxy, anchor: UnitPoint?) {
        switch (tab, route) {
        case (.agents, .chat(let name)): reader.scrollTo(name, anchor: anchor)
        case (.tasks, .thread(let id)): reader.scrollTo(id, anchor: anchor)
        default: break
        }
    }

    @ViewBuilder func body(content: Content) -> some View {
        if let selection {
            ScrollViewReader { reader in
                content.onGeometryChange(for: CGSize.self) { $0.size } action: { old, size in
                    guard size.width > 0, size.height > 0 else { return }
                    let anchor: UnitPoint? = old.width == size.width ? nil : .center
                    reveal(selection.wrappedValue, in: reader, anchor: anchor)
                }
                .onChange(of: returned[tab]) { _, route in
                    reveal(route, in: reader, anchor: .center)
                }
            }
        } else {
            content
        }
    }
}

struct SidebarLink<Label: View>: View {
    let value: Route
    @ViewBuilder let label: () -> Label
    @Environment(\.sidebarSelection) private var selection
    @Environment(\.buzz) private var palette

    var body: some View {
        if let selection {
            let selected = selection.wrappedValue == value
            Button {
                UIApplication.shared.sendAction(
                    #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                selection.wrappedValue = value
            } label: {
                label().contentShape(Rectangle())
            }
            .listRowBackground(selected ? palette.panel : palette.bg)
            .accessibilityAddTraits(selected ? .isSelected : [])
        } else {
            NavigationLink(value: value, label: label)
        }
    }
}

/// Change widths in place. Replacing a chat while the keyboard is up
/// would resign its field and close its live updates during a resize.
private struct TabletHome<Lists: View>: View {
    let hub: Hub
    let tab: SectionTab
    @Binding var account: String?
    @ViewBuilder let lists: (Bool) -> Lists
    @Environment(\.buzz) private var palette
    @State private var selected: [SectionTab: Route] = [:]
    @State private var resized: Set<SectionTab> = []
    @State private var returned: [SectionTab: Route] = [:]

    var body: some View {
        GeometryReader { space in
            let width = space.size.width
            let split = width >= 720
            let sidebar = split ? min(440, max(340, width * 0.38)) : width
            let selection = Binding<Route?>(
                get: { selected[tab] },
                set: {
                    selected[tab] = $0
                    resized.remove(tab)
                    returned[tab] = nil
                })
            HStack(spacing: 0) {
                let showingList = split || selection.wrappedValue == nil
                lists(split)
                    .environment(\.sidebarSelection, selection)
                    .environment(\.returnedRows, returned)
                    .environment(\.horizontalSizeClass, .compact)
                    .frame(width: sidebar)
                    .frame(width: showingList ? sidebar : 0)
                    .clipped()
                    .background { palette.bg2.ignoresSafeArea(.container, edges: .vertical) }
                    .opacity(showingList ? 1 : 0)
                    .allowsHitTesting(showingList)
                    .accessibilityHidden(!showingList)
                    .disabled(!showingList)
                if split { palette.line.frame(width: 1) }
                if let route = selection.wrappedValue {
                    NavigationStack {
                        route.detail(hub)
                            .toolbar {
                                if !split {
                                    ToolbarItem(placement: .topBarLeading) {
                                        Button(tab.rawValue, systemImage: "chevron.backward") {
                                            // Ordinary Back keeps the exact scroll position.
                                            if resized.remove(tab) != nil { returned[tab] = route }
                                            selected[tab] = nil
                                        }
                                        .accessibilityIdentifier("back-to-list")
                                    }
                                }
                            }
                            .navigationDestination(for: Route.self) { next in next.detail(hub) }
                    }
                    .id(route)
                    .frame(maxWidth: .infinity)
                } else if split, tab == .usage {
                    NavigationStack { UsagePage(hub: hub, selected: $account, part: .details) }
                        .frame(maxWidth: .infinity)
                } else if split {
                    ContentUnavailableView(
                        tab == .tasks ? "Choose a task" : (tab == .agents ? "Choose an agent" : "Choose a conversation"),
                        systemImage: tab.symbol)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(palette.bg)
                }
            }
            .onChange(of: width) { _, _ in
                resized.formUnion(selected.keys)
            }
        }
    }
}

private struct UsagePage: View {
    let hub: Hub
    @Binding var selected: String?
    let part: UsagePanel.Part
    @Environment(\.buzz) private var palette

    var body: some View {
        ScrollView {
            UsagePanel(hub: hub, selected: $selected, part: part)
                .padding()
                .frame(maxWidth: 680)
                .frame(maxWidth: .infinity)
        }
        .refreshable { await hub.refreshUsage() }
        .buzzTitle(part == .details ? "Limits" : "Usage")
        .buzzPage(palette)
    }
}
