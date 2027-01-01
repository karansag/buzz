import BuzzKit
import SwiftUI

extension EnvironmentValues {
    @Entry var weeklyUsage: WeeklyUsage? = nil
}

/// Alerts belong to the active window. Never put a native field or button over a tab.
struct HubExtras: ViewModifier {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.scenePhase) private var phase
    @AppStorage("lowData") private var low = false
    @State private var usage: WeeklyUsage?
    @State private var cursor = AlertCursor()
    @State private var pending: [Message] = []

    func body(content: Content) -> some View {
        content
            .environment(\.weeklyUsage, usage)
            .onDisappear { hub.reader.stop() }
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in hub.reader.stop() }
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    await hub.dictation.look()
                    try? await Task.sleep(for: .seconds(120))
                }
            }
            .task(id: phase) {
                guard phase == .active else { return }
                #if DEBUG
                if CommandLine.arguments.contains("-buzz-sample") {
                    usage = try? JSONDecoder().decode(WeeklyUsage.self, from: Data("""
                        {"providers":[{"id":"a","label":"Brook","percent":34},
                                      {"id":"b","label":"Valley","percent":88,"severity":"warning"}]}
                        """.utf8))
                    return
                }
                #endif
                while !Task.isCancelled {
                    let next = await WeeklyUsage.refresh(usage, from: hub)
                    if Task.isCancelled { return }
                    usage = next
                    try? await Task.sleep(for: .seconds(120))
                }
            }
            .onChange(of: low, initial: true) { _, value in hub.lowData = value }
            .onChange(of: phase) { _, next in
                if next == .background {
                    cursor = AlertCursor()
                    pending.removeAll()
                }
            }
            .onChange(of: hub.snapshot?.date, initial: true) { _, _ in
                guard phase == .active, hub.connection == .live, let snapshot = hub.snapshot else { return }
                pending += cursor.take(snapshot.messages)
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let message = pending.first, phase == .active, navigator.web == nil {
                    banner(message).id(message.id)
                }
            }
    }

    private func banner(_ message: Message) -> some View {
        HStack {
            Button {
                guard pending.first?.id == message.id else { return }
                pending.removeFirst()
                navigator.task = nil
                navigator[.agents] = [.chat(message.sender)]
                navigator.page = .agents
            } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Label(message.sender, systemImage: "bell.fill").bold()
                    Text(message.text).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            Button("Dismiss", systemImage: "xmark") { pending.removeAll { $0.id == message.id } }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
        }
        .buttonStyle(.plain)
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.regularMaterial)
        .task {
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled, pending.first?.id == message.id { pending.removeAll { $0.id == message.id } }
        }
    }
}
