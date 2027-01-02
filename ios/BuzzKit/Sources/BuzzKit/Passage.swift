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
    /// The load that failed, for `retry`.
    @ObservationIgnored private var failed: (@MainActor () async -> Void)?
    static let page = 40

    public init(_ name: String, around target: Int, hub: Hub) {
        self.name = name
        self.target = target
        self.hub = hub
    }

    public func open() async {
        guard messages.isEmpty else { return }
        if hub.isPreview {
            // As many as the hub would give.
            let all = hub.chat(with: name).messages, middle = all.firstIndex { $0.id == target }
            messages = Array(all[max(0, (middle ?? all.count) - Self.page / 2)...].prefix(Self.page))
            isMissing = middle == nil
            return
        }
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

    /// The load that failed, once more: on the same side.
    public func retry() async { await failed?() }

    private func load(_ place: HubClient.Place, _ put: @escaping @MainActor (HubClient.History) -> Void) async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            put(try await hub.client.history(with: name, place, limit: Self.page))
            problem = nil
            failed = nil
        } catch is CancellationError {} catch {
            problem = HubError(error)
            failed = { [weak self] in await self?.load(place, put) }
        }
    }
}

/// A search in the whole chat with one agent, newest first.
@MainActor @Observable public final class ChatFind {
    public struct Match: Identifiable, Hashable, Sendable {
        public var id: Int, date: Date, isFromOwner: Bool
        /// One line around the first word.
        public var line: String
    }

    public let name: String
    public private(set) var matches: [Match] = []
    public private(set) var total = 0
    /// The words to mark.
    public private(set) var words: [String] = []
    public private(set) var isLoading = false
    public private(set) var problem: HubError?
    /// What the matches belong to. Empty: nothing was asked.
    public private(set) var text = ""

    @ObservationIgnored private let hub: Hub
    static let page = 100

    public init(_ name: String, hub: Hub) {
        self.name = name
        self.hub = hub
    }

    /// Cancel it when the owner types on.
    public func find(_ typed: String) async {
        let next = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if next != text { matches = []; total = 0; words = []; problem = nil; isLoading = false; text = next }
        guard !next.isEmpty else { return }
        if hub.isPreview {
            words = Message.searchWords(next)
            matches = hub.chat(with: name).messages.reversed().filter { message in words.allSatisfy { message.text.lowercased().contains($0) } }
                .map { Match(id: $0.id, date: $0.date, isFromOwner: $0.isFromOwner, line: Message.excerpt($0.text, around: words, most: 160)) }
            total = matches.count
            return
        }
        try? await Task.sleep(for: .milliseconds(150))
        await load(from: 0)
    }

    public func more() async {
        guard matches.count < total, !isLoading else { return }
        await load(from: matches.count)
    }

    private func load(from offset: Int) async {
        guard !Task.isCancelled else { return }
        let asked = text
        isLoading = true
        // A newer search has its own sign.
        defer { if asked == text { isLoading = false } }
        do {
            let found = try await hub.client.find(asked, with: name, limit: Self.page, offset: offset)
            guard !Task.isCancelled, asked == text else { return }
            let known = Set(offset == 0 ? [] : matches.map(\.id))
            let next = found.matches.filter { !known.contains($0.id) }.map {
                Match(id: $0.id, date: Date(timeIntervalSince1970: $0.ts), isFromOwner: $0.sender == Message.owner, line: $0.snippet)
            }
            matches = (offset == 0 ? [] : matches) + next
            total = found.total
            words = found.terms
            problem = nil
        } catch {
            guard !Task.isCancelled, asked == text else { return }
            problem = HubError(error)
        }
    }
}
