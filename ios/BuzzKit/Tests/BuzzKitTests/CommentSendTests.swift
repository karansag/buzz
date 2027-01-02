import Foundation
import Testing
@testable import BuzzKit

/// A comment in the full app: its field shows who gets it, also before the
/// owner picks somebody. What is said goes to those, too.
@MainActor @Suite struct CommentSend {
    let fake = Fake(), folder = Folder(), task = Destination.task(7)
    let stoat = ReaderChoice(kind: .assignee, label: "stoat", names: ["stoat"]), team = ReaderChoice(kind: .team, label: "team", names: ["stoat", "otter"])
    private var posts: [String] {
        fake.requests("/tasks/7/comments").filter { $0.method == "POST" }.map { "\($0.json["body"] as? String ?? "?") > \($0.json["to"] as? String ?? "hub")" }
    }

    init() {
        fake.on("/voice/transcribe") { _ in .json(["text": "Hello"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true]) }
    }
    private func open() -> Hub {
        let app = hub(fake, .still, folder: folder.url)
        app.dictation.recorder = SavedSound()
        app.dictation.resume()
        return app
    }
    private func away() { fake.on("/voice/transcribe") { _ in throw HubError.noAnswer } }
    private func back() { fake.on("/voice/transcribe") { _ in .json(["text": "Hello"]) } }
    private func speak(_ app: Hub, _ shown: ReaderChoice?) async {
        await app.dictation.start(for: task, showing: shown?.kind)
        app.dictation.stop()
        await app.dictation.finish()
    }
    private func settle(_ app: Hub) async {
        await app.dictation.finish()
        await app.outbox.finishSending()
    }

    /// The usual way: the words are in the field, not an earlier draft.
    @Test func wordsOnTime() async throws {
        let app = open()
        await speak(app, stoat)
        #expect(app.drafts[task].text == "Hello" && app.outbox.items.isEmpty && app.dictation.recordings.isEmpty)
        try app.comment(on: 7, to: stoat)
        await settle(app)
        #expect(posts == ["Hello > assignee"] && app.drafts[task] == Draft())
    }

    /// Found by a reader: Send right after "Try again". `old`: a recording of an
    /// earlier version does not know its readers.
    @Test(arguments: [false, true], ["", "Typed"]) func sendAfterTryAgain(old: Bool, typed: String) async throws {
        let app = open()
        away()
        await speak(app, old ? nil : stoat)
        if !typed.isEmpty { app.drafts[task].text = typed }
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        try app.comment(on: 7, to: stoat)
        #expect(app.drafts[task] == Draft())
        await settle(app)
        #expect(posts == [typed.isEmpty ? "Hello > assignee" : "Typed Hello > assignee"])
        #expect(app.outbox.items.allSatisfy { !$0.isSetAside } && app.dictation.recordings.isEmpty)
    }

    /// The first text is sent, and its words come late: now with the next text.
    @Test(arguments: ["", "Typed"]) func lateWordsOfASentText(typed: String) async throws {
        let app = open()
        away()
        app.drafts[task].text = "First"
        await speak(app, stoat)
        try app.comment(on: 7, to: stoat)
        app.drafts[task].text = typed
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        try app.comment(on: 7, to: stoat)
        await settle(app)
        #expect(posts == ["First > assignee", typed.isEmpty ? "Hello > assignee" : "Typed Hello > assignee"])
        #expect(app.drafts[task] == Draft() && app.dictation.recordings.isEmpty)
    }

    /// The owner picked the team. The app ends before the words are there.
    @Test func pickedThenANewStart() async throws {
        let first = open()
        away()
        first.drafts[task].readers = .team
        await speak(first, team)
        let app = open()
        #expect(app.drafts[task].readers == .team) // what the field shows
        back()
        app.dictation.wake()
        await app.dictation.finish()
        #expect(app.drafts[task] == Draft("Hello", readers: .team).with(app.drafts[task].heard))
        try app.comment(on: 7, to: team)
        await settle(app)
        #expect(posts == ["Hello > team"] && app.drafts[task] == Draft() && app.dictation.recordings.isEmpty)
    }

    /// Nobody was picked. After a new start the words still have who was shown.
    @Test func shownThenANewStart() async throws {
        away()
        await speak(open(), ReaderChoice(kind: .author, label: "otter", names: ["otter"]))
        let app = open()
        #expect(app.dictation.recordings.first?.receiver.readers == .author && app.drafts[task].readers == .author)
    }

    /// Said for the team; the next text is for stoat. Neither changes its readers.
    @Test func lateWordsKeepTheirReaders() async throws {
        let app = open()
        away()
        app.drafts[task] = Draft("First", readers: .team)
        await speak(app, team)
        try app.comment(on: 7, to: team)
        app.drafts[task].text = "Typed"
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        try app.comment(on: 7, to: stoat)
        await settle(app)
        #expect(posts == ["First > team", "Typed > assignee"])
        #expect(app.drafts[task].text == "Hello" && app.drafts[task].readers == .team)
    }

    @Test func aSendThatSendsNothing() async throws {
        let app = open()
        for draft in [Draft(), Draft(readers: .team), Draft(" ")] {
            app.drafts[task] = draft
            #expect(throws: Hub.SendProblem.empty) { try app.comment(on: 7, to: stoat) }
            #expect(app.drafts[task] == draft)
        }
        app.drafts[task] = Draft()
        try await app.attach(Data("rain".utf8), name: "rain.csv", to: task)
        let before = app.drafts[task]
        #expect(throws: Hub.SendProblem.needsText) { try app.comment(on: 7, to: stoat) }
        #expect(app.drafts[task] == before && posts.isEmpty)
    }

    /// The microphone does not open, or hears nothing: no readers stay behind.
    @Test func aStartThatFails() async throws {
        let app = open()
        app.dictation.recorder = NoSound(opens: false)
        await app.dictation.start(for: task, showing: .assignee)
        #expect(app.drafts[task] == Draft() && app.dictation.problem?.why == .denied)
        app.dictation.recorder = NoSound(opens: true)
        await app.dictation.start(for: task, showing: .assignee)
        #expect(app.drafts[task].readers == .assignee)
        #expect(throws: Hub.SendProblem.nothingHeard) { try app.comment(on: 7, to: stoat) }
        #expect(app.drafts[task] == Draft() && app.dictation.problem?.why == .nothingHeard)
    }

    /// The note of the recording cannot be written, so the other readers are not
    /// picked. Send must not go on with the old ones.
    @Test func aPickThatCannotBeSaved() async throws {
        let app = open()
        app.drafts[task] = Draft("Typed", readers: .team)
        await app.dictation.start(for: task, showing: .team)
        let notes = folder.url.appending(path: "recordings"), files = FileManager.default
        try files.setAttributes([.posixPermissions: 0o500], ofItemAtPath: notes.path)
        defer { try? files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: notes.path) }
        #expect(throws: Hub.SendProblem.self) { try app.comment(on: 7, to: stoat) }
        #expect(app.drafts[task] == Draft("Typed", readers: .team) && app.outbox.items.isEmpty && posts.isEmpty)
    }
}

/// A microphone that is refused, or hears nothing.
@MainActor private final class NoSound: SoundRecorder {
    let opens: Bool
    init(opens: Bool) { self.opens = opens }
    func start(_ file: URL, ended: @escaping @MainActor () -> Void) async throws(RecorderProblem) { if !opens { throw .denied } }
    func stop() {}
}

private extension Draft {
    func with(_ heard: Set<String>?) -> Draft { var new = self; new.heard = heard; return new }
}
