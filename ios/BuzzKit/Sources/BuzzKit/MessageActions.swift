import Foundation
import Observation

extension Hub {
    /// Archives keep their own id even if the original name is registered again.
    public func canMessage(_ name: String) -> Bool {
        !Self.isService(name) && agent(name) != nil && snapshot?.retired.contains { $0.id == name } != true
    }

    public func chatTitle(_ name: String) -> String {
        if let archive = snapshot?.retired.first(where: { $0.id == name }) { return "\(archive.name) (retired)" }
        return name
    }

    public func messageActions(for name: String) -> MessageActions {
        part("message actions " + name) { MessageActions(self, name) }
    }
}

extension Message {
    public var canMarkSeen: Bool {
        facts.awaitsHistory == true && facts.isInHistory != true && (status == .delivered || status == .unknown)
    }
}

/// Shared by all windows. A terminal press has no client id and must never be retried automatically.
@MainActor @Observable public final class MessageActions {
    @ObservationIgnored private weak var hub: Hub?
    private let name: String
    public private(set) var busy: Int?
    private var pressed: Int?
    private var marked: Set<Int> = []

    init(_ hub: Hub, _ name: String) {
        self.hub = hub
        self.name = name
    }

    public func canMarkSeen(_ message: Message) -> Bool {
        message.canMarkSeen && message.isFromOwner && message.recipient == name && !marked.contains(message.id) && hub?.canMessage(name) == true
    }

    /// A held message can be typed after a reply that stands below it.
    public var queuedID: Int? {
        guard let hub, hub.canMessage(name), let agent = hub.agent(name),
              agent.status == .working, agent.activity.hasQueued else { return nil }
        let chat = hub.chat(with: name)
        guard chat.outgoing.isEmpty, let index = chat.messages.lastIndex(where: { $0.isFromOwner }) else { return nil }
        let sent = chat.messages[index]
        guard sent.status == .delivered, pressed != sent.id else { return nil }
        for reply in chat.messages[(index + 1)...] where reply.sender == name {
            guard let typed = sent.facts.typed, reply.date != .distantPast, reply.date < typed else { return nil }
        }
        return sent.id
    }

    public func markSeen(_ message: Message) async throws {
        guard let hub, hub.isRunning, hub.connection == .live else { throw HubError.offline }
        guard busy == nil, canMarkSeen(message) else {
            throw HubError.refused(status: 409, "This message is no longer waiting.")
        }
        busy = message.id
        defer { busy = nil }
        try await hub.client.change("POST", "/api/messages/\(message.id)/seen")
        marked.insert(message.id)
        await hub.refresh()
    }

    public enum Delivery: Sendable { case pressed, empty }

    public func sendNow(_ message: Message) async throws -> Delivery {
        guard let hub, hub.isRunning, hub.connection == .live else { throw HubError.offline }
        guard busy == nil, message.isFromOwner, message.recipient == name, queuedID == message.id else {
            throw HubError.refused(status: 409, "This message is no longer waiting.")
        }
        busy = message.id
        defer { busy = nil }
        let result = try await hub.client.sendQueued(to: name)
        if result == .pressed { pressed = message.id }
        await hub.refresh()
        return result
    }
}

extension HubClient {
    func sendQueued(to name: String) async throws -> MessageActions.Delivery {
        struct Answer: Decodable { var ok: Bool, queued: Bool? }
        let reply = try await change("POST", "/agents/\(Self.escaped(name))/terminal", ["send_queued": true])
        guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body), answer.ok else {
            throw HubError.notConfirmed(nil)
        }
        return answer.queued == false ? .empty : .pressed
    }
}
