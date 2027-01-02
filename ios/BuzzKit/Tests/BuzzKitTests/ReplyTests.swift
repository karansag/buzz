import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct Replying {
    let fake = Fake()
    let pick = Message.Quote(id: 21, sender: "stoat", text: "The meadow count is 124.")

    private func live() -> Hub {
        let hub = hub(fake, .fast)
        hub.take(Snapshot(agents: [Agent(id: "stoat", teamID: 3, harness: "claude")]))
        fake.on("/owner/send") { _ in .json(["status": "delivered"]) }
        return hub
    }

    @Test func aReplyIsKeptAndGoesWithTheText() async throws {
        let hub = live(), here = Destination.agent("stoat")
        hub.drafts[here].text = "Half written"
        hub.reply(to: pick, in: here)
        #expect(hub.reply(in: here) == pick && hub.drafts[here].text == "Half written")
        // Taken back: the words stay.
        hub.dropReply(in: here)
        #expect(hub.reply(in: here) == nil && hub.drafts[here].text == "Half written")
        hub.reply(to: pick, in: here)
        try hub.send(here)
        await eventually("sent") { !fake.requests("/owner/send").isEmpty }
        let sent = try #require(fake.requests("/owner/send").first).json
        #expect(sent["reply_to"] as? Int == 21 && sent["content"] as? String == "Half written")
        #expect(hub.reply(in: here) == nil)
    }

    @Test func aQuoteGoesIntoTheField() {
        let hub = live(), here = Destination.agent("stoat")
        hub.quote(pick, fullText: "Dawn: 124\n\nDusk: 96\n", in: here)
        #expect(hub.drafts[here].text == "> Dawn: 124\n>\n> Dusk: 96\n\n")
        #expect(hub.reply(in: here) == pick)
        // Above what was there already.
        hub.drafts[here].text = "My words"
        hub.quote(pick, fullText: "Dusk: 96", in: here)
        #expect(hub.drafts[here].text == "> Dusk: 96\n\nMy words")
    }

    @Test func everyLineEndIsQuoted() {
        #expect(Hub.quoted("Dawn: 124\r\nDusk: 96\rNoon: 3\u{2028}Night") == "> Dawn: 124\n> Dusk: 96\n> Noon: 3\n> Night")
    }

    @Test func dictatedWordsDoNotLandInTheQuote() {
        let hub = live(), here = Destination.agent("stoat")
        hub.drafts[here].text = "Café 🐝 ok"
        hub.dictation.cursors[here] = "Café 🐝".utf16.count
        hub.quote(pick, fullText: "Dawn", in: here)
        let text = hub.drafts[here].text
        #expect(text == "> Dawn\n\nCafé 🐝 ok")
        // The cursor is still after the bee.
        let cursor = try! #require(hub.dictation.cursors[here])
        #expect(String(text.utf16.prefix(cursor))! == "> Dawn\n\nCafé 🐝")
        #expect(Dictation.insert("and dusk", into: text, at: cursor).text == "> Dawn\n\nCafé 🐝 and dusk ok")
        // A blank field: the words go after the quote.
        let other = Destination.agent("moss")
        hub.take(Snapshot(agents: [Agent(id: "stoat", teamID: 3, harness: "claude"), Agent(id: "moss", teamID: 3, harness: "claude")]))
        hub.dictation.cursors[other] = 0
        hub.quote(pick, fullText: "Dawn", in: other)
        #expect(hub.dictation.cursors[other] == nil)
        #expect(Dictation.insert("yes", into: hub.drafts[other].text, at: nil).text.hasPrefix("> Dawn\n\n"))
    }

    @Test func taskCommentsToo() {
        let hub = live(), here = Destination.task(42)
        let comment = BuzzKit.Comment(id: 72, author: "stoat", "The chart has a row for each meadow.", date: .now)
        hub.reply(to: comment.asQuote, in: here)
        #expect(hub.reply(in: here)?.id == 72 && hub.reply(in: here)?.sender == "stoat")
    }

    @Test func readOnlyChatsAndAnswersTakeNoReply() {
        let hub = live()
        for place in [Destination.agent("svc:mail"), .agent("retired-one")] {
            hub.reply(to: pick, in: place)
            hub.quote(pick, fullText: "x", in: place)
            #expect(hub.drafts[place] == Draft())
        }
        // An answer always answers its own question.
        let answer = Destination.answer(agent: "stoat", message: 5)
        hub.drafts[answer].replyTo = Message.Quote(id: 5, sender: "stoat", text: "Which?")
        hub.reply(to: pick, in: answer)
        hub.dropReply(in: answer)
        #expect(hub.drafts[answer].replyTo?.id == 5 && hub.reply(in: answer) == nil)
    }
}
