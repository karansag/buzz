import Foundation

/// Who gets a text: the place, the message or comment it answers, and the
/// readers the owner picked. A draft, a recording and a message each have one.
///
/// Two functions use it, and no other place compares or changes receivers:
/// `Drafts.add` puts words into a field only when both have the same one, and
/// `Hub.send` makes a message from a field. So words never change their receiver
/// because the field got another text meanwhile.
struct Receiver: Hashable, Sendable, Codable {
    let destination: Destination
    /// With the text it had, to show it.
    let quote: Message.Quote?
    let readers: CommentReaders?

    init(_ destination: Destination, quote: Message.Quote? = nil, readers: CommentReaders? = nil) {
        (self.destination, self.quote, self.readers) = (destination, quote, readers)
    }

    init(_ destination: Destination, _ draft: Draft) { self.init(destination, quote: draft.replyTo, readers: draft.readers) }

    /// An `.answer` always goes to its question, whatever its quote says.
    private var isFixed: Bool { if case .answer = destination { true } else { false } }

    static func == (a: Receiver, b: Receiver) -> Bool {
        a.destination == b.destination && (a.isFixed || (a.quote?.id == b.quote?.id && a.readers == b.readers))
    }

    func hash(into hasher: inout Hasher) { hasher.combine(destination) }
}
