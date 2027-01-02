import Foundation
import Testing
@testable import BuzzKit

/// A hub that keeps tasks and can lose its answers.
private final class Desk: @unchecked Sendable {
    let fake = Fake()
    private let lock = NSLock()
    private var tasks: [Int: [String: Any]] = [:]
    private var clock = 100.0
    /// For the next write: do it or not, and answer or not.
    enum Mood { case fine, losesAnswer, neverArrives, garbled, tooSlow, loginPage }
    private var mood = Mood.fine
    private var deaf = false

    init(_ first: [String: Any]...) {
        for task in first { tasks[task["id"] as! Int] = task }
        fake.on("/api/state") { [self] _ in lock.withLock { state(etag: "\"\(clock)\"", version: "\(clock)", tasks: Array(tasks.values)) } }
        fake.on("/tasks") { [self] request in try lock.withLock { try answer(request) } }
    }

    func next(_ mood: Mood) { lock.withLock { self.mood = mood } }
    /// Reading fails too.
    func stopReading(_ deaf: Bool = true) { lock.withLock { self.deaf = deaf } }
    func set(_ id: Int, _ key: String, _ value: Any) { lock.withLock { clock += 1; tasks[id]![key] = value; tasks[id]!["updated_at"] = clock } }
    func get(_ id: Int) -> [String: Any]? { lock.withLock { tasks[id] } }
    var writes: [HubRequest] { fake.requests("/tasks").filter { $0.method != "GET" } }

    private func answer(_ request: HubRequest) throws -> HubReply {
        let parts = request.path.split(separator: "?")[0].split(separator: "/")
        if request.method == "GET" {
            if deaf { throw HubError.noAnswer }
            if parts == ["tasks"] { return .json(["tasks": Array(tasks.values)]) }
            if parts.last == "ids" { return .json(["ids": Array(tasks.keys)]) }
            if parts.count == 2, let task = tasks[Int(parts[1])!] { return .json(["task": task]) }
            return .json(["detail": ["error": "unknown task"]], status: 404)
        }
        let mood = mood
        self.mood = .fine
        if mood == .neverArrives { throw HubError.noAnswer }
        if mood == .loginPage { return HubReply(status: 200, body: Data("<html>Room number".utf8)) }
        clock += 1
        let reply = write(request, parts)
        switch mood {
        case .losesAnswer: throw HubError.noAnswer
        case .garbled: return HubReply(status: 200, body: Data("{\"ta".utf8))
        case .tooSlow: return HubReply(status: 504, body: Data("<html>".utf8))
        default: return reply
        }
    }

    private func write(_ request: HubRequest, _ parts: [Substring]) -> HubReply {
        if parts.count == 1 {
            let id = (tasks.keys.max() ?? 0) + 1
            tasks[id] = ["id": id, "status": "open", "created_at": clock, "updated_at": clock].merging(request.json.filter { !($0.value is NSNull) }) { _, b in b }
            return .json(["ok": true, "task": tasks[id]!])
        }
        let id = Int(parts[1])!
        guard var task = tasks[id] else { return .json(["detail": ["error": "unknown task"]], status: 404) }
        if request.method == "DELETE" { tasks[id] = nil; return .json(["ok": true]) }
        if parts.last == "ping" {
            task["last_ping_at"] = clock
            tasks[id] = task
            return .json(["ok": true, "comment": ["id": 1, "author": "owner", "created_at": clock, "kind": "ping"], "delivery": ["ok": false, "status": "held", "recipient": "stoat"]], status: 201)
        }
        for (key, value) in request.json { task[key] = value is NSNull ? nil : value }
        task["updated_at"] = clock
        tasks[id] = task
        return .json(["ok": true, "task": task])
    }
}

private func task(_ id: Int, _ status: String = "picked_up", _ more: [String: Any] = [:]) -> [String: Any] {
    ["id": id, "title": "Task \(id)", "description": "Text", "assignee": "stoat", "team_id": 3, "status": status, "created_at": Double(id), "updated_at": Double(id)].merging(more) { _, b in b }
}

@MainActor private func problem(_ work: () async throws -> Void) async -> TaskActions.Problem? {
    do { try await work(); return nil } catch { return error as? TaskActions.Problem }
}

@MainActor @Suite struct TaskDoing {
    private func open(_ desk: Desk, folder: URL? = nil) async -> Hub {
        let hub = hub(desk.fake, folder: folder)
        await hub.refresh()
        return hub
    }

