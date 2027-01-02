import Foundation
import Testing
@testable import BuzzKit

extension ExtraReceiverTests {
    @Test func refusedShownReaderMustNotSend() async throws {
        let app = harness.open()
        app.reply(to: first, in: task)
        app.drafts[task].text = "For the assignee"
        let shown = ReaderChoice(kind: .assignee, label: "otter", names: ["otter"])
        await app.dictation.start(for: task)
        app.dictation.stop()
        try await harness.block(harness.folder.url.appending(path: "recordings")) {
            do {
                let item = try app.comment(on: 7, to: shown)
                #expect(item.readers == shown.kind)
            } catch {
                #expect(app.drafts[task].text == "For the assignee")
            }
        }
        app.dictation.resume()
        await app.dictation.finish()
        await app.outbox.finishSending()
        for post in posts { #expect(post.json["to"] as? String == "assignee", "\(post.json)") }
    }
}
