/// A reply goes to one source message. A message may have several listed
/// questions, but only one field and one destination for its answer.
public struct AnswerCard: Identifiable, Sendable {
    public let agent: String
    public let messageID: Int
    public var id: Destination { .answer(agent: agent, message: messageID) }
    public let questions: [Question]
    public let originalText: String
    public let askedAgain: Bool
}

extension Hub {
    /// Keep a draft visible even after a refresh replaces its question,
    /// including on the next launch. Never move a draft to the new message.
    public var answerCards: [AnswerCard] {
        var cards: [AnswerCard] = []
        var seen = Set<Destination>()
        let groups = Dictionary(grouping: questions) {
            Destination.answer(agent: $0.agent, message: $0.message.id)
        }
        for question in questions {
            let key = Destination.answer(agent: question.agent, message: question.message.id)
            guard seen.insert(key).inserted else { continue }
            cards.append(
                AnswerCard(
                    agent: question.agent, messageID: question.message.id,
                    questions: groups[key] ?? [], originalText: question.message.text,
                    askedAgain: false))
        }
        for key in drafts.unsent {
            guard case .answer(let name, let id) = key, !seen.contains(key) else { continue }
            let newer = questions.contains { $0.agent == name && $0.message.id > id }
            cards.append(
                AnswerCard(
                    agent: name, messageID: id, questions: [],
                    originalText: drafts[key].replyTo?.text ?? "", askedAgain: newer))
        }
        return cards
    }

    public func editAnswer(_ text: String, on card: AnswerCard) {
        var draft = drafts[card.id]
        draft.text = text
        if text.isEmpty {
            draft.replyTo = nil
        } else if draft.replyTo == nil {
            draft.replyTo = card.questions.first?.message.asQuote
        }
        drafts[card.id] = draft
    }
}