    @Test func changesSayOnlyWhatTheyChange() async throws {
        let desk = Desk(task(1, "open")), hub = await open(desk), actions = hub.taskActions
        func one() -> BuzzTask { hub.taskList.tasks.first { $0.id == 1 }! }
        #expect(try await actions.start(one()).status == .pickedUp)
        #expect(one().status == .pickedUp) // at once, before the next state
        _ = try await actions.assign(one(), to: .agent("otter"))
        _ = try await actions.assign(one(), to: .team(3))
        _ = try await actions.complete(one(), note: " It works. ")
        _ = try await actions.reopen(one())
        _ = try await actions.complete(one()) // it has a note
        _ = try await actions.assign(one(), to: .nobody)
        _ = try await actions.reopen(one())
        let bodies = desk.writes.map { NSDictionary(dictionary: $0.json) }
        #expect(bodies == [["status": "picked_up"], ["assignee": "otter"], ["assignee": NSNull(), "team_id": 3], ["status": "done", "note": "It works."],
                           ["status": "picked_up"], ["status": "done"], ["assignee": NSNull(), "team_id": NSNull()], ["status": "open"]])
        #expect(desk.writes.allSatisfy { $0.method == "PATCH" && $0.path == "/tasks/1" } && actions.busy.isEmpty)
    }

    @Test func whatNeedsNoRequest() async {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        #expect(await problem { _ = try await actions.complete(BuzzTask(id: 1, title: "a"), note: "  ") } == .needsNote)
        #expect(await problem { _ = try await actions.start(BuzzTask(id: 1, title: "a")) } != nil)
        #expect(await problem { _ = try await actions.edit(BuzzTask(id: 1, title: "a"), title: " ", details: "") } != nil)
        #expect(await problem { _ = try await actions.create(NewTask(title: " "), from: .anywhere) } != nil)
        #expect(desk.writes.isEmpty)
    }

    /// The heart of it: nothing goes out twice, and nothing is said to be done that is not.
    @Test(arguments: [Desk.Mood.losesAnswer, .garbled, .tooSlow]) fileprivate func aLostAnswerOfADoneChange(_ mood: Desk.Mood) async throws {
        let desk = Desk(task(1), task(2)), hub = await open(desk), actions = hub.taskActions
        let one = hub.taskList.tasks.first { $0.id == 1 }!, two = hub.taskList.tasks.first { $0.id == 2 }!
        desk.next(mood)
        #expect(try await actions.complete(one, note: "Look.").status == .done)
        desk.next(mood)
        #expect(try await actions.edit(two, title: "New", details: "Text").title == "New")
        #expect(desk.writes.count == 2 && desk.writes[1].json.keys.sorted() == ["title"])
        desk.next(mood)
        #expect(try await actions.ping(two) == "Asked, but it is not known if the agent got it.")
        desk.next(mood)
        let trashed = await problem { try await actions.trash(two) }
        #expect(trashed == nil && desk.writes.count == 4 && !hub.taskList.tasks.contains { $0.id == 2 })
        desk.next(mood)
        #expect(try await actions.create(NewTask(title: "Third", details: "x"), from: .anywhere).id == 2) // the desk counts on from 1
        #expect(desk.writes.count == 5 && actions.draft(for: .anywhere) == nil)
    }

    @Test func aRequestThatNeverArrived() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let one = hub.taskList.tasks[0]
        for work in [{ _ = try await actions.complete(one, note: "n") }, { _ = try await actions.edit(one, title: "b", details: "") }, { _ = try await actions.ping(one) },
                     { try await actions.trash(one) }, { _ = try await actions.create(NewTask(title: "c"), from: .anywhere) }] as [() async throws -> Void] {
            desk.next(.neverArrives)
            #expect(await problem(work) == .notConfirmed(.noAnswer))
        }
        #expect(desk.writes.count == 5 && desk.get(1)?["status"] as? String == "picked_up" && desk.get(2) == nil)
        // Nobody can say how it went when reading fails too.
        desk.next(.losesAnswer)
        desk.stopReading()
        #expect(await problem { _ = try await actions.reopen(one) } == .notConfirmed(.noAnswer))
        #expect(await problem { _ = try await actions.edit(one, title: "b", details: "") } == .notSent(.noAnswer))
        #expect(await problem { _ = try await actions.create(NewTask(title: "d"), from: .team(3)) } == .notSent(.noAnswer))
        #expect(desk.writes.count == 6)
    }

    /// A hotel's network answers each request with 200 and its own page.
    @Test func aLoginPageIsNoAnswer() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions, one = hub.taskList.tasks[0]
        for work in [{ try await actions.trash(one) }, { _ = try await actions.complete(one, note: "n") }, { _ = try await actions.ping(one) },
                     { _ = try await actions.create(NewTask(title: "c"), from: .anywhere) }] as [() async throws -> Void] {
            desk.next(.loginPage)
            #expect(await problem(work) == .notConfirmed(.notBuzz(status: 200)))
        }
        #expect(hub.taskList.tasks.map(\.id) == [1] && desk.writes.count == 4)
    }

    @Test func wordsStayUntilTheHubHasThem() async throws {
        let folder = Folder(), desk = Desk(task(1))
        var hub = await open(desk, folder: folder.url)
        let one = hub.taskList.tasks[0]
        var words = TaskWords()
        words.note = "Look."
        words.edit = .init(one)
        words.edit?.title = "New"
        try hub.taskActions.keep(words, for: 1)
        hub = await open(desk, folder: folder.url) // the app was closed
        #expect(hub.taskActions.words(for: 1) == words && hub.taskActions.words(for: 2) == TaskWords())
        desk.next(.neverArrives)
        #expect(await problem { _ = try await hub.taskActions.complete(one, note: "Look.") } != nil)
        #expect(hub.taskActions.words(for: 1) == words)
        _ = try await hub.taskActions.edit(one, title: "New", details: "Text")
        #expect(hub.taskActions.words(for: 1).edit == nil && hub.taskActions.words(for: 1).note == "Look.")
        // Written on while it was sent: that stays.
        words.edit = nil
        words.note = "Look. And more."
        try hub.taskActions.keep(words, for: 1)
        _ = try await hub.taskActions.complete(one, note: "Look.")
        #expect(hub.taskActions.words(for: 1).note == "Look. And more.")
        _ = try await hub.taskActions.complete(one, note: " Look. And more.")
        #expect(hub.taskActions.words(for: 1) == TaskWords())
        #expect(await open(desk, folder: folder.url).taskActions.words(for: 1) == TaskWords())
        try hub.taskActions.keep(words, for: 1)
        try await hub.taskActions.trash(one)
        #expect(hub.taskActions.words(for: 1) == TaskWords())
    }

    @Test func aNewTaskAfterALostAnswer() async throws {
        let folder = Folder(), desk = Desk(task(1, "done", ["title": "Recap", "description": "d"]))
        var hub = await open(desk, folder: folder.url)
        desk.next(.losesAnswer)
        // The same words as an old task: that one is not it.
        let made = try await hub.taskActions.create(NewTask(title: "Recap", details: "d", target: .team(3)), from: .team(3))
        #expect(made.id == 2 && desk.writes.count == 1)
        #expect(hub.taskList.tasks.map(\.id) == [2, 1]) // at once, before the next state

        // The app ends before it could look.
        desk.fake.on("/tasks?compact") { _ in throw HubError.noAnswer }
        desk.next(.losesAnswer)
        let draft = NewTask(title: "Recap", details: "d", target: .team(3))
        #expect(await problem { _ = try await hub.taskActions.create(draft, from: .team(3)) } == .notConfirmed(.noAnswer))
        hub = await open(desk, folder: folder.url)
        var kept = try #require(hub.taskActions.draft(for: .team(3)))
        #expect(kept.attempt != nil && kept.title == "Recap" && desk.writes.count == 2)
        #expect(hub.taskActions.draft(for: .anywhere) == nil)
        // Still no way to look: then it is not sent again either.
        #expect(await problem { _ = try await hub.taskActions.create(kept, from: .team(3)) } == .notSent(.noAnswer))
        desk.fake.on("/tasks?compact") { _ in .json(["tasks": [task(3, "done", ["title": "Recap", "description": NSNull(), "needs_text": true])]]) }
        // With other words by now.
        desk.set(3, "description", "d")
        kept.details = "other"
        guard case .madeBefore(let old) = await problem({ _ = try await hub.taskActions.create(kept, from: .team(3)) }) else { Issue.record("it was made"); return }
        #expect(old.id == 3 && desk.writes.count == 2)
        kept = hub.taskActions.draft(for: .team(3))!
        #expect(kept.attempt == nil && kept.details == "other")
        #expect(try await hub.taskActions.create(kept, from: .team(3)).id == 4)
        #expect(desk.writes.count == 3 && hub.taskActions.draft(for: .team(3)) == nil)
        #expect(await open(desk, folder: folder.url).taskActions.draft(for: .team(3)) == nil)
    }

    @Test func aRefusedNewTaskKeepsItsDraft() async throws {
        let desk = Desk(task(1)), hub = await open(desk)
        desk.fake.on("/tasks") { $0.method == "POST" ? .json(["detail": ["error": "assignee not registered"]], status: 404) : .json(["ids": [1]]) }
        let draft = NewTask(title: "T", target: .agent("nobody"), team: 3)
        #expect(await problem { _ = try await hub.taskActions.create(draft, from: .agent("no/body")) } == .refused("assignee not registered"))
        #expect(hub.taskActions.draft(for: .agent("no/body")) == draft && hub.taskActions.creating == nil)
        #expect(NSDictionary(dictionary: desk.writes[0].json) == ["title": "T", "description": NSNull(), "assignee": "nobody", "team_id": 3, "attachments": [String]()])
    }

    @Test func aNewTaskWithFiles() async throws {
        let folder = Folder(), desk = Desk(task(1)), place = NewTaskPlace.agent("no/body"), files = Destination.newTask(place)
        func onDisk() -> Int { (try? FileManager.default.contentsOfDirectory(atPath: folder.url.appending(path: "files").path).count) ?? 0 }
        func names() -> [[String]] { desk.writes.map { $0.json["attachments"] as? [String] ?? [] } }
        takeUploads(desk.fake)
        var hub = await open(desk, folder: folder.url)
        try await hub.attach(Data("rain".utf8), name: "rain.txt", to: files)
        try await hub.attach(Data("sun!!".utf8), name: "sun.txt", to: files)
        #expect(throws: Hub.SendProblem.cannotRead) { try hub.send(files) }
        #expect(hub.answerCards.isEmpty)
        // They stay with the draft, also after a new start of the app.
        hub = await open(desk, folder: folder.url)
        #expect(hub.drafts[files].attached.map(\.name) == ["rain.txt", "sun.txt"] && hub.drafts[.newTask(.anywhere)].attached.isEmpty && onDisk() == 2)

        // One does not get there: no task is made without it.
        desk.fake.on("/attachments") { $0.headers["X-Attachment-Filename"] == "sun.txt" ? .json(["detail": ["error": "file too large"]], status: 413) : .json(["ok": true, "name": "h4.file.rain.txt"]) }
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "T"), from: place) } == .notUploaded("sun.txt: file too large"))
        #expect(desk.writes.isEmpty && hub.taskActions.creating == nil && onDisk() == 2)

        // The task does not arrive: the files stay, and go to the hub once.
        takeUploads(desk.fake)
        desk.next(.neverArrives)
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "T"), from: place) } == .notConfirmed(.noAnswer))
        #expect(onDisk() == 2 && hub.taskActions.draft(for: place)?.attempt != nil)
        let uploads = desk.fake.requests("/attachments").count
        let made = try await hub.taskActions.create(try #require(hub.taskActions.draft(for: place)), from: place)
        #expect(made.attachments == ["h4.file.rain.txt", "h5.file.sun.txt"] && names() == [made.attachments, made.attachments])
        #expect(desk.fake.requests("/attachments").count == uploads)
        #expect(onDisk() == 0 && hub.drafts[files].attached.isEmpty && hub.taskActions.draft(for: place) == nil)
    }

    /// The task was made after all, but a file came to the draft since then.
    @Test func aFileAddedAfterALostAnswer() async throws {
        let desk = Desk(task(1)), hub = await open(desk), files = Destination.newTask(.anywhere)
        takeUploads(desk.fake)
        desk.fake.on("/tasks?compact") { _ in throw HubError.noAnswer }
        desk.next(.losesAnswer)
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "T"), from: .anywhere) } == .notConfirmed(.noAnswer))
        desk.fake.on("/tasks?compact") { _ in .json(["tasks": [task(2, "open", ["title": "T", "description": NSNull()])]]) }
        try await hub.attach(Data("rain".utf8), name: "rain.txt", to: files)
        guard case .madeBefore(let old) = await problem({ _ = try await hub.taskActions.create(hub.taskActions.draft(for: .anywhere)!, from: .anywhere) })
        else { Issue.record("the file is not in that task"); return }
        #expect(old.id == 2 && desk.writes.count == 1 && hub.drafts[files].attached.count == 1)
    }

    @Test func aHubThatDroppedTheFilesOfANewTask() async throws {
        let desk = Desk(task(1)), hub = await open(desk), files = Destination.newTask(.anywhere)
        takeUploads(desk.fake)
        try await hub.attach(Data("rain".utf8), name: "rain.txt", to: files)
        let mark = hub.drafts.startAdding(to: files)
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "T"), from: .anywhere) } == .notUploaded("A file is still being added."))
        hub.drafts.endAdding(mark, to: files)
        desk.fake.on("/tasks") { request in
            if request.method == "GET" { return .json(["ids": [1], "tasks": [[String: Any]]()]) }
            return desk.fake.requests("/attachments").count < 2
                ? .json(["detail": ["error": "unknown attachment", "attachments": ["h4.file.rain.txt"]]], status: 400) : .json(["ok": true, "task": task(2)])
        }
        #expect(try await hub.taskActions.create(NewTask(title: "T"), from: .anywhere).id == 2)
        #expect(desk.writes.count == 2 && desk.fake.requests("/attachments").count == 2 && hub.drafts[files].attached.isEmpty)
        // A hub that never keeps them ends it.
        desk.fake.on("/tasks") { $0.method == "GET" ? .json(["ids": [1]]) : .json(["detail": ["error": "unknown attachment"]], status: 400) }
        try await hub.attach(Data("x".utf8), name: "x.txt", to: files)
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "T"), from: .anywhere) } == .refused("unknown attachment"))
        #expect(desk.writes.count == 4 && hub.drafts[files].attached.count == 1)
    }

    @Test func aTaskThatSomeoneElseChanged() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let begun = hub.taskList.tasks[0]
        desk.set(1, "description", "Newer")
        guard case .changed(let now) = await problem({ _ = try await actions.edit(begun, title: "Mine", details: "Mine") }) else { Issue.record("not seen"); return }
        #expect(now.details == "Newer" && desk.writes.isEmpty)
        // Another holder is no conflict, and the same words need no request.
        desk.set(1, "assignee", "otter")
        #expect(try await actions.edit(now, title: " Task 1 ", details: "Newer\n").assignee == "otter" && desk.writes.isEmpty)
        #expect(try await actions.edit(now, title: "Task 1", details: " ").details == nil)
        #expect(NSDictionary(dictionary: desk.writes[0].json) == ["description": NSNull()])
        #expect(await problem { try await actions.trash(now) } == nil)
        #expect(await problem { _ = try await actions.edit(now, title: "x", details: "") } == .gone)
        #expect(await problem { _ = try await actions.reopen(now) } == .gone)
        #expect(await problem { try await actions.trash(now) } == nil) // it is gone, as asked
    }

    @Test func oneAtATimeAndToTheEnd() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions, one = hub.taskList.tasks[0]
        let gate = AsyncStream<Void>.makeStream()
        desk.fake.on("/tasks/1") { request in
            if request.method == "PATCH" { for await _ in gate.stream { break } }
            try Task.checkCancellation()
            return .json(["ok": true, "task": task(1, "done", ["note": "n", "updated_at": 500.0])])
        }
        let first = Task { try await actions.complete(one, note: "n") }
        await eventually("on its way") { actions.busy == [1] }
        #expect(await problem { _ = try await actions.complete(one, note: "n") } == .busy)
        first.cancel() // the view is gone
        gate.continuation.yield()
        #expect(try await first.value.status == .done)
        #expect(desk.writes.count == 1 && actions.busy.isEmpty)
    }

    /// The sheet was closed and opened again while the task was on its way.
    @Test func aReopenedDraftIsNotSentTwice() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let gate = AsyncStream<Void>.makeStream()
        desk.fake.on("/tasks/ids") { _ in
            for await _ in gate.stream { break }
            return .json(["ids": [1]])
        }
        let old = NewTask(title: "a")
        try actions.keep(old, for: .anywhere)
        let first = Task { try await actions.create(old, from: .anywhere) }
        await eventually("on its way") { actions.creating == .anywhere }
        let reopened = try #require(actions.draft(for: .anywhere)) // the new sheet starts with it
        #expect(reopened.attempt == nil)
        desk.fake.on("/tasks?compact") { _ in throw HubError.noAnswer }
        desk.next(.losesAnswer)
        gate.continuation.yield()
        #expect(await problem { _ = try await first.value } == .notConfirmed(.noAnswer))
        try actions.keep(reopened, for: .anywhere)
        #expect(actions.draft(for: .anywhere)?.attempt != nil)
        desk.fake.on("/tasks/ids") { _ in .json(["ids": [1, 2]]) }
        desk.fake.on("/tasks?compact") { _ in .json(["tasks": [task(2, "open", ["title": "a", "description": NSNull()])]]) }
        #expect(try await actions.create(reopened, from: .anywhere).id == 2)
        #expect(desk.writes.count == 1 && actions.draft(for: .anywhere) == nil)
    }

    @Test(arguments: [true, false]) func wordsWrittenMeanwhileStay(_ isRefused: Bool) async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let gate = AsyncStream<Void>.makeStream()
        desk.fake.on("/tasks/ids") { _ in
            for await _ in gate.stream { break }
            return .json(["ids": [1]])
        }
        let first = Task { try await actions.create(NewTask(title: "a"), from: .anywhere) }
        await eventually("on its way") { actions.creating != nil }
        try actions.keep(NewTask(title: "another task"), for: .anywhere)
        if isRefused { desk.fake.on("/tasks") { $0.method == "POST" ? .json(["detail": ["error": "no"]], status: 400) : .json(["ids": [1]]) } }
        gate.continuation.yield()
        #expect(await problem { _ = try await first.value } == (isRefused ? .refused("no") : nil))
        #expect(actions.draft(for: .anywhere) == NewTask(title: "another task"))
    }

    /// The task was made for the one chosen first.
    @Test(arguments: [NewTask(title: "a", target: .agent("marten")), NewTask(title: "a", target: .agent("stoat"), team: 3)])
    func anotherReceiverAfterALostAnswer(_ next: NewTask) async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        desk.fake.on("/tasks?compact") { _ in throw HubError.noAnswer }
        desk.next(.losesAnswer)
        #expect(await problem { _ = try await actions.create(NewTask(title: "a", target: .agent("stoat")), from: .anywhere) } == .notConfirmed(.noAnswer))
        desk.fake.on("/tasks?compact") { _ in .json(["tasks": [task(2, "open", ["title": "a", "description": NSNull()])]]) }
        guard case .madeBefore(let old) = await problem({ _ = try await actions.create(next, from: .anywhere) }) else { Issue.record("not said"); return }
        #expect(old.id == 2 && desk.writes.count == 1)
        #expect(actions.draft(for: .anywhere) == next)
    }

    /// The choice of readers belongs to one reply, and comes back with it.
    @Test func readersOfAReply() {
        let hub = hub(Fake()), place = Destination.task(1), one = Message.Quote(id: 4, sender: "stoat", text: "x")
        hub.reply(to: one, in: place)
        hub.drafts[place].readers = .nobody
        hub.reply(to: one, in: place)
        #expect(hub.drafts[place].readers == .nobody)
        hub.quote(.init(id: 5, sender: "otter", text: "y"), fullText: "y", in: place)
        #expect(hub.drafts[place].readers == nil)
        hub.drafts[place].readers = .team
        hub.dropReply(in: place)
        #expect(hub.drafts[place].readers == nil && hub.drafts[place].replyTo == nil)
        hub.drafts.putBack(OutgoingItem(to: .task(2), "hello", quote: one, readers: .nobody))
        #expect(hub.drafts[.task(2)].readers == .nobody && hub.drafts[.task(2)].replyTo == one)
    }

    @Test func twoTapsMakeOneTask() async throws {
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let gate = AsyncStream<Void>.makeStream()
        desk.fake.on("/tasks/ids") { _ in
            for await _ in gate.stream { break }
            return .json(["ids": [1]])
        }
        let first = Task { try await actions.create(NewTask(title: "a"), from: .anywhere) }
        await eventually("on its way") { actions.creating != nil }
        // The second would wait at the same gate, so close it behind the first.
        desk.fake.on("/tasks/ids") { _ in .json(["ids": [1]]) }
        #expect(await problem { _ = try await actions.create(NewTask(title: "a"), from: .anywhere) } == .busy)
        gate.continuation.yield()
        #expect(try await first.value.id == 2)
        #expect(desk.writes.count == 1 && actions.creating == nil)
    }

    /// Somebody made a task with the same title while ours got lost.
    @Test func aTaskWithTheSameTitleIsNotOurs() async throws {
        let desk = Desk(task(1)), hub = await open(desk)
        desk.fake.on("/tasks?compact") { _ in .json(["tasks": [task(2, "open", ["title": "Recap", "description": "theirs"])]]) }
        desk.next(.neverArrives)
        #expect(await problem { _ = try await hub.taskActions.create(NewTask(title: "Recap", details: "ours"), from: .anywhere) } == .notConfirmed(.noAnswer))
        #expect(hub.taskActions.draft(for: .anywhere)?.details == "ours")
    }

    @Test func pings() async throws {
        let now = Date.now.timeIntervalSince1970
        let desk = Desk(task(1)), hub = await open(desk), actions = hub.taskActions
        let snapshot = Snapshot(agents: [Agent(id: "stoat")], teams: [Team(id: 3, name: "M", queen: "otter")])
        func state(_ task: BuzzTask) -> TaskActions.PingState { actions.pingState(of: task, in: snapshot) }
        #expect(state(BuzzTask(id: 1, title: "", assignee: "stoat", status: .open)) == .never)
        #expect(state(BuzzTask(id: 1, title: "", status: .pickedUp)) == .nobody)
        #expect(state(BuzzTask(id: 1, title: "", teamID: 3, status: .pickedUp)) == .ready("otter"))
        let stopped = Snapshot(agents: [Agent(id: "stoat", isRunning: false)])
        #expect(actions.pingState(of: BuzzTask(id: 1, title: "", assignee: "stoat", status: .pickedUp), in: stopped) == .offline("stoat"))
        let asked = Date(timeIntervalSince1970: now - 60)
        #expect(state(BuzzTask(id: 1, title: "", assignee: "stoat", status: .pickedUp, lastPing: asked)) == .asked(asked))
        #expect(try await actions.ping(hub.taskList.tasks[0]) == "Saved. The hub delivers it when stoat is ready.")

        desk.fake.on("/tasks/1/ping") { _ in .json(["detail": ["error": "pinged recently", "last_ping_at": now - 5]], status: 429) }
        #expect(try await actions.ping(hub.taskList.tasks[0]) != nil)
        #expect(state(hub.taskList.tasks[0]) == .asked(Date(timeIntervalSince1970: now - 5)))
        desk.fake.on("/tasks/1/ping") { _ in .json(["detail": ["error": "stoat is offline", "detail": "no pane"]], status: 409) }
        #expect(await problem { _ = try await actions.ping(hub.taskList.tasks[0]) } == .refused("stoat is offline: no pane"))
    }

    /// The ping before this one is no proof that this one arrived.
    @Test func anOldPingIsNotThisOne() async throws {
        let desk = Desk(task(1, "picked_up", ["last_ping_at": 50.0])), hub = await open(desk)
        desk.next(.neverArrives)
        #expect(await problem { _ = try await hub.taskActions.ping(hub.taskList.tasks[0]) } == .notConfirmed(.noAnswer))
    }

    @Test func smallFacts() {
        let now = Date.now
        func task(_ hours: Double, reply: Double? = nil) -> BuzzTask {
            BuzzTask(id: 1, title: "", status: .pickedUp, updated: now - hours * 3600, lastReply: reply.map { now - $0 * 3600 })
        }
        #expect(task(5.5).quietHours(at: now) == 5 && task(3.9).quietHours(at: now) == nil && task(9, reply: 1).quietHours(at: now) == nil)
        #expect(here.page(ofTask: 12).absoluteString == "https://hub.example/#/tasks?q=%2312")
        #expect(here.page(ofTask: 12, comment: 5).absoluteString == "https://hub.example/#/tasks?q=%2312&comment=5")
    }
}

