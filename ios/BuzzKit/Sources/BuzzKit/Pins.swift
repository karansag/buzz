import Foundation

extension Hub {
    /// The pinned messages of the owner's chat with this agent, the newest pin first.
    public func pins(with name: String) -> [Message] {
        (snapshot?.pins ?? []).filter { Set([$0.sender, $0.recipient]) == Set([name, Message.owner]) }
    }

    public func isPinned(_ message: Message) -> Bool { snapshot?.pins.contains { $0.id == message.id } ?? false }

    /// It may be repeated: the hub only sets what is asked.
    public func setPinned(_ message: Message, _ pinned: Bool) async throws(HubError) {
        do { try await client.change("POST", "/api/messages/\(message.id)/pin", ["pinned": pinned]) } catch { throw HubError(error) }
        await refresh()
    }
}

extension Message {
    /// Whose page shows it: the agent's in the owner's chats, else the one that got it.
    public var page: String { recipient == Self.owner ? sender : recipient }
}
