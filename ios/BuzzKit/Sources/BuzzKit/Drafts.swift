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
    /// The recording whose words went in last, until it is deleted.
    var heard: String?

    public init(_ text: String = "", replyTo: Message.Quote? = nil, readers: CommentReaders? = nil) {
        self.text = text
        self.replyTo = replyTo
        self.readers = readers
    }

    public var isBlank: Bool { text.allSatisfy(\.isWhitespace) }
}

/// The unsent texts, saved with every change. In a view:
/// `@Bindable var drafts = hub.drafts` and `TextField("Message", text: $drafts[.agent(name)].text)`.
@MainActor @Observable public final class Drafts {
    private var all: [Destination: Draft] = [:]
    /// Set while a text could not be saved: it is lost if the app ends.
    public private(set) var problem: String?
    @ObservationIgnored private let storage: Storage

    private struct Saved: Codable { var destination: Destination, draft: Draft }

    init(_ storage: Storage) {
        self.storage = storage
        for saved in storage.readAll(as: Saved.self) { all[saved.destination] = saved.draft }
    }

    /// Where an unsent text waits, in a fixed order. An `.answer` whose question
    /// is gone from `Hub.questions` is found only here.
    public var unsent: [Destination] {
        all.filter { !$0.value.isBlank }.keys.sorted { $0.fileName < $1.fileName }
    }

    /// A text that could not be saved the last time.
    func saveAgain(_ destination: Destination) {
        do {
            try storage.write(Saved(destination: destination, draft: self[destination]), destination.fileName)
            problem = nil
        } catch { problem = error.localizedDescription }
    }

    public subscript(destination: Destination) -> Draft {
        get { all[destination] ?? Draft() }
        set {
            guard newValue != self[destination] else { return }
            let empty = newValue == Draft()
            all[destination] = empty ? nil : newValue
            do {
                if empty { try storage.remove(destination.fileName) } else {
                    try storage.write(Saved(destination: destination, draft: newValue), destination.fileName)
                }
                if problem != nil { problem = nil }
            } catch { problem = error.localizedDescription }
        }
    }

    /// Put a text back that was on its way. What the owner wrote meanwhile stays, above it.
    func putBack(_ item: OutgoingItem) {
        var draft = self[item.destination]
        draft.text = draft.isBlank ? item.text : draft.text + "\n\n" + item.text
        draft.replyTo = draft.replyTo ?? item.quote
        draft.readers = draft.readers ?? item.readers
        self[item.destination] = draft
    }
}
