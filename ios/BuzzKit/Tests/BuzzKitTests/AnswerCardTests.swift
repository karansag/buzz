import Testing

@testable import BuzzKit

@MainActor @Suite struct AnswerCardTests {
    private func state(id: Int) -> Snapshot {
        let message = Message(id: id, from: "Dewdrop", "Measurements for batch \(id)?")
        return Snapshot(questions: [
            Question(agent: message.sender, text: message.text, message: message, listed: 7)
        ])
    }

    @Test func replacedQuestionKeepsItsDraftAndOnlyRepliesToTheOldMessage() throws {
        let client = Hub.preview(state(id: 34))
        let old = try #require(client.answerCards.first)
        client.editAnswer("Proceed with batch 34", on: old)
        client.showPreview(state(id: 36), .live, [:])
        let cards = client.answerCards
        #expect(cards.map(\.messageID) == [36, 34])
        #expect(client.drafts[cards[0].id].isBlank)
        #expect(cards[1].askedAgain)
        #expect(cards[1].originalText == "Measurements for batch 34?")
        #expect(client.drafts[old.id].text == "Proceed with batch 34")
        let outgoing = try client.send(old.id)
        #expect(outgoing.quote?.id == 34)
        #expect(client.answerCards.map(\.messageID) == [36])
    }

    @Test func earlierDraftSurvivesRelaunchAndCanBeCleared() throws {
        let folder = temporaryFolder()
        let client = hub(Fake(), folder: folder)
        client.showPreview(state(id: 34), .live, [:])
        client.editAnswer("Not yet", on: try #require(client.answerCards.first))
        let reopened = hub(Fake(), folder: folder)
        reopened.showPreview(Snapshot(), .live, [:])
        let saved = try #require(reopened.answerCards.first)
        #expect(!saved.askedAgain)
        #expect(saved.originalText == "Measurements for batch 34?")
        #expect(reopened.drafts[saved.id].text == "Not yet")
        reopened.editAnswer("", on: saved)
        #expect(reopened.answerCards.isEmpty)
    }

    @Test func typingInTheTenthRowSurvivesReplacementAndClearing() throws {
        let client = Hub.preview(state(id: 34))
        let old = try #require(client.answerCards.first)
        let rows = (1...9).compactMap { Hub.preview(state(id: $0)).answerCards.first } + [old]
        let focus = try #require(AnswerPosition(editing: old.id, in: rows))
        let arrivals = (35...46).compactMap { Hub.preview(state(id: $0)).answerCards.first }
        client.showPreview(state(id: 36), .live, [:])
        let held = focus.keepingPlace(in: arrivals + rows.reversed())
        #expect(held.prefix(10).map(\.messageID) == rows.map(\.messageID))
        #expect(held.dropFirst(10).map(\.messageID) == arrivals.map(\.messageID))
        client.editAnswer("draft", on: old)
        client.editAnswer("", on: old)
        #expect(client.answerCards.map(\.messageID) == [36])
        let stillHere = focus.keepingPlace(in: client.answerCards)
        #expect(stillHere[9].messageID == 34)
        client.editAnswer("again", on: stillHere[9])
        let outgoing = try client.send(old.id)
        #expect(outgoing.quote?.id == 34)
        #expect(client.drafts[client.answerCards[0].id].isBlank)
    }

    @Test func oneSourceHasOnlyOneReplyField() throws {
        var snapshot = state(id: 34)
        let source = try #require(snapshot.questions.first?.message)
        snapshot.questions.append(
            Question(agent: source.sender, text: "Include dusk?", message: source, listed: 8))
        let cards = Hub.preview(snapshot).answerCards
        #expect(cards.count == 1)
        #expect(cards.first?.questions.count == 2)
    }
}
