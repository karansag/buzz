import Foundation
import Observation

/// The chats page: a row for each of the owner's chats. The hub searches the
/// whole history, so the phone does not need it.
@MainActor @Observable public final class ChatList {
    public struct Row: Identifiable, Hashable, Sendable {
        public var name: String
        /// How many messages the chat has.
        public var count: Int
        /// The newest message, or the newest that matches the search.
        public var message: Message
        /// How many messages match. Nil: there was no search.
        public var matches: Int?

        public var id: String { name }
    }

    /// What the rows belong to.
    public struct Request: Hashable, Sendable {
        public var text: String
        public var queensOnly: Bool
        /// The list is asked for again when one of these changes.
        var newest = 0, queens: [String] = []
        var isSame: Self { Self(text: text, queensOnly: queensOnly) }
    }

    /// Nil: not known yet.
    public private(set) var rows: [Row]?
    public private(set) var problem: HubError?
    @ObservationIgnored private var shown: Request?
    @ObservationIgnored private weak var hub: Hub?

    init(_ hub: Hub) { self.hub = hub }

    public func request(_ text: String, queensOnly: Bool) -> Request {
        let state = hub?.snapshot
        return Request(text: text.trimmingCharacters(in: .whitespacesAndNewlines), queensOnly: queensOnly,
                       newest: state?.messages.last?.id ?? 0, queens: state?.teams.compactMap(\.queen) ?? [])
    }

    /// Cancel it when the owner types on: an answer to an older text is not shown.
    public func load(_ request: Request) async {
        guard let hub else { return }
        if shown?.isSame != request.isSame { rows = nil; problem = nil }
        shown = request
        if hub.isPreview { rows = hub.previewRows(request); return }
        do {
            // Not for each letter.
            if !request.text.isEmpty { try await Task.sleep(for: .milliseconds(150)) }
            let found = try await hub.client.chats(request.text, queensOnly: request.queensOnly)
            guard !Task.isCancelled, shown == request else { return }
            rows = found.map {
                Row(name: $0.agent, count: $0.count, message: $0.match ?? $0.last, matches: $0.match == nil ? nil : $0.matches)
            }
            problem = nil
        } catch {
            guard !Task.isCancelled, shown == request else { return }
            problem = HubError(error)
        }
    }
}

extension Hub {
    public var chatList: ChatList { part("chat list") { ChatList(self) } }

    fileprivate func previewRows(_ request: ChatList.Request) -> [ChatList.Row] {
        let words = Message.searchWords(request.text), mine = (snapshot?.messages ?? []).filter { $0.isFromOwner || $0.recipient == Message.owner }
        return Dictionary(grouping: mine) { $0.isFromOwner ? $0.recipient : $0.sender }.compactMap { name, all in
            if request.queensOnly, !request.queens.contains(name) { return nil }
            let found = all.filter { message in words.allSatisfy { message.text.lowercased().contains($0) } }
            return found.max { $0.id < $1.id }.map { ChatList.Row(name: name, count: all.count, message: $0, matches: words.isEmpty ? nil : found.count) }
        }.sorted { ($0.message.date, $0.name) > ($1.message.date, $1.name) }
    }
}

extension Message {
    public static func searchWords(_ text: String) -> [String] { text.lowercased().split(whereSeparator: \.isWhitespace).map(String.init) }

    /// One line of the text, around the first of the words.
    public static func excerpt(_ text: String, around words: [String], most: Int = 240) -> String {
        let flat = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        var start = flat.startIndex
        if let first = words.first, let found = flat.range(of: first, options: .caseInsensitive),
           flat.distance(from: start, to: found.lowerBound) > 80 {
            start = flat.index(found.lowerBound, offsetBy: -60)
        }
        let end = flat.index(start, offsetBy: most, limitedBy: flat.endIndex) ?? flat.endIndex
        return (start > flat.startIndex ? "…" : "") + flat[start..<end] + (end < flat.endIndex ? "…" : "")
    }

    /// Where the words are in a text.
    public static func ranges(of words: [String], in text: String) -> [Range<String.Index>] {
        var all: [Range<String.Index>] = [], at = text.startIndex
        while let next = words.compactMap({ text.range(of: $0, options: .caseInsensitive, range: at..<text.endIndex) })
            .min(by: { ($0.lowerBound, $1.upperBound) < ($1.lowerBound, $0.upperBound) }), !next.isEmpty {
            all.append(next)
            at = next.upperBound
        }
        return all
    }
}
