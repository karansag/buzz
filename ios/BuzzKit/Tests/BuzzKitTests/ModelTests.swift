import Foundation
import Testing
@testable import BuzzKit

private func read<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder.buzz.decode(T.self, from: Data(json.utf8)) }

@Suite struct Models {
    @Test func addresses() throws {
        #expect(try HubAddress(" Hub.Example/some/page?x=1 ").url.absoluteString == "https://hub.example")
        #expect(try HubAddress("https://hub.example:443").url.absoluteString == "https://hub.example")
        #expect(try HubAddress("https://hub.example:8443").folderName == "hub.example_8443")
        #expect(try HubAddress("http://127.0.0.1:9").url.absoluteString == "http://127.0.0.1:9")
        for (typed, problem) in [("  ", HubAddress.Problem.empty), ("http://hub.example", .notHTTPS), ("ftp://hub.example", .notHTTPS),
                                 ("https://", .notAnAddress), ("https://me:word@hub.example", .notAnAddress)] {
            #expect(throws: problem) { try HubAddress(typed) }
        }
    }

    @Test func anAgentNeedsOnlyItsName() throws {
        let bare: Agent = try read(#"{"user_id": "stoat"}"#)
        #expect(bare.status == .stopped && bare.teamID == nil && bare.statusLine == nil)
        let odd: Agent = try read(#"{"user_id": "stoat", "pane_alive": 1, "team_id": "three", "flavor": null, "new": {}, "activity": {"status": "dreaming", "context": 5}, "summaries": [7, {"text": "testing", "ts": 10}]}"#)
        #expect(odd.isRunning && odd.status == .unknown && odd.teamID == nil && odd.harness == "")
        #expect(odd.statusLine == Agent.StatusLine("testing", date: Date(timeIntervalSince1970: 10)))
        #expect(throws: (any Error).self) { try read("{}", as: Agent.self) }
    }

    @Test func aMessageKeepsWhatItCan() throws {
        let held: Message = try read(#"{"id": 4, "sender": "owner", "recipient": "stoat", "content": "Hi", "ts": 2.5, "status": "held", "held_reason": "busy", "delivery_error": null, "reply_to": 3, "reply_preview": {"id": 3, "sender": "stoat", "content": "Well?"}, "rev": 9}"#)
        #expect(held.status == .held && held.statusReason == "busy" && held.revision == 9 && held.isFromOwner)
        #expect(held.replyTo == Message.Quote(id: 3, sender: "stoat", text: "Well?"))
        let odd: Message = try read(#"{"id": 5, "status": "teleported", "attachments": ["a.png", 3], "reply_to": 2, "reply_preview": null}"#)
        #expect(odd.status == .other && odd.attachments == ["a.png"] && odd.replyTo?.id == 2)
    }

    @Test func whatIsSavedReadsBackTheSame() throws {
        let message = Message(id: 4, from: "stoat", "Hi", context: "c", date: Date(timeIntervalSince1970: 1.25), status: .held, statusReason: "busy", attachments: ["a"],
                              replyTo: .init(id: 1, sender: "owner", text: "x"), clientID: "c1")
        let all = Snapshot(date: Date(timeIntervalSince1970: 9), agents: [Agent(id: "stoat", teamID: 3, model: "m", activity: .init(.needsAttention, detail: "d", since: Date(timeIntervalSince1970: 3), contextPercent: 40), statusLine: .init("s"))],
                           teams: [Team(id: 3, name: "Meadow", queen: "stoat", members: ["stoat"])], messages: [message],
                           tasks: [BuzzTask(id: 1, title: "t", created: Date(timeIntervalSince1970: 1), updated: Date(timeIntervalSince1970: 2))],
                           questions: [Question(agent: "stoat", text: "Well?", message: message, listed: 8)], supervisor: "stoat")
        #expect(try JSONDecoder.buzz.decode(Snapshot.self, from: JSONEncoder.buzz.encode(all)) == all)
        let comment = BuzzKit.Comment(id: 1, author: "owner", "x", date: Date(timeIntervalSince1970: 1), isPing: true, readers: ["a"], replyTo: 3)
        #expect(try JSONDecoder.buzz.decode(BuzzKit.Comment.self, from: JSONEncoder.buzz.encode(comment)) == comment)
    }

    @Test func reasons() {
        func words(_ status: Int, _ body: String) -> HubError { HubError(status: status, body: Data(body.utf8)) }
        #expect(words(404, #"{"detail": {"error": "unknown task"}}"#) == .refused(status: 404, "unknown task"))
        #expect(words(403, #"{"detail": {"error": "owner only", "detail": "no"}}"#) == .refused(status: 403, "owner only: no"))
        #expect(words(409, #"{"detail": "entry changed"}"#) == .refused(status: 409, "entry changed"))
        #expect(words(422, #"{"detail": [{"msg": "too long"}, {"msg": "too odd"}]}"#) == .refused(status: 422, "too long; too odd"))
        #expect(words(502, "<html>") == .notBuzz(status: 502))
        #expect(words(502, "<html>").localizedDescription.contains("does not run"))
        #expect(!words(404, #"{"detail": "no"}"#).isUnclear && words(500, #"{"detail": "no"}"#).isUnclear && words(429, #"{"detail": "no"}"#).isUnclear)
        #expect(HubError(URLError(.cannotFindHost)) == .nameNotFound && HubError(URLError(.timedOut)) == .noAnswer && HubError(URLError(.notConnectedToInternet)) == .offline)
    }
}

@Suite struct Screens {
    private func runs(_ text: String) -> [[ScreenText.Run]] { ScreenText(text).lines }

    @Test func coloursAndStyles() {
        let line = runs("a\u{1b}[1;32mb\u{1b}[0mc\u{1b}[38;5;196md\u{1b}[48;2;1;2;3me\u{1b}[39;49mf")[0]
        #expect(line.map(\.text) == ["a", "b", "c", "d", "e", "f"])
        #expect(line[1].style.bold && line[1].style.foreground == .named(2))
        #expect(line[2].style == .init() && line[5].style == .init())
        #expect(line[3].style.foreground == .rgb(255, 0, 0) && line[4].style.background == .rgb(1, 2, 3))
        #expect(runs("\u{1b}[38:2:0:9:8:7mx")[0][0].style.foreground == .rgb(9, 8, 7))
        #expect(runs("\u{1b}[4:2mx\u{1b}[4:0my")[0].map(\.style.underline) == [true, false])
        #expect(runs("\u{1b}[97;100;38;5;250mx")[0][0].style.background == .named(8))
        #expect(runs("\u{1b}[38;5;250mx")[0][0].style.foreground == .rgb(188, 188, 188))
    }

    @Test func otherCodesAreDropped() {
        #expect(ScreenText("\u{1b}[2Ja\u{1b}]8;;https://x.example\u{1b}\\b\u{1b}]0;t\u{07}c\u{1b}[?25h\u{1b}(Bd").plain == "abc(Bd")
        for cut in ["a\u{1b}", "a\u{1b}[", "a\u{1b}[38;5", "a\u{1b}]8;;x", "a\u{1b}[38;2;300;1;1m"] { #expect(ScreenText(cut).plain == "a") }
    }

    @Test func linesAndTheirEnds() {
        #expect(ScreenText("a  \r\n\u{1b}[31m \u{1b}[0m\nb 🐝\n\n  \n").plain == "a\n\nb 🐝")
        #expect(runs("\u{1b}[41m  \u{1b}[0m  ")[0].map(\.text) == ["  "]) // a coloured bar stays
        #expect(ScreenText("").lines.isEmpty)
    }
}
