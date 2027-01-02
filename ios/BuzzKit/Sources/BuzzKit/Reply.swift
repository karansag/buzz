import Foundation

/// Answer one message or comment, as on the web page. The reply is kept with
/// the draft and goes with the text as `reply_to`, also when it is repeated.
extension Hub {
    /// What a field answers. An `.answer` always answers its question.
    public func reply(in destination: Destination) -> Message.Quote? {
        if case .answer = destination { return nil }
        return drafts[destination].replyTo ?? lateWords(for: destination)?.receiver.quote
    }

    /// The reply of words that were said before stays with them: it goes only
    /// when the owner answers something else, or they are in the field.
    public func canDropReply(in destination: Destination) -> Bool { drafts[destination].replyTo != nil }

    /// Answer this message or comment. The words in the field stay.
    public func reply(to quote: Message.Quote, in destination: Destination) {
        guard canReply(in: destination) else { return }
        drafts[destination].answer(quote)
    }

    /// Answer it, and put its words into the field as a quote ("> "), above
    /// what is there already.
    public func quote(_ quote: Message.Quote, fullText: String, in destination: Destination) {
        guard canReply(in: destination) else { return }
        reply(to: quote, in: destination)
        var draft = drafts[destination]
        guard draft.replyTo?.id == quote.id else { return } // it could not be saved
        let added = Self.quoted(fullText) + "\n\n"
        // Dictated words go to the field's cursor: it moves down with the
        // text, so they never land inside the quote. A blank field: to the end.
        if draft.isBlank {
            draft.text = added
            dictation.cursors[destination] = nil
        } else {
            draft.text = added + draft.text
            if let cursor = dictation.cursors[destination] { dictation.cursors[destination] = cursor + added.utf16.count }
        }
        drafts[destination] = draft
    }

    /// Take the reply back. The words stay.
    public func dropReply(in destination: Destination) {
        if case .answer = destination { return }
        drafts[destination].answer(nil)
    }

    /// Each line after "> ". Empty lines stay in the quote. Any line end
    /// counts ("\r\n" is one Character in Swift).
    static func quoted(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
            .split(omittingEmptySubsequences: false, whereSeparator: \.isNewline)
            .map { $0.isEmpty ? ">" : "> " + $0 }
            .joined(separator: "\n")
    }

    private func canReply(in destination: Destination) -> Bool {
        switch destination {
        case .answer, .newTask: false
        // A service or a retired agent cannot get replies: its chat is read only.
        case .agent(let name): !Self.isService(name) && agent(name) != nil
        case .task: true
        }
    }
}

extension Draft {
    /// The usual reader of a reply is the one who wrote that comment. So a
    /// choice for another reply, or for none, does not count any more.
    fileprivate mutating func answer(_ quote: Message.Quote?) {
        if quote?.id != replyTo?.id { readers = nil }
        replyTo = quote
    }
}
