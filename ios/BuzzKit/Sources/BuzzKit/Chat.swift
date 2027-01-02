import Foundation
import Observation

/// One agent’s history with the owner or with other agents, with independent cursors.
@MainActor @Observable public final class Chat: Identifiable {
    public let name: String
    /// Without a gap, oldest first. The texts still on their way are in `outgoing`.
    public private(set) var messages: [Message] = []
    public private(set) var hasOlder = true
    public private(set) var isLoading = false
    /// Why the last load failed.
    public private(set) var problem: HubError?

    private let scope: HubClient.Scope
    @ObservationIgnored private let client: HubClient?
    @ObservationIgnored private let outbox: Outbox
    /// All messages of the hub up to this id are here, or are older than the first.
    @ObservationIgnored private var knownThrough = 0
    /// How many views show it. When an iPad turns, or with a second window, a
    /// new view opens it before the old one closes it.
    @ObservationIgnored private var views = 0
    private var isOpen: Bool { views > 0 }

    static let page = 60
    static let enough = 30

    nonisolated public let id: String

    init(_ name: String, hub: Hub, scope: HubClient.Scope = .owner) {
        id = scope == .owner ? name : "peers:" + name
        self.scope = scope
        self.name = name
        client = hub.isPreview ? nil : hub.client
        outbox = hub.outbox
        if let snapshot = hub.snapshot { take(snapshot) }
        if hub.isPreview { hasOlder = false }
    }

    /// Texts that the hub does not show yet, oldest first.
    public var outgoing: [OutgoingItem] {
        guard scope == .owner else { return [] }
        let shown = Set(messages.compactMap(\.clientID))
        return outbox.items(for: .agent(name)).filter { !shown.contains($0.id) }
    }

    /// The chat is on the screen: load enough to fill it.
    public func open() async {
        views += 1
        if messages.count < Self.enough { await loadOlder() }
    }

    public func close() { views = max(0, views - 1) }

    public func loadOlder() async {
        guard hasOlder, !isLoading, let client else { return }
        isLoading = true
        defer { isLoading = false }
        let first = messages.first?.id
        do {
            let page = try await client.history(with: name, first.map { .before($0) } ?? .newest, limit: Self.page, scope: scope)
            // A gap may have started the chat anew meanwhile.
            guard messages.first?.id == first || first == nil else { return }
            let known = Set(messages.map(\.id))
            messages = (page.messages.filter { includes($0) && !known.contains($0.id) } + messages).sorted { $0.id < $1.id }
            knownThrough = max(knownThrough, messages.last?.id ?? 0)
            hasOlder = page.hasMore
            problem = nil
        } catch is CancellationError {} catch { problem = HubError(error) }
    }

    private func includes(_ message: Message) -> Bool {
        guard message.sender == name || message.recipient == name else { return false }
        let owner = message.isFromOwner || message.recipient == Message.owner
        return scope == .owner ? owner : !owner
    }

    func take(_ snapshot: Snapshot) {
        guard let oldest = snapshot.messages.map(\.id).min(), let newest = snapshot.messages.map(\.id).max() else { return }
        let mine = snapshot.messages.filter { includes($0) }
        if knownThrough > 0, oldest <= knownThrough + 1 {
            var all = messages, isNew = false
            for message in mine {
                if let i = all.lastIndex(where: { $0.id == message.id }) {
                    if all[i].revision < message.revision { all[i] = message; isNew = true }
                } else if message.id > knownThrough || message.id > all.first?.id ?? .max {
                    all.append(message)
                    isNew = true
                }
            }
            if isNew { messages = all.sorted { $0.id < $1.id } }
        } else {
            // Something may be missing in between: start again from here.
            messages = mine.sorted { $0.id < $1.id }
            hasOlder = true
            if isOpen, messages.count < Self.enough { Task { await loadOlder() } }
        }
        knownThrough = max(knownThrough, newest)
    }

    func show(_ messages: [Message]) {
        self.messages = messages
        hasOlder = false
    }
}
