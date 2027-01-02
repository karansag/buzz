import Foundation
import Testing
@testable import BuzzKit

/// A text on its way goes back into the field, or away. It is never lost, never
/// sent after all, and never goes to someone else.
@MainActor @Suite struct TakeBackTests {
    let folder = Folder(), fake = Fake()
    let chat = Destination.agent("stoat")
    let bytes = Data("measurements".utf8)
    var drafts: URL { folder.url.appending(path: "drafts") }
    let fm = FileManager.default

    func block(_ directory: URL, during body: () async throws -> Void) async throws {
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: directory.path)
        defer { try? fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path) }
        try #require(!fm.isWritableFile(atPath: directory.path))
        try await body()
    }

    func open() -> Hub {
        let app = hub(fake, folder: folder.url)
        app.dictation.recorder = SavedSound()
        return app
    }

    // Hold transcription until after the edit, as when the hub is away.
    func queue(_ app: Hub, to place: Destination) async throws -> OutgoingItem {
        app.drafts[place].text = "First"
        try await app.attach(bytes, name: "readings.csv", to: place)
        await app.dictation.start(for: place)
        let item = try app.send(place)
        try #require(item.state == .writingDown)
        return item
    }

    @Test func editWhenDraftWriteFails() async throws {
        let app = open()
        let item = try await queue(app, to: chat)
        try fm.removeItem(at: drafts) // empty after send
        try Data().write(to: drafts)
        let result = await app.takeBack(item, intoDraft: true)
        try #require(app.drafts.problem != nil)
        try fm.removeItem(at: drafts)
        let reopened = open()
        #expect(result != .yes)
        #expect(reopened.outbox.items.contains { $0.id == item.id } || reopened.drafts[chat].text == "First")
        #expect(!reopened.drafts[chat].attached.isEmpty || !reopened.outbox.items.isEmpty)
    }

    @Test func twoEditActionsOnOneItem() async throws {
        let app = open()
        let item = try await queue(app, to: chat)
        _ = await app.takeBack(item, intoDraft: true)
        _ = await app.takeBack(item, intoDraft: true)
        let reopened = open()
        #expect(reopened.drafts[chat].text == "First")
        #expect(reopened.drafts[chat].attached.count == 1)
    }

    @Test func discardInSecondWindowAfterEdit() async throws {
        let app = open()
        let item = try await queue(app, to: chat)
        _ = await app.takeBack(item, intoDraft: true)
        _ = await app.takeBack(item, intoDraft: false)
        let reopened = open()
        let kept = try #require(reopened.drafts[chat].attached.first)
        #expect(await reopened.data(of: kept) == bytes)
    }

    @Test func editingReplyMustNotRetargetAnotherAuthorsDraft() async throws {
        let app = open(), task = Destination.task(7)
        app.drafts[task] = Draft(replyTo: .init(id: 11, sender: "stoat", text: "Which?"), readers: .author)
        let item = try await queue(app, to: task)
        app.drafts[task] = Draft("Second", replyTo: .init(id: 12, sender: "otter", text: "When?"), readers: .author)
        _ = await app.takeBack(item, intoDraft: true)
        let reopened = open()
        fake.on("/voice/transcribe") { _ in .json(["text": "Dawn"]) }
        reopened.dictation.resume()
        await reopened.dictation.finish()
        // A send of the reply to otter must never carry stoat's material.
        fake.on("/attachments") { _ in .json(["ok": true, "name": "readings.csv"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        _ = try reopened.send(task)
        await reopened.outbox.finishSending()
        let post = try #require(fake.requests("/tasks/7/comments").first { $0.method == "POST" })
        #expect(post.json["reply_to"] as? Int == 12)
        #expect(post.json["to"] as? String == "author")
        #expect(post.json["body"] as? String == "Second")
        #expect(post.json["attachments"] == nil)
    }

    @Test func discardMustSurviveRestart() async throws {
        let app = open()
        fake.on("/owner/send") { _ in .json(["status": "delivered"]) }
        app.drafts[chat].text = "First"
        try app.send(chat)
        app.drafts[chat].text = "Discard this"
        let queued = try app.send(chat)
        try #require(app.outbox.item(queued.id)?.state == .waiting)
        var confirmed = false
        try await block(folder.url.appending(path: "outbox")) {
            let taken = await app.takeBack(queued, intoDraft: false)
            confirmed = taken == .yes
        }
        await app.outbox.finishSending()
        #expect(!confirmed && app.outbox.problems[queued.id] != nil)
        #expect(await app.takeBack(queued, intoDraft: false) == .yes) // it can again
        let reopened = open()
        reopened.outbox.wake()
        await reopened.outbox.finishSending()
        #expect(fake.requests("/owner/send").compactMap { $0.json["content"] as? String } == ["First"])
    }

    @Test func attachmentAfterFailedDetach() async throws {
        let app = open()
        let data = Data("measurements".utf8)
        try await app.attach(data, name: "rain.csv", to: chat)
        let file = try #require(app.drafts[chat].attached.first)
        try await block(drafts) { app.detach(file, from: chat) }
        let reopened = open()
        if reopened.drafts[chat].attached.contains(file) {
            #expect(await reopened.data(of: file) == data)
        }
    }

    /// The field has a text for someone else: the two never meet.
    @Test func anEarlierDraftWaitsForTheField() async throws {
        let app = open(), task = Destination.task(7)
        let stoat = Message.Quote(id: 11, sender: "stoat", text: "Which?"), otter = Message.Quote(id: 12, sender: "otter", text: "When?")
        fake.on("/attachments") { _ in .json(["ok": true, "name": "readings.csv"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        fake.on("/voice/transcribe") { _ in .json(["text": "at dawn"]) }
        func posts() -> [String] { fake.requests("/tasks/7/comments").filter { $0.method == "POST" }.compactMap { $0.json["body"] as? String } }
        app.drafts[task] = Draft(replyTo: stoat, readers: .author)
        let item = try await queue(app, to: task)
        app.drafts[task] = Draft("Second", replyTo: otter, readers: .author)
        #expect(app.obstacle(to: item) != nil)
        #expect(await app.takeBack(item, intoDraft: true) == .kept)
        #expect(app.drafts[task] == Draft("Second", replyTo: otter, readers: .author))
        // Its words still come, and into it. It never goes out, and the newer one does.
        let again = open()
        #expect(again.outbox.items.map(\.state) == [.setAside(needsWords: true)])
        again.dictation.resume()
        await again.dictation.finish()
        #expect(again.outbox.items.map(\.state) == [.setAside(needsWords: false)] && again.outbox.items[0].text == "First at dawn")
        #expect(again.dictation.recordings.isEmpty && again.drafts[task].text == "Second")
        again.outbox.sendAgain(item.id)
        again.outbox.wake()
        try again.send(task)
        await again.outbox.finishSending()
        #expect(posts() == ["Second"])
        // The field is free: the text comes back with its own receiver and file.
        let third = open()
        let kept = try #require(third.outbox.item(item.id))
        #expect(third.obstacle(to: kept) == nil)
        #expect(await third.takeBack(kept, intoDraft: true) == .yes)
        let draft = third.drafts[task]
        #expect(draft.text == "First at dawn" && draft.replyTo == stoat && draft.readers == .author && third.outbox.items.isEmpty)
        #expect(await third.data(of: try #require(draft.attached.first)) == bytes)
        #expect(posts() == ["Second"])
    }

    /// A text with a reply and one without are for different receivers, too.
    @Test func aReplyAndATextWithoutOne() async throws {
        fake.on("/owner/send") { _ in .json(["detail": "no"], status: 409) }
        let app = open()
        app.drafts[chat] = Draft("Yes", replyTo: .init(id: 3, sender: "stoat", text: "Now?"))
        let item = try app.send(chat)
        await app.outbox.finishSending()
        app.drafts[chat].text = "By the way"
        #expect(await app.takeBack(item, intoDraft: true) == .kept)
        #expect(app.drafts[chat] == Draft("By the way") && app.outbox.item(item.id)?.isSetAside == true)
        #expect(await app.takeBack(item, intoDraft: false) == .yes)
        #expect(app.outbox.items.isEmpty && open().outbox.items.isEmpty && app.drafts[chat].text == "By the way")
    }

    /// The field is empty, but words or a file for it are on their way.
    @Test func theFieldIsNotFreeYet() async throws {
        let app = open(), task = Destination.task(7)
        app.drafts[task].replyTo = .init(id: 11, sender: "stoat", text: "Which?")
        let item = try await queue(app, to: task)
        let mark = app.drafts.startAdding(to: task)
        #expect(app.obstacle(to: item) != nil)
        app.drafts.endAdding(mark, to: task)
        #expect(app.obstacle(to: item) == nil)
        await app.dictation.start(for: task)
        #expect(app.obstacle(to: item) != nil)
        app.dictation.leave(task)
        #expect(app.obstacle(to: item) != nil)
    }

    /// The row says what is in the way.
    @Test func whatIsInTheWay() async throws {
        let app = open(), task = Destination.task(7), which = Message.Quote(id: 11, sender: "stoat", text: "Which?")
        app.drafts[task].replyTo = which
        let item = try await queue(app, to: task)
        func says(_ word: String, _ draft: Draft) { app.drafts[task] = draft; #expect(app.obstacle(to: item)?.contains(word) == true, "\(draft)") }
        says("text for someone else", Draft("Second"))
        says("reply to otter", Draft(replyTo: .init(id: 12, sender: "otter", text: "When?")))
        says("other readers", Draft(readers: .nobody))
        says("Clear the field", Draft(" \n"))
        app.drafts[task] = Draft()
        #expect(app.obstacle(to: item) == nil)
    }

    /// This device cannot save that the text was taken back.
    @Test func editWhenTheOutboxCannotBeWritten() async throws {
        let app = open()
        let item = try await queue(app, to: chat)
        try await block(folder.url.appending(path: "outbox")) {
            #expect(await app.takeBack(item, intoDraft: true) == .kept)
            #expect(app.outbox.problems[item.id] != nil && app.drafts[chat] == Draft())
        }
        #expect(await app.takeBack(item, intoDraft: true) == .yes)
        #expect(app.outbox.problems.isEmpty && app.drafts[chat].text == "First" && open().outbox.items.isEmpty)
    }

    /// The message waits for its sound to go: alone, its words would go to otter.
    @Test func discardWhenOnlyTheRecordingCannotBeDeleted() async throws {
        let app = open(), task = Destination.task(7)
        app.reply(to: .init(id: 11, sender: "stoat", text: "Which?"), in: task)
        let item = try await queue(app, to: task)
        app.reply(to: .init(id: 12, sender: "otter", text: "When?"), in: task)
        app.drafts[task].text = "Second"
        try await block(folder.url.appending(path: "recordings")) {
            #expect(await app.takeBack(item, intoDraft: false) == .kept)
            #expect(app.recording(of: item)?.problem != nil)
        }
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        let again = open()
        again.dictation.resume()
        await again.dictation.finish()
        try again.send(task)
        await again.outbox.finishSending()
        let request = try #require(fake.requests("/tasks/7/comments").first { $0.method == "POST" })
        #expect(request.json["reply_to"] as? Int == 12)
        #expect(request.json["body"] as? String == "Second")
    }

    @Test func aDiscardedRecordingIsGone() async throws {
        let app = open()
        let item = try await queue(app, to: chat)
        try await block(folder.url.appending(path: "recordings")) { _ = await app.takeBack(item, intoDraft: false) }
        let again = open()
        let kept = try #require(again.outbox.item(item.id))
        #expect(kept.state == .setAside(needsWords: true) && again.recording(of: kept) != nil)
        #expect(await again.takeBack(kept, intoDraft: false) == .yes)
        let last = open()
        #expect(last.outbox.items.isEmpty && last.dictation.recordings.isEmpty && last.drafts[chat] == Draft())
        #expect(await last.data(of: item.attached[0]) == nil)
    }

    /// Late words in a free field bring their receiver along.
    @Test func lateWordsKeepTheirReadersInAnEmptyDraft() async throws {
        let app = open(), task = Destination.task(7)
        fake.on("/voice/transcribe") { _ in throw HubError.noAnswer }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        app.dictation.resume()
        app.drafts[task] = Draft("First", readers: .nobody)
        await app.dictation.start(for: task)
        app.dictation.stop()
        await app.dictation.finish()
        try #require(app.dictation.failed(for: task).first?.goesOn == true)
        try app.send(task)
        await app.outbox.finishSending()
        fake.on("/voice/transcribe") { _ in .json(["text": "For nobody"]) }
        app.dictation.wake()
        await app.dictation.finish()
        try app.send(task)
        await app.outbox.finishSending()
        let posts = fake.requests("/tasks/7/comments").filter { $0.method == "POST" }
        try #require(posts.count == 2)
        #expect(posts[1].json["to"] as? String == "nobody")
    }

    /// The field is free, the owner taps "Try again" and then Send.
    @Test func sendDuringManualRetryKeepsTheAuthor() async throws {
        let app = open(), task = Destination.task(7)
        fake.on("/voice/transcribe") { _ in .json(["detail": "Invalid recording"], status: 400) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
        app.dictation.resume()
        app.reply(to: .init(id: 11, sender: "stoat", text: "Which?"), in: task)
        app.drafts[task].text = "First"
        await app.dictation.start(for: task)
        app.dictation.stop()
        await app.dictation.finish()
        let saved = try #require(app.dictation.failed(for: task).first)
        try app.send(task)
        await app.outbox.finishSending()
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        app.dictation.tryAgain(saved)
        try #require(app.dictation.isBusy(for: task))
        try app.send(task)
        await app.dictation.finish()
        await app.outbox.finishSending()
        let posts = fake.requests("/tasks/7/comments").filter { $0.method == "POST" }
        try #require(posts.count == 2)
        #expect(posts[1].json["reply_to"] as? Int == 11)
    }
}
