import Foundation

extension Hub {
    /// A hub for SwiftUI previews and pictures: it shows what it is given, uses
    /// no network and saves nothing.
    public static func preview(_ snapshot: Snapshot, connection: Connection = .live, unread: [String: Int] = [:],
                               comments: [Int: [Comment]] = [:], readers: [CommentReaders: [String]] = [:],
                               screens: [String: String] = [:], outgoing: [OutgoingItem] = [], drafts: [Destination: Draft] = [:]) -> Hub {
        let address = try! HubAddress("https://hub.example")
        let hub = Hub(address, storage: Storage(folder: nil), transport: NoNetwork(), timing: Timing(), isPreview: true)
        hub.showPreview(snapshot, connection, unread)
        for agent in snapshot.agents {
            hub.chat(with: agent.id).show(snapshot.messages.filter { [$0.sender, $0.recipient].contains(agent.id) && [$0.sender, $0.recipient].contains(Message.owner) })
        }
        for (task, list) in comments {
            let holder = snapshot.tasks.first { $0.id == task }?.assignee
            hub.thread(of: task).show(list, readers: readers.isEmpty ? [.assignee: [holder].compactMap(\.self)] : readers)
        }
        for (agent, text) in screens { hub.screen(of: agent).show(ScreenText(text)) }
        for item in outgoing { try? hub.outbox.add(item) }
        for (destination, draft) in drafts { hub.drafts[destination] = draft }
        return hub
    }

    #if DEBUG
    public func replacePreview(_ snapshot: Snapshot) {
        guard isPreview else { return }
        showPreview(snapshot, .live, [:])
    }
    #endif

    private struct NoNetwork: HubTransport {
        func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply { throw HubError.offline }
    }
}
