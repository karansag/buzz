import Testing
@testable import BuzzKit

extension ExtraReceiverTests {
    @Test func pickedNobodySurvivesRestartBeforeThreadLoads() async throws {
        let topic = BuzzTask(id: 7, title: "", assignee: "stoat")
        let firstApp = harness.open()
        firstApp.thread(of: 7).show([], readers: [.assignee: ["stoat"]])
        firstApp.drafts[task] = Draft("Leave on the task", readers: .nobody)
        #expect(firstApp.commentChoices(for: topic).shown.kind == .nobody)
        let app = harness.open()
        try #require(app.drafts[task].readers == .nobody)
        let shown = app.commentChoices(for: topic).shown
        #expect(shown.kind == .nobody)
        try app.comment(on: topic, seen: shown)
        await app.outbox.finishSending()
        let post = try #require(posts.first)
        #expect(post.json["to"] as? String == "nobody")
    }
}