/// A finished task as the whole list has it.
private func row(_ id: Int) -> [String: Any] {
    var all = task(id, "done", ["updated_at": 1.0, "needs_text": true])
    all["description"] = nil
    return all
}

@MainActor @Suite struct TaskLists {
    @Test func olderTasksAndTheirTexts() async {
        let fake = Fake(), hub = hub(fake), list = hub.taskList
        fake.on("/api/state") { _ in state(tasks: [task(900)]) }
        fake.on("/tasks?compact") { _ in .json(["tasks": (1...700).map { row($0) } + [task(900)]]) }
        fake.on("/tasks/text") { request in
            let ids = request.path.split(separator: "=")[1].split(separator: ",").map { Int($0)! }
            return .json(["tasks": ids.map { ["id": $0, "updated_at": $0 == 5 ? 2.0 : 1.0, "description": "old", "note": $0 == 7 ? "the needle" : "n"] }])
        }
        await hub.refresh()
        #expect(list.tasks.map(\.id) == [900] && !list.isLoaded)
        await list.open()
        #expect(list.isLoaded && list.tasks.count == 701 && fake.requests("/tasks/text").isEmpty)
        list.filter.text = "#7"
        #expect(list.results.hits.map(\.id) == [7] && !list.isLoading)
        list.filter.text = "needle"
        #expect(list.isLoading && list.results.hits.isEmpty)
        await eventually("found") { list.results.hits.map(\.id) == [7] && !list.isLoading }
        // 300 in one request, each text once, and one of another version is not used.
        #expect(fake.requests("/tasks/text").count == 3)
        #expect(list.tasks.first { $0.id == 5 }?.needsText == true && list.tasks.first { $0.id == 6 }?.details == "old")
        list.filter.text = "need"
        #expect(list.results.hits.map(\.id) == [7] && fake.requests("/tasks/text").count == 3)
    }

