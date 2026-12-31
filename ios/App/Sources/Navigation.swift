import BuzzKit
import SwiftUI

enum Route: Hashable {
    case chat(String)
    case screen(String)
    case thread(Int)
}

enum SectionTab: Hashable {
    case agents, waiting, tasks
}

struct Home: View {
    let hub: Hub
    let changeHub: () -> Void
    @State private var tab: SectionTab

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
                                Button("Change hub", systemImage: "gearshape", action: changeHub)
                            }
                        }
                }
            }
            Tab("Waiting", systemImage: "tray", value: SectionTab.waiting) {
                stack {
                    WaitingView(hub: hub)
                }
            }
            .badge(hub.snapshot?.questions.count ?? 0)
            Tab("Tasks", systemImage: "checklist", value: SectionTab.tasks) {
                stack { TasksView(hub: hub) }
            }
        }
    }

    private func stack<Root: View>(@ViewBuilder _ root: () -> Root) -> some View {
        NavigationStack {
            root()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .chat(let agent): ChatView(hub: hub, agent: agent)
                    case .thread(let id): ThreadView(hub: hub, id: id)
                    case .screen(let agent): Terminal(hub: hub, agent: agent)
                    }
                }
        }
    }
}
