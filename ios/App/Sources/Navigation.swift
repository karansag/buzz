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

    var symbol: String {
        switch self {
        case .agents: "person.2"
        case .waiting: "tray"
        case .tasks: "checklist"
        }
    }
}

struct Home: View {
    let hub: Hub
    let changeHub: () -> Void
    @State private var tab: SectionTab
    @State private var typing = false
    @Environment(\.buzz) private var palette

    init(hub: Hub, tab: SectionTab = .agents, changeHub: @escaping () -> Void) {
        self.hub = hub
        self.changeHub = changeHub
        _tab = State(initialValue: tab)
    }

    var body: some View {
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
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            typing = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            typing = false
        }
    }

    private func stack<Root: View>(@ViewBuilder _ root: () -> Root) -> some View {
        NavigationStack {
            root()
                .safeAreaInset(edge: .bottom, spacing: 0) { if !typing { tabs } }
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .chat(let agent): ChatView(hub: hub, agent: agent)
                    case .thread(let id): ThreadView(hub: hub, id: id)
                    case .screen(let agent): Terminal(hub: hub, agent: agent)
                    }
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
        .padding(.vertical, 6)
        .background(palette.bg2)
        .overlay(alignment: .top) { palette.line.frame(height: 1) }
    }
}
