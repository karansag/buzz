import Foundation
import Observation

/// Where a text goes. Each destination has a draft of its own.
public enum Destination: Hashable, Sendable, Codable {
    /// The chat with an agent.
    case agent(String)
    /// The answer to one message of an agent. It is sent as a reply to it.
    case answer(agent: String, message: Int)
    /// A task's thread.
    case task(Int)

    /// One text after the other goes to the same receiver.
    enum Queue: Hashable { case agent(String), task(Int) }
    var queue: Queue {
        switch self {
        case .agent(let name), .answer(let name, _): .agent(name)
        case .task(let id): .task(id)
        }
    }

    var fileName: String {
        let name = switch self {
        case .agent(let name): "agent-" + name
        case .answer(let name, let message): "answer-\(message)-" + name
        case .task(let id): "task-\(id)"
        }
        return (name.addingPercentEncoding(withAllowedCharacters: HubClient.unreserved) ?? name) + ".json"
    }
}

/// A text the owner has not sent yet.
public struct Draft: Hashable, Sendable, Codable {
    public var text: String
    /// The message or comment it replies to, when the owner picked one. For an
    /// `.answer` it can keep the question's text, to show it when the question
    /// is gone from the list; the reply goes to the destination's message anyway.
    public var replyTo: Message.Quote?
    /// Who gets a comment. Nil: the hub's own choice, which is the assignee,
    /// or for a reply its author.
    public var readers: CommentReaders?
    /// The recordings whose words are in it, until they are deleted.
    var heard: Set<String>?
    /// Nil in a draft that an older version saved.
    private var files: [AttachedFile]?
    /// What goes with it. Add one with `Hub.attach`.
    public internal(set) var attached: [AttachedFile] {
        get { files ?? [] }
        set { files = newValue.isEmpty ? nil : newValue }
    }

    public init(_ text: String = "", replyTo: Message.Quote? = nil, readers: CommentReaders? = nil) {
        self.text = text
        self.replyTo = replyTo
        self.readers = readers
    }

    public var hasText: Bool { !text.allSatisfy(\.isWhitespace) }
    /// Nothing to send.
    public var isBlank: Bool { !hasText && attached.isEmpty }
}

/// The unsent texts, saved with every change. In a view:
/// `@Bindable var drafts = hub.drafts` and `TextField("Message", text: $drafts[.agent(name)].text)`.
@MainActor @Observable public final class Drafts {
    private var all: [Destination: Draft] = [:]
    /// Set while a text could not be saved: it is lost if the app ends.
    public var problem: String? { unsaved.min { $0.key.fileName < $1.key.fileName }?.value }
    /// Those whose last change is not on the disk, with the reason.
    private var unsaved: [Destination: String] = [:]
    /// The files on their way into a draft. It is not sent before they are in.
    public private(set) var adding: [Destination: Set<UUID>] = [:]
    /// Give the mark to `Hub.attach`, and to `endAdding` in any case.
    public func startAdding(to destination: Destination) -> UUID {
        let mark = UUID()
        adding[destination, default: []].insert(mark)
        return mark
    }
    public func endAdding(_ mark: UUID, to destination: Destination) {
        adding[destination]?.remove(mark)
        if adding[destination]?.isEmpty == true { adding[destination] = nil }
    }
    /// A photo may never arrive from iCloud. One that comes after this stays out.
    public func giveUpAdding(to destination: Destination) { adding[destination] = nil }
    public func isAdding(_ mark: UUID, to destination: Destination) -> Bool { adding[destination]?.contains(mark) == true }
    @ObservationIgnored private let storage: Storage

    private struct Saved: Codable { var destination: Destination, draft: Draft }

    init(_ storage: Storage) {
        self.storage = storage
        let saved = storage.readAll(as: Saved.self)
        isWhole = storage.count == saved.count
        for one in saved { all[one.destination] = one.draft }
    }

    /// Every saved draft could be read.
    @ObservationIgnored let isWhole: Bool
    var allAttached: [AttachedFile] { all.values.flatMap(\.attached) }

    /// Where an unsent text waits, in a fixed order. An `.answer` whose question
    /// is gone from `Hub.questions` is found only here.
    public var unsent: [Destination] {
        all.filter { !$0.value.isBlank }.keys.sorted { $0.fileName < $1.fileName }
    }

    /// This very draft is on the disk as it is here. Another one's problem, or
    /// its end, says nothing about it.
    func isSaved(_ destination: Destination) -> Bool { unsaved[destination] == nil }

    /// A text that could not be saved the last time.
    func saveAgain(_ destination: Destination) { if !isSaved(destination) { write(destination) } }

    /// When one could be saved, the others may be, too.
    private func save(_ destination: Destination) {
        write(destination)
        if isSaved(destination) { for other in unsaved.keys { write(other) } }
    }

    private func write(_ destination: Destination) {
        do {
            if let draft = all[destination] {
                try storage.write(Saved(destination: destination, draft: draft), destination.fileName)
            } else { try storage.remove(destination.fileName) }
            if unsaved[destination] != nil { unsaved[destination] = nil }
        } catch { unsaved[destination] = error.localizedDescription }
    }

    public subscript(destination: Destination) -> Draft {
        get { all[destination] ?? Draft() }
        set {
            guard newValue != self[destination] else { return }
            all[destination] = newValue == Draft() ? nil : newValue
            save(destination)
        }
    }

    /// The text in the draft and this one go to the same receiver. An `.answer`
    /// has only one, whatever its quote says.
    func hasReceiver(of item: OutgoingItem) -> Bool {
        if case .answer = item.destination { return true }
        let draft = self[item.destination]
        return draft.replyTo?.id == item.quote?.id && draft.readers == item.readers
    }

    /// Put a text back that was on its way. What the owner wrote meanwhile
    /// stays, above it. Returns where the text begins (UTF-16). Nil: it is not
    /// in the draft, because the draft goes to someone else or this device
    /// could not save it.
    func putBack(_ item: OutgoingItem, heard: String? = nil) -> Int? {
        let old = all[item.destination]
        var draft = old ?? Draft()
        if draft.isBlank {
            draft.replyTo = item.quote
            draft.readers = item.readers
        } else if !hasReceiver(of: item) { return nil }
        let before = !draft.hasText ? "" : draft.text + (item.text.trimmed == nil ? "" : "\n\n")
        draft.text = before + item.text
        if let heard { draft.heard = (draft.heard ?? []).union([heard]) }
        draft.attached += item.attached
        draft.replyTo = draft.replyTo ?? item.quote
        self[item.destination] = draft
        guard isSaved(item.destination) else { all[item.destination] = old; return nil }
        return before.utf16.count
    }
}
