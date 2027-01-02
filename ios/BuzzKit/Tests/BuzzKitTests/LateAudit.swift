import Foundation
import Testing
@testable import BuzzKit

extension ExtraReceiverTests {
    @Test func screenAndPostMustAgreeAfterRetry() async throws {
        let app = harness.open()
        let team = ReaderChoice(kind: .team, label: "team", names: ["stoat","otter"])
        let shown = ReaderChoice(kind: .assignee, label: "stoat", names: ["stoat"])
        fake.on("/voice/transcribe") { _ in throw HubError.noAnswer }
        app.dictation.resume()
        app.drafts[task] = Draft("First", readers: .team)
        await app.dictation.start(for: task, showing: .team)
        app.dictation.stop()
        await app.dictation.finish()
        try app.comment(on: 7, to: team)
        await app.outbox.finishSending()
        fake.on("/voice/transcribe") { _ in .json(["text": "Late"]) }
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        try #require(app.drafts[task] == Draft())
        do { try app.comment(on: 7, to: shown) }
        catch { #expect(posts.count == 1) }
        await app.dictation.finish()
        await app.outbox.finishSending()
        for post in posts where post.json["body"] as? String == "Late" {
            #expect(post.json["to"] as? String == shown.kind.rawValue)
        }
    }
}
