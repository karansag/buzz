import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct ExtraReceiverTests {
    let harness = TakeBackTests()
    let task = Destination.task(7)
    let first = Message.Quote(id: 11, sender: "stoat", text: "Which?")
    let second = Message.Quote(id: 12, sender: "otter", text: "When?")
    var fake: Fake { harness.fake }
    var posts: [HubRequest] { fake.requests("/tasks/7/comments").filter { $0.method == "POST" } }

    init() {
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        fake.on("/attachments") { _ in .json(["ok": true, "name": "rain.csv"]) }
    }

    @Test(arguments: [true, false])
    func clearingTypedTextEndsAnOldRecording(afterRestart: Bool) async throws {
        let app = harness.open()
        let gate = AsyncStream<Void>.makeStream()
        fake.on("/voice/transcribe") { _ in
            for await _ in gate.stream { break }
            return .json(["text": "For stoat"])
        }
        app.dictation.resume()
        app.reply(to: first, in: task)
        app.drafts[task].text = "Old text"
        await app.dictation.start(for: task)
        app.dictation.stop()
        await eventually { fake.requests("/voice/transcribe").count == 1 }
        app.drafts[task].text = ""
        app.reply(to: second, in: task)
        app.drafts[task].text = "Second"
        let again: Hub
        let copy = Folder()
        defer { withExtendedLifetime(copy) {} }
        if afterRestart {
            try FileManager.default.copyItem(at: harness.folder.url, to: copy.url)
            again = hub(fake, folder: copy.url)
            gate.continuation.finish()
            await app.dictation.finish()
            again.dictation.resume()
            await again.dictation.finish()
        } else {
            gate.continuation.finish()
            again = app
        }
        again.dictation.resume()
        await again.dictation.finish()
        try again.send(task)
        await again.outbox.finishSending()
        let post = try #require(posts.first)
        #expect(post.json["reply_to"] as? Int == 12)
        #expect(post.json["body"] as? String == "Second")
        #expect(again.outbox.items.contains { $0.isSetAside && $0.quote?.id == 11 && $0.text == "For stoat" })
    }

    @Test func fileOnItsWayBlocksEarlierReplyAndWords() async throws {
        let app = harness.open()
        app.reply(to: first, in: task)
        let item = try await harness.queue(app, to: task)
        let mark = app.drafts.startAdding(to: task)
        #expect(await app.takeBack(item, intoDraft: true) == .kept)
        app.dictation.resume()
        await app.dictation.finish()
        #expect(app.drafts[task] == Draft())
        #expect(throws: Hub.SendProblem.stillAdding) { try app.send(task) }
        try await app.attach(Data("rain".utf8), name: "rain.csv", to: task, mark: mark)
        app.drafts.endAdding(mark, to: task)
        app.drafts[task].text = "Second"
        try app.send(task)
        await app.outbox.finishSending()
        let post = try #require(posts.first)
        #expect(post.json["reply_to"] == nil && post.json["body"] as? String == "Second")
        #expect(post.json["attachments"] as? [String] == ["rain.csv"])
        #expect(app.outbox.items.contains { $0.isSetAside && $0.quote?.id == 11 && $0.text == "First For stoat" })
    }

    @Test func twoRecordingsOneField() async throws {
        let app = harness.open()
        fake.on("/voice/transcribe") { _ in throw HubError.noAnswer }
        app.dictation.resume()
        app.reply(to: first, in: task)
        app.drafts[task].text = "First"
        await app.dictation.start(for: task)
        app.dictation.stop()
        await app.dictation.finish()
        try app.send(task)
        await app.outbox.finishSending()
        app.reply(to: second, in: task)
        await app.dictation.start(for: task)
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        app.dictation.wake()
        await app.dictation.finish()
        fake.on("/voice/transcribe") { _ in .json(["text": "For otter"]) }
        try app.send(task)
        await app.dictation.finish()
        await app.outbox.finishSending()
        let earlier = try #require(app.outbox.items.first { $0.isSetAside })
        _ = await app.takeBack(earlier, intoDraft: true)
        try app.send(task)
        await app.outbox.finishSending()
        #expect(posts.compactMap { $0.json["body"] as? String } == ["First", "For otter", "For stoat"])
        #expect(posts.compactMap { $0.json["reply_to"] as? Int } == [11, 12, 11])
    }
}