    @Test func aNewTaskIsInTheListBeforeTheHubTellsOfIt() {
        let list = hub(Fake()).taskList
        list.take(Snapshot(tasks: [BuzzTask(id: 1, title: "One")]))
        list.note(2, BuzzTask(id: 2, title: "Two"))
        #expect(list.tasks.map(\.id) == [2, 1])
        // A look at the hub that began before it was made.
        list.take(Snapshot(tasks: [BuzzTask(id: 1, title: "One", status: .done)]))
        #expect(list.tasks.map(\.id) == [2, 1])
        list.note(2, nil)
        #expect(list.tasks.map(\.id) == [1])
    }

    /// A text that came before the task changed is not shown as its text now.
    @Test func anOlderTextIsNotUsed() async {
        let fake = Fake(), hub = hub(fake), list = hub.taskList
        fake.on("/tasks?compact") { _ in .json(["tasks": [row(1)]]) }
        fake.on("/tasks/text") { _ in .json(["tasks": [["id": 1, "updated_at": 1.0, "description": "early words"]]]) }
        await list.open()
        list.filter.text = "early"
        await eventually("the text is here") { list.tasks.first?.details == "early words" }
        list.filter.text = ""
        fake.on("/tasks?compact") { _ in .json(["tasks": [row(1).merging(["updated_at": 2.0]) { _, b in b }]]) }
        await list.reload()
        #expect(list.tasks.first?.details == nil && list.tasks.first?.needsText == true)
    }

