import Foundation
import Testing
@testable import BuzzKit

/// What the owner said for one comment never goes to the writer of another one.
@MainActor @Suite struct SpokenReceiver {
    let fake = Fake(), folder = Folder(), task = Destination.task(7)
    let which = Message.Quote(id: 11, sender: "stoat", text: "Which?"), when = Message.Quote(id: 12, sender: "otter", text: "When?")

    init() {
        fake.on("/voice/transcribe") { _ in throw HubError.noAnswer }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
    }

    private func open() -> Hub {
        let app = hub(fake, .still, folder: folder.url)
        app.dictation.recorder = SavedSound()
        app.dictation.resume()
        return app
    }
    private func speak(_ app: Hub) async {
        await app.dictation.start(for: task)
        app.dictation.stop()
        await app.dictation.finish()
    }
    private func hear(_ app: Hub) async {
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        app.dictation.wake()
        await app.dictation.finish()
    }
    private var posts: [HubRequest] { fake.requests("/tasks/7/comments").filter { $0.method == "POST" } }

    /// Said for #11, not written down; that text is sent, and #12 is answered now.
    private func late(_ app: Hub, readers: CommentReaders? = nil) async throws {
        app.drafts[task] = Draft("First", replyTo: which, readers: readers)
        await speak(app)
        try #require(app.dictation.failed(for: task).first?.goesOn == true)
        try app.send(task)
        await app.outbox.finishSending()
        app.drafts[task] = Draft("Second", replyTo: when)
    }

    /// Found by a second reader.
    @Test func replyAfterAnAutomaticRetry() async throws {
        let app = open()
        try await late(app, readers: .author)
        await hear(app)
        #expect(app.drafts[task] == Draft("Second", replyTo: when) && app.dictation.recordings.isEmpty)
        let aside = try #require(app.outbox.items.first { $0.isSetAside })
        #expect(aside.text == "For stoat" && aside.quote == which && aside.readers == .author)
        // It waits while the field has the other text, and holds nothing back.
        #expect(await app.takeBack(aside, intoDraft: true) == .kept)
        try app.send(task)
        await app.outbox.finishSending()
        #expect(posts.map { $0.json["reply_to"] as? Int } == [11, 12] && posts[1].json["body"] as? String == "Second")
        // Then it goes into the field, with its own receiver.
        #expect(await app.takeBack(aside, intoDraft: true) == .yes)
        #expect(app.drafts[task] == Draft("For stoat", replyTo: which, readers: .author))
    }

    /// The owner taps "Try again", and sends the other text at once.
    @Test func aNewTryIsNotPartOfTheOtherText() async throws {
        let app = open()
        try await late(app)
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        #expect(!app.dictation.isBusy(for: task))
        let item = try app.send(task)
        #expect(item.state != .writingDown && item.text == "Second")
        await app.dictation.finish()
        await app.outbox.finishSending()
        #expect(app.dictation.recordings.count == 1)
        // The field is free: the words come there, as a reply to #11.
        await hear(app)
        #expect(app.drafts[task] == Draft("For stoat", replyTo: which))
    }

    /// The app ends after the words are set aside, and before the sound is deleted.
    @Test func wordsSetAsideAreThereOnce() async throws {
        var app = open()
        try await late(app)
        let notes = folder.url.appending(path: "recordings"), kept = folder.url.appending(path: "kept")
        try FileManager.default.copyItem(at: notes, to: kept)
        await hear(app)
        #expect(app.outbox.items.filter(\.isSetAside).count == 1)
        try FileManager.default.removeItem(at: notes)
        try FileManager.default.moveItem(at: kept, to: notes)
        app = open()
        await hear(app)
        #expect(app.outbox.items.filter(\.isSetAside).map(\.text) == ["For stoat"] && app.dictation.recordings.isEmpty)
        #expect(app.drafts[task] == Draft("Second", replyTo: when))
    }

