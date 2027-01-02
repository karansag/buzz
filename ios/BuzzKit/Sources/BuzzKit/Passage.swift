import Foundation
import Observation

/// The part of a chat around one message. The chat itself has no gaps, so a
/// message from long ago is not put into it.
@MainActor @Observable public final class Passage {
    public let name: String
    public let target: Int
    /// Oldest first.
    public private(set) var messages: [Message] = []
    public private(set) var hasOlder = false
    public private(set) var hasNewer = false
    public private(set) var isLoading = false
    public private(set) var problem: HubError?
    /// The hub answered, and the message is not in this chat.
    public private(set) var isMissing = false

    @ObservationIgnored private let hub: Hub
    static let page = 40

    public init(_ name: String, around target: Int, hub: Hub) {
        self.name = name
        self.target = target
        self.hub = hub
    }

    public func open() async {
        guard messages.isEmpty else { return }
        if hub.isPreview { messages = hub.chat(with: name).messages; isMissing = !messages.contains { $0.id == target }; return }
        await load(.around(target)) {
            self.messages = $0.messages
            self.hasOlder = $0.hasMore
            // The hub does not say if there are later ones: half of the page is for them.
            self.hasNewer = $0.messages.count { $0.id > self.target } >= Self.page / 2
            self.isMissing = !$0.messages.contains { $0.id == self.target }
        }
    }

    public func loadOlder() async {
        guard hasOlder, let first = messages.first?.id else { return }
        await load(.before(first)) { self.messages = $0.messages + self.messages; self.hasOlder = $0.hasMore }
    }

    public func loadNewer() async {
        guard hasNewer, let last = messages.last?.id else { return }
        await load(.after(last)) { self.messages += $0.messages; self.hasNewer = $0.hasMore }
    }

    private func load(_ place: HubClient.Place, _ put: (HubClient.History) -> Void) async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            put(try await hub.client.history(with: name, place, limit: Self.page))
            problem = nil
        } catch is CancellationError {} catch { problem = HubError(error) }
    }
}
