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

    enum Case: CaseIterable { case usual, picked, notLoaded, typed, lateForTeam, lateAndTyped, lateAndAPick, lateAfterANewStart, lateReply, lateOfAnOldVersion }

    /// Where the field says the comment goes, there it goes: each time.
    @Test(arguments: Case.allCases, [true, false]) func whatIsShownIsWhereItGoes(_ one: Case, isLoaded: Bool) async throws {
        let buzzTask = BuzzTask(id: 7, title: "", assignee: "stoat"), otter = Message.Quote(id: 11, sender: "otter", text: "Which?")
        var app = open()
        func load() { if isLoaded { app.thread(of: 7).show([], readers: [.assignee: ["stoat"], .thread: ["stoat", "otter"], .team: ["stoat", "otter", "ferret"]]) } }
        func shown() -> ReaderChoice { app.commentChoices(for: buzzTask).shown }
        /// Sent without its words; they come with the next Send.
        func late(_ draft: Draft, _ readers: CommentReaders?) async throws {
            away()
            app.drafts[task] = draft
            await app.dictation.start(for: task, showing: readers)
            app.dictation.stop()
            await app.dictation.finish()
            try app.send(task)
            await app.outbox.finishSending()
        }
        func again() throws {
            back()
            app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        }
        load()
        let team = Draft("First", readers: .team)
        var label = "stoat", sent = "Typed"
        switch one {
        case .usual: app.drafts[task].text = "Typed"
        case .picked:
            app.drafts[task] = Draft("Typed", readers: .team)
            label = isLoaded ? "team  · 3" : "the team" // not in the menu yet, and not dropped
        case .notLoaded: app.drafts[task] = Draft("Typed", replyTo: otter); if isLoaded { label = "otter" }
        case .typed: await speak(app, shown()); app.drafts[task].text += " Typed"; sent = "Hello Typed"
        case .lateForTeam: try await late(team, .team); try again(); (label, sent) = (isLoaded ? "team  · 3" : "the team", "Hello")
        case .lateAndTyped: try await late(team, .team); app.drafts[task].text = "Typed"; try again()
        case .lateAndAPick: try await late(team, .team); app.drafts[task] = Draft("Typed", readers: .assignee); try again()
        case .lateAfterANewStart:
            try await late(team, .team)
            app = open()
            load()
            try again()
            (label, sent) = (isLoaded ? "team  · 3" : "the team", "Hello")
        case .lateReply: try await late(Draft("First", replyTo: otter), .author); try again(); (label, sent) = ("otter", "Hello")
        case .lateOfAnOldVersion: try await late(Draft("First"), nil); try again(); sent = "Hello"
        }
        let choices = app.commentChoices(for: buzzTask), before = posts.count
        let isReply = one == .notLoaded || one == .lateReply
        #expect(app.reply(in: task) == (isReply ? otter : nil) && app.canDropReply(in: task) == (one == .notLoaded))
        #expect(choices.shown.label == label && choices.all.filter { $0.id == choices.shown.id } == [choices.shown])
        try app.comment(on: buzzTask, seen: choices.shown)
        await settle(app)
        #expect(Array(posts.dropFirst(before)) == ["\(sent) > \(choices.shown.kind.rawValue)"])
        if one == .lateReply { #expect(fake.requests("/tasks/7/comments").last { $0.method == "POST" }?.json["reply_to"] as? Int == 11) }
        // The words for the team did not go to stoat.
        if one == .lateAndTyped || one == .lateAndAPick {
            let has = app.drafts[task].text == "Hello" ? app.drafts[task].readers : app.outbox.items.first { $0.isSetAside }?.readers
            #expect(has == .team)
        }
    }

    /// The field was empty and showed the team for late words; the owner picks stoat.
    @Test func aPickKeepsLateWordsApart() async throws {
        let app = open()
        away()
        app.drafts[task] = Draft("First", readers: .team)
        await speak(app, team)
        try app.comment(on: 7, to: team)
        await app.outbox.finishSending()
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        // Also a tap that still has the old choice sends nothing to the wrong ones.
        #expect(throws: Hub.SendProblem.empty) { try app.comment(on: 7, to: stoat) }
        app.drafts[task].readers = .assignee
        await settle(app)
        #expect(posts == ["First > team"])
        #expect(app.outbox.items.contains { $0.isSetAside && $0.text == "Hello" && $0.readers == .team })
    }

    /// The owner picked nobody, and the app starts again: the thread is not here
    /// yet. Found by a second reader.
    @Test(arguments: CommentReaders.allCases) func aPickStaysAfterANewStart(_ kind: CommentReaders) throws {
        let buzzTask = BuzzTask(id: 7, title: "", assignee: "stoat"), otter = Message.Quote(id: 11, sender: "otter", text: "Which?")
        open().drafts[task] = Draft("Typed", replyTo: kind == .author ? otter : nil, readers: kind)
        let app = open(), choices = app.commentChoices(for: buzzTask)
        #expect(choices.shown.kind == kind && choices.all.contains(choices.shown))
        #expect(try app.comment(on: buzzTask, seen: choices.shown).readers == kind)
    }

    /// Without the reply there is no author: as if nobody was picked.
    @Test(arguments: [true, false]) func theAuthorGoesWithTheReply(isLoaded: Bool) {
        let app = open(), buzzTask = BuzzTask(id: 7, title: "", assignee: "stoat")
        if isLoaded { app.thread(of: 7).show([], readers: [.assignee: ["stoat"], .thread: ["stoat", "otter"]]) }
        for quote in [nil, Message.Quote(id: 3, sender: Message.owner, text: "Mine")] {
            app.drafts[task] = Draft("Typed", replyTo: quote, readers: .author)
            #expect(app.commentChoices(for: buzzTask).shown.kind == .assignee)
        }
    }

    /// Late words for an agent that is gone: the hub gives them to the assignee.
    @Test func lateWordsForAnAuthorWhoIsGone() async throws {
        let app = open(), buzzTask = BuzzTask(id: 7, title: "", assignee: "stoat")
        away()
        app.drafts[task] = Draft("First", replyTo: .init(id: 11, sender: "otter", text: "Which?"), readers: .author)
        await speak(app, ReaderChoice(kind: .author, label: "otter", names: ["otter"]))
        try app.send(task)
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        #expect(app.commentChoices(for: buzzTask).shown.label == "otter")
        app.thread(of: 7).show([], readers: [.assignee: ["stoat"]])
        #expect(app.commentChoices(for: buzzTask).shown.label == "stoat")
    }

    /// The words get ready to go, or the thread loads, just before the tap.
    @Test func whatIsShownChangesBeforeTheTap() async throws {
        let app = open(), buzzTask = BuzzTask(id: 7, title: "", assignee: "stoat")
        away()
        app.drafts[task] = Draft("First", readers: .team)
        await speak(app, team)
        try app.comment(on: 7, to: team)
        await app.outbox.finishSending()
        let drawn = app.commentChoices(for: buzzTask).shown
        #expect(drawn.kind == .assignee)
        back()
        app.dictation.tryAgain(try #require(app.dictation.failed(for: task).first))
        #expect(throws: Hub.SendProblem.readersChanged) { try app.comment(on: buzzTask, seen: drawn) }
        #expect(posts == ["First > team"] && app.drafts[task] == Draft())
        try app.comment(on: buzzTask, seen: app.commentChoices(for: buzzTask).shown)
        await settle(app)
        #expect(posts == ["First > team", "Hello > team"])

        app.drafts[task] = Draft("Typed", replyTo: .init(id: 11, sender: "otter", text: "Which?"))
        let early = app.commentChoices(for: buzzTask).shown
        app.thread(of: 7).show([], readers: [.assignee: ["stoat"], .thread: ["stoat", "otter"]])
        #expect(throws: Hub.SendProblem.readersChanged) { try app.comment(on: buzzTask, seen: early) }
        #expect(app.drafts[task].text == "Typed" && app.drafts[task].readers == nil && posts.count == 2)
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