    @Test func aTaskThatLeavesTheStateStays() async {
        let fake = Fake(), hub = hub(fake), list = hub.taskList
        fake.on("/tasks?compact") { _ in .json(["tasks": [row(1), row(2)]]) }
        hub.take(Snapshot(tasks: [BuzzTask(id: 2, title: "Two", details: "whole", status: .done, updated: Date(timeIntervalSince1970: 1))], taskCounts: [.done: 2]))
        await list.open()
        hub.take(Snapshot(tasks: [], taskCounts: [.done: 2]))
        #expect(list.tasks.map(\.id) == [2, 1] && list.tasks[0].details == "whole" && list.tasks[1].needsText)
        // Gone from both: gone.
        fake.on("/tasks?compact") { _ in .json(["tasks": [row(1)]]) }
        hub.take(Snapshot(tasks: [], taskCounts: [.done: 1]))
        await eventually("asked again") { list.tasks.map(\.id) == [1] }
        #expect(fake.requests("/tasks?compact").count == 2)
        // A second window had it open too.
        await list.open()
        list.close()
        hub.take(Snapshot(tasks: [], taskCounts: [.done: 8]))
        await eventually("still open") { fake.requests("/tasks?compact").count == 3 }
        list.close()
        hub.take(Snapshot(tasks: [], taskCounts: [.done: 9]))
        try? await Task.sleep(for: .milliseconds(50))
        #expect(fake.requests("/tasks?compact").count == 3)
        // Something changed while it was closed.
        await list.open()
        #expect(fake.requests("/tasks?compact").count == 4)
        list.close()
        await list.open()
        #expect(fake.requests("/tasks?compact").count == 4)
    }

    @Test func aFailureShowsAndKeepsWhatIsThere() async {
        let fake = Fake(), hub = hub(fake), list = hub.taskList
        hub.take(Snapshot(tasks: [BuzzTask(id: 2, title: "Two")]))
        await list.open()
        #expect(list.problem == .noAnswer && list.tasks.map(\.id) == [2] && !list.isLoaded)
        for _ in 0..<5 { hub.take(Snapshot(tasks: [])) }
        try? await Task.sleep(for: .milliseconds(50))
        #expect(fake.requests("/tasks?compact").count == 1) // not with each look
        fake.on("/tasks?compact") { _ in .json(["tasks": [row(1)]]) }
        await list.reload()
        #expect(list.problem == nil && list.tasks.map(\.id) == [1])
    }
}
