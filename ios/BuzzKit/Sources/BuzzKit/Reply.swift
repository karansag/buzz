import Foundation

/// Answer one message or comment, as on the web page. The reply is kept with
/// the draft and goes with the text as `reply_to`, also when it is repeated.
extension Hub {
    /// What a field answers. An `.answer` always answers its question.
    public func reply(in destination: Destination) -> Message.Quote? {
        if case .answer = destination { return nil }
        return drafts[destination].replyTo
    }

    /// Answer this message or comment. The words in the field stay.
    public func reply(to quote: Message.Quote, in destination: Destination) {
        guard canReply(in: destination) else { return }
        drafts[destination].replyTo = quote
    }

    /// Answer it, and put its words into the field as a quote ("> "), above
    /// what is there already.
    public func quote(_ quote: Message.Quote, fullText: String, in destination: Destination) {
        guard canReply(in: destination) else { return }
        var draft = drafts[destination]
        let quoted = Self.quoted(fullText)
        draft.text = draft.isBlank ? quoted + "\n\n" : quoted + "\n\n" + draft.text
        draft.replyTo = quote
        drafts[destination] = draft
    }

    /// Take the reply back. The words stay.
    public func dropReply(in destination: Destination) {
        if case .answer = destination { return }
        drafts[destination].replyTo = nil
    }

    /// Each line after "> ". Empty lines stay in the quote.
    static func quoted(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.isEmpty ? ">" : "> " + $0 }
            .joined(separator: "\n")
    }

    private func canReply(in destination: Destination) -> Bool {
        switch destination {
        case .answer: false
        // A service or a retired agent cannot get replies: its chat is read only.
        case .agent(let name): !Self.isService(name) && agent(name) != nil
        case .task: true
        }
    }
}