    /// They cannot be set aside now: the sound stays.
    @Test func whenTheyCannotBeSaved() async throws {
        let app = open(), outbox = folder.url.appending(path: "outbox"), fm = FileManager.default
        try await late(app)
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: outbox.path)
        await hear(app)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: outbox.path)
        #expect(app.outbox.items.allSatisfy { !$0.isSetAside } && app.dictation.recordings.count == 1 && app.drafts[task].text == "Second")
        app.dictation.wake()
        #expect(app.outbox.items.filter(\.isSetAside).count == 1 && app.dictation.recordings.isEmpty)
    }

    /// While the first try runs, the words belong to the text on the screen.
    @Test func theReplyPickedWhileSpeakingCounts() async throws {
        let app = open()
        fake.on("/voice/transcribe") { _ in .json(["text": "At dusk"]) }
        await app.dictation.start(for: task)
        app.reply(to: which, in: task)
        app.dictation.stop()
        await app.dictation.finish()
        #expect(app.drafts[task] == Draft("At dusk", replyTo: which) && app.outbox.items.isEmpty)
    }

    /// The pick is saved in the recording's note at once. When that is not
    /// possible, it does not happen, and the field says so.
    @Test func aPickThatCannotBeSaved() async throws {
        let app = open(), notes = folder.url.appending(path: "recordings"), fm = FileManager.default
        app.reply(to: which, in: task)
        await app.dictation.start(for: task)
        app.dictation.stop() // its first try runs
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: notes.path)
        app.reply(to: when, in: task)
        #expect(app.drafts[task].replyTo == which && app.dictation.problem?.destination == task)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: notes.path)
        app.reply(to: when, in: task)
        #expect(app.drafts[task].replyTo == when)
        await app.dictation.finish()
        // After a new start they still go to the last one picked.
        let again = open()
        await hear(again)
        #expect(again.drafts[task] == Draft("For stoat", replyTo: when))
    }

    /// The owner speaks, deletes what was typed before, and then picks a reply.
    @Test func emptiedWhileSpeaking() async throws {
        let app = open()
        fake.on("/voice/transcribe") { _ in .json(["text": "For otter"]) }
        app.drafts[task].text = "Hm"
        await app.dictation.start(for: task)
        app.drafts[task].text = ""
        app.reply(to: when, in: task)
        try app.send(task)
        await app.dictation.finish()
        await app.outbox.finishSending()
        #expect(posts.map { $0.json["reply_to"] as? Int } == [12] && posts.first?.json["body"] as? String == "For otter")
    }

    /// A sound of an older version stays while its note cannot be read, whatever its id begins with.
    @Test func anOldIDThatLooksLikeATime() throws {
        let notes = folder.url.appending(path: "recordings")
        try FileManager.default.createDirectory(at: notes, withIntermediateDirectories: true)
        for id in ["12345678-AAAA", "1234E567-AAAA"] {
            try Data("{".utf8).write(to: notes.appending(path: id + ".json"))
            try Data("sound".utf8).write(to: notes.appending(path: id + ".aac"))
        }
        _ = open()
        #expect(try FileManager.default.contentsOfDirectory(atPath: notes.path).count == 4)
    }

    /// Two for one field: the older comes late, and the field has the newer one by then.
    @Test func twoForOneField() async throws {
        let app = open()
        app.reply(to: which, in: task)
        await speak(app)
        app.reply(to: when, in: task) // the first one has failed: it keeps #11
        fake.on("/voice/transcribe") { _ in .json(["text": "For otter"]) }
        await app.dictation.start(for: task)
        app.dictation.stop()
        await app.dictation.finish()
        #expect(app.drafts[task] == Draft("For otter", replyTo: when))
        await hear(app)
        #expect(app.drafts[task] == Draft("For otter", replyTo: when) && app.outbox.items.map(\.text) == ["For stoat"] && app.outbox.items.first?.quote == which)
    }

    /// The reply was picked while the owner spoke, then Send, then Edit: the
    /// words belong to that message, and not to what was there at the start.
    @Test func afterEditItHasTheReceiverOfTheMessage() async throws {
        let app = open()
        await app.dictation.start(for: task)
        app.reply(to: which, in: task)
        let item = try app.send(task)
        await app.dictation.finish()
        #expect(await app.takeBack(item, intoDraft: true) == .yes)
        #expect(app.drafts[task].replyTo == which)
        app.drafts[task] = Draft("Second", replyTo: when)
        await hear(app)
        #expect(app.drafts[task].text == "Second" && app.outbox.items.first { $0.isSetAside }?.quote == which)
    }

    /// Its note cannot be deleted once the words are in the field, and that text
    /// is sent. They do not come again, and after a new start not to #12.
    @Test func whenTheNoteCannotBeDeleted() async throws {
        let app = open(), notes = folder.url.appending(path: "recordings"), fm = FileManager.default
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        app.reply(to: which, in: task)
        await app.dictation.start(for: task)
        app.dictation.stop()
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: notes.path)
        await app.dictation.finish()
        #expect(app.drafts[task].text == "For stoat" && app.dictation.recordings.count == 1 && !app.dictation.isBusy(for: task))
        try app.send(task)
        await app.outbox.finishSending()
        app.dictation.wake()
        app.drafts[task] = Draft("Second", replyTo: when)
        app.dictation.wake()
        #expect(app.drafts[task] == Draft("Second", replyTo: when) && app.outbox.items.allSatisfy { $0.state == .sent })
        // The app ends before it could be deleted.
        let again = open()
        await again.dictation.finish()
        #expect(again.drafts[task].text == "Second" && again.outbox.items.allSatisfy { $0.isSetAside && $0.quote == which })
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: notes.path)
        // And without that end: it goes as soon as it can.
        app.dictation.wake()
        #expect(app.dictation.recordings.isEmpty && app.drafts[task].text == "Second")
    }

    /// As above, for words that go into a message: it still goes out, once.
    @Test func aMessageDoesNotWaitForItsNote() async throws {
        let app = open(), notes = folder.url.appending(path: "recordings"), fm = FileManager.default
        fake.on("/voice/transcribe") { _ in .json(["text": "For stoat"]) }
        app.reply(to: which, in: task)
        await app.dictation.start(for: task)
        try app.send(task)
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: notes.path)
        await app.dictation.finish()
        await app.outbox.finishSending()
        app.outbox.settle(Set(app.outbox.items.map(\.id)))
        app.dictation.wake()
        #expect(posts.map { $0.json["body"] as? String } == ["For stoat"] && app.drafts[task].isBlank)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: notes.path)
        app.dictation.wake()
        #expect(app.dictation.recordings.isEmpty && app.drafts[task].isBlank)
    }

    /// One that failed under an older version has no receiver in its note.
    @Test func anOldNote() async throws {
        let notes = Storage(folder: folder.url.appending(path: "recordings"))
        var old = Recording(id: "old", for: Receiver(task), date: .now)
        (old.state, old.goesOn, old.tries) = (.failed, true, 1)
        try notes.write(old, "old.json")
        try SavedSound.sound.write(to: notes.folder!.appending(path: "old.aac"))
        let app = open()
        app.drafts[task] = Draft("Second", replyTo: when)
        await hear(app)
        #expect(app.drafts[task].text == "Second" && app.outbox.items.first { $0.isSetAside }?.quote == nil && app.outbox.items.count == 1)
    }
}
