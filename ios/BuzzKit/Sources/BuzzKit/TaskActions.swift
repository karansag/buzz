import Foundation
import Observation

/// Who a task is for.
public enum TaskTarget: Hashable, Sendable, Codable {
    case nobody, agent(String), team(Int)
}

/// A task the owner is writing. It is kept on the device until the hub has it.
public struct NewTask: Hashable, Sendable, Codable {
    public var title = ""
    public var details = ""
    public var target = TaskTarget.nobody
    /// The team whose list it was made from: an agent's task then counts for it.
    public var team: Int?
    /// It went out once, and no answer came.
    public fileprivate(set) var attempt: Attempt?

    public struct Attempt: Hashable, Sendable, Codable {
        var title: String, details: String?
        var target: TaskTarget, team: Int?
        /// The newest task before it went out. The hub never uses a number twice.
        var after: Int
        /// Its files on this device.
        var files: [String]
    }

    public init(title: String = "", details: String = "", target: TaskTarget = .nobody, team: Int? = nil) {
        self.title = title
        self.details = details
        self.target = target
        self.team = team
    }

    public var canSend: Bool { title.trimmed != nil }

    /// The same task to make, whether or not one of them went out already.
    public func says(_ other: NewTask) -> Bool {
        title == other.title && details == other.details && target == other.target && team == other.team
    }
    public var isEmpty: Bool { title.trimmed == nil && details.trimmed == nil && attempt == nil }
}

/// What the owner began to write about a task and has not sent: a note to
/// complete it, or a new title and text. It is kept on the device.
public struct TaskWords: Hashable, Sendable, Codable {
    public var note: String?
    public var edit: Edit?

    public struct Edit: Hashable, Sendable, Codable {
        /// The task as it was when the owner began.
        public var original: BuzzTask
        public var title: String, details: String

        public init(_ original: BuzzTask) {
            self.original = original
            title = original.title
            details = original.details ?? ""
        }

        public var isChanged: Bool { title != original.title || details != original.details ?? "" }
    }

    public init() {}
}

/// Where a new task is written. Each place has its own draft. Its files are in
/// `Drafts`, under `Destination.newTask`.
public enum NewTaskPlace: Hashable, Sendable, Codable {
    case anywhere, agent(String), team(Int)

    var name: String {
        switch self {
        case .anywhere: "any"
        case .agent(let name): "agent-" + name
        case .team(let id): "team-\(id)"
        }
    }

    var fileName: String { HubClient.escaped(name) + ".json" }
}

/// Everything the owner can do with a task, besides a comment.
///
/// None of these requests has an id, so the hub cannot see that one comes
/// twice. Each goes out once. When its answer is lost, the task is read again:
/// if it is as asked, the action counts as done, else as `notConfirmed`.
/// A request does not stop when its view goes away.
@MainActor @Observable public final class TaskActions {
    /// The tasks with a request on the way: their buttons wait.
    public private(set) var busy: Set<Int> = []
    /// The draft that is on its way as a new task.
    public private(set) var creating: NewTaskPlace?

    public enum Problem: Error, Hashable, Sendable {
        /// The one before is still on the way.
        case busy
        /// The hub could not be asked first. Nothing was sent.
        case notSent(HubError)
        /// A file of a new task did not get to the hub, so the task was not made.
        case notUploaded(String)
        /// The hub said no. Nothing changed.
        case refused(String)
        /// No clear answer, and the task is not as asked, or could not be
        /// read. It may still happen. Look before doing it again.
        case notConfirmed(HubError)
        /// Completing a task takes a note: how to check the result.
        case needsNote
        /// Someone else changed the title or the text. Here is how they are now.
        case changed(BuzzTask)
        /// The new task of the last attempt is there after all, but the draft
        /// has other words, files or another receiver by now.
        case madeBefore(BuzzTask)
        case gone
        /// This device could not save the draft. Nothing was sent.
        case notSaved(String)
    }

    @ObservationIgnored private let client: HubClient
    @ObservationIgnored private let storage: Storage
    @ObservationIgnored private let texts: Drafts
    @ObservationIgnored private let files: FileStore
    private var drafts: [NewTaskPlace: NewTask] = [:]
    private var words: [Int: TaskWords] = [:]
    /// The last ping of each task that this device knows of.
    private var pings: [Int: Date] = [:]
    /// Tells the hub's other parts about a task as it is now, or that it is gone (nil).
    @ObservationIgnored var onChange: (Int, BuzzTask?) -> Void = { _, _ in }

    init(_ client: HubClient, storage: Storage, texts: Drafts, files: FileStore) {
        self.client = client
        self.storage = storage
        self.texts = texts
        self.files = files
    }

    // MARK: A new task

    public func draft(for place: NewTaskPlace) -> NewTask? {
        if let draft = drafts[place] { return draft.isEmpty ? nil : draft }
        return storage.read(place.fileName)
    }

    /// Save what the owner wrote. An attempt whose answer was lost stays
    /// known, also when the view has words from before it.
    public func keep(_ draft: NewTask, for place: NewTaskPlace) throws(Problem) {
        var draft = draft
        draft.attempt = self.draft(for: place)?.attempt
        try store(draft, for: place)
    }

    private func store(_ draft: NewTask, for place: NewTaskPlace) throws(Problem) {
        drafts[place] = draft
        do {
            if draft.isEmpty { try storage.remove(place.fileName) } else { try storage.write(draft, place.fileName) }
        } catch { throw .notSaved(error.localizedDescription) }
    }

    /// Only the attempt: the owner may have written on meanwhile, in another window.
    private func store(_ attempt: NewTask.Attempt?, for place: NewTaskPlace) throws(Problem) {
        var draft = draft(for: place) ?? NewTask()
        draft.attempt = attempt
        try store(draft, for: place)
    }

    /// Make the task of this draft, and forget the draft. When the answer of
    /// the last attempt was lost, the hub is asked first if that task is there.
    public func create(_ draft: NewTask, from place: NewTaskPlace) async throws(Problem) -> BuzzTask {
        guard creating == nil else { throw .busy }
        guard let title = draft.title.trimmed else { throw .refused("A task needs a title.") }
        let filesPlace = Destination.newTask(place)
        guard texts.adding[filesPlace] == nil else { throw .notUploaded("A file is still being added.") }
        let attached = texts[filesPlace].attached
        guard attached.count <= AttachedFile.mostFiles else { throw .notUploaded(AttachProblem.tooMany.localizedDescription) }
        // Now, not in the task below: what comes after this is newer.
        try keep(draft, for: place)
        creating = place
        defer { creating = nil }
        return try await finish { [self] () async throws(Problem) in
            let details = draft.details.trimmed
            // Before the look: an attempt that lands after it is then still a newer one.
            var attempt = NewTask.Attempt(title: title, details: details, target: draft.target, team: draft.team, after: try await newest(), files: attached.map(\.id))
            if let last = self.draft(for: place)?.attempt {
                if let made = try await find(last) {
                    attempt.after = last.after
                    guard attempt == last else {
                        try store(nil, for: place)
                        throw .madeBefore(made)
                    }
                    return done(made, draft, place, attached)
                }
            }
            var names = try await upload(attached)
            // Before it goes out: the app may end before the answer comes.
            try store(attempt, for: place)

            var fields: [String: Field] = ["title": .text(title), "description": .of(details), "attachments": .list(names)]
            switch draft.target {
            case .nobody: if let team = draft.team { fields["team_id"] = .number(team) }
            case .team(let id): fields["team_id"] = .number(id)
            case .agent(let name):
                fields["assignee"] = .text(name)
                if let team = draft.team { fields["team_id"] = .number(team) }
            }
            var answer = await send("POST", "/tasks", fields)
            if case .refused(400, "unknown attachment") = answer, !names.isEmpty {
                // An upload that waited too long is gone there. Nothing was made.
                try store(nil, for: place)
                await client.forgetUploads(attached)
                names = try await upload(attached)
                fields["attachments"] = .list(names)
                try store(attempt, for: place)
                answer = await send("POST", "/tasks", fields)
            }
            var made: BuzzTask?
            switch answer {
            case .done(let reply):
                made = Self.task(in: reply)
                if made == nil { made = try? await find(attempt) }
                guard made != nil else { throw .notConfirmed(.notBuzz(status: reply.status)) }
            case .refused(_, let words):
                try? store(nil, for: place)
                throw .refused(words)
            case .unclear(let why):
                made = try? await find(attempt)
                guard made != nil else { throw .notConfirmed(why) }
            }
            return done(made!, draft, place, attached)
        }
    }

    private func upload(_ attached: [AttachedFile]) async throws(Problem) -> [String] {
        do throws(HubClient.NotUploaded) { return try await client.upload(attached) } catch { throw .notUploaded(error.words) }
    }

    /// The hub has the task: its draft and files leave this device. Words
    /// written since then stay, as a new draft.
    private func done(_ task: BuzzTask, _ sent: NewTask, _ place: NewTaskPlace, _ attached: [AttachedFile]) -> BuzzTask {
        var left = draft(for: place) ?? NewTask()
        left.attempt = nil
        try? store(left.says(sent) ? NewTask() : left, for: place)
        for file in attached { texts[.newTask(place)].attached.removeAll { $0.id == file.id } }
        files.remove(attached.map(\.id))
        onChange(task.id, task)
        return task
    }

    private func newest() async throws(Problem) -> Int {
        struct Answer: Decodable { var ids: [Int] }
        do { return try await client.get("/tasks/ids", as: Answer.self).ids.max() ?? 0 } catch { throw .notSent(HubError(error)) }
    }

    private func find(_ attempt: NewTask.Attempt) async throws(Problem) -> BuzzTask? {
        do {
            for task in try await client.allTasks() where task.id > attempt.after && task.title == attempt.title {
                // A finished one comes without its text.
                let whole = task.needsText ? try await client.task(task.id) : task
                if whole.details?.trimmed == attempt.details { return whole }
            }
            return nil
        } catch { throw .notSent(HubError(error)) }
    }

    // MARK: Words not sent

    public func words(for id: Int) -> TaskWords { words[id] ?? storage.read("words-\(id).json") ?? TaskWords() }

    public func keep(_ next: TaskWords, for id: Int) throws(Problem) {
        var next = next
        if next.note?.trimmed == nil { next.note = nil }
        if next.edit?.isChanged == false { next.edit = nil }
        words[id] = next
        do {
            if next == TaskWords() { try storage.remove("words-\(id).json") } else { try storage.write(next, "words-\(id).json") }
        } catch { throw .notSaved(error.localizedDescription) }
    }

    private func forget(of id: Int, _ empty: (inout TaskWords) -> Void) {
        var next = words(for: id)
        empty(&next)
        try? keep(next, for: id)
    }

    // MARK: Changes

    public func assign(_ task: BuzzTask, to target: TaskTarget) async throws(Problem) -> BuzzTask {
        switch target {
        // The hub keeps a task's team when it goes to an agent.
        case .agent(let name): try await change(task.id, ["assignee": .text(name)]) { $0.assignee == name }
        case .team(let id): try await change(task.id, ["team_id": .number(id), "assignee": .none]) { $0.teamID == id && $0.assignee == nil }
        case .nobody: try await change(task.id, ["assignee": .none, "team_id": .none]) { $0.assignee == nil && $0.teamID == nil }
        }
    }

    /// Mark an open task as picked up. Somebody must have it.
    public func start(_ task: BuzzTask) async throws(Problem) -> BuzzTask {
        guard task.hasHolder else { throw .refused("Assign this task first.") }
        return try await change(task.id, ["status": .text("picked_up")]) { $0.status == .pickedUp }
    }

    /// A task that has a note keeps it, unless the owner writes another.
    public func complete(_ task: BuzzTask, note: String? = nil) async throws(Problem) -> BuzzTask {
        guard let note = note?.trimmed else {
            guard task.hasNote else { throw .needsNote }
            return try await change(task.id, ["status": .text("done")]) { $0.status == .done }
        }
        let now = try await change(task.id, ["status": .text("done"), "note": .text(note)]) { $0.status == .done && $0.note == note }
        // What was written since then stays.
        if words(for: task.id).note?.trimmed == note { forget(of: task.id) { $0.note = nil } }
        return now
    }

    public func reopen(_ task: BuzzTask) async throws(Problem) -> BuzzTask {
        let status: BuzzTask.Status = task.hasHolder ? .pickedUp : .open
        return try await change(task.id, ["status": .text(status.rawValue)]) { $0.status == status }
    }

    /// Save a new title and text. `original` is the task as it was when the
    /// owner began; if it has changed since, nothing is sent.
    public func edit(_ original: BuzzTask, title: String, details: String) async throws(Problem) -> BuzzTask {
        guard let title = title.trimmed else { throw .refused("A task needs a title.") }
        guard !original.needsText else { throw .refused("The text of this task is not loaded yet.") }
        let details = details.trimmed
        func isSaved(_ task: BuzzTask) -> Bool { task.title == title && task.details?.trimmed == details }
        let saved = try await alone(original.id) { [self] () async throws(Problem) in
            let now: BuzzTask
            do { now = try await client.task(original.id) } catch { throw Self.reading(HubError(error)) }
            onChange(now.id, now)
            if isSaved(now) { return now }
            guard now.title == original.title, now.details == original.details else { throw .changed(now) }
            var fields: [String: Field] = [:]
            if now.title != title { fields["title"] = .text(title) }
            if now.details?.trimmed != details { fields["description"] = .of(details) }
            return try await patch(original.id, fields, isDone: isSaved)
        }
        if let edit = words(for: original.id).edit, edit.title.trimmed == title, edit.details.trimmed == details { forget(of: original.id) { $0.edit = nil } }
        return saved
    }

    /// Delete a task for ever. The view asks first.
    public func trash(_ task: BuzzTask) async throws(Problem) {
        let id = task.id
        try await alone(id) { [self] () async throws(Problem) in
            switch await send("DELETE", "/tasks/\(id)") {
            case .done: break
            case .refused(404, _): break // it is gone
            case .refused(_, let words): throw .refused(words)
            case .unclear(let why):
                do {
                    let task = try await client.task(id)
                    onChange(id, task)
                    throw Problem.notConfirmed(why)
                } catch {
                    guard case .refused(404, _) = HubError(error) else { throw .notConfirmed(why) }
                }
            }
            forget(of: id) { $0 = TaskWords() }
            onChange(id, nil)
        }
    }

    // MARK: Ping

    public enum PingState: Hashable, Sendable {
        /// Only a task in progress can be asked about.
        case never
        case nobody
        case offline(String)
        /// Asked at this time. The hub takes one in ten minutes.
        case asked(Date)
        case ready(String)
    }

    /// `thread` has the newest ping when the polled task does not show it yet.
    public func pingState(of task: BuzzTask, in snapshot: Snapshot?, thread: TaskThread? = nil, at now: Date = .now) -> PingState {
        guard task.status == .pickedUp else { return .never }
        let last = [task.lastPing, pings[task.id], thread?.comments.last(where: \.isPing)?.date].compactMap(\.self).max()
        if let last, now.timeIntervalSince(last) < Self.pingInterval { return .asked(last) }
        guard let name = task.holder(in: snapshot?.teams ?? []) else { return .nobody }
        if let agent = snapshot?.agents.first(where: { $0.id == name }), agent.status == .stopped { return .offline(name) }
        return .ready(name)
    }

    static let pingInterval: TimeInterval = 600

    /// Ask the task's holder to write on its thread how it goes. The answer
    /// is a line to show, when there is something to know.
    public func ping(_ task: BuzzTask) async throws(Problem) -> String? {
        struct Answer: Decodable {
            struct Delivery: Decodable { var ok: Bool, status: String?, recipient: String? }
            var comment: Comment, delivery: Delivery
        }
        struct Recent: Decodable { struct Detail: Decodable { var last_ping_at: Date }; var detail: Detail }
        let id = task.id
        return try await alone(id) { [self] () async throws(Problem) in
            @MainActor func unclear(_ why: HubError) async throws(Problem) -> String? {
                guard let now = try? await client.task(id) else { throw .notConfirmed(why) }
                onChange(id, now)
                guard let ping = now.lastPing, ping > task.lastPing ?? .distantPast, ping > pings[id] ?? .distantPast else { throw .notConfirmed(why) }
                pings[id] = ping
                return "Asked, but it is not known if the agent got it."
            }
            let reply: HubReply
            do { reply = try await client.ask("POST", "/tasks/\(id)/ping", [String: Field]()) } catch { return try await unclear(HubError(error)) }
            switch Reply(reply) {
            case .done:
                guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) else { return try await unclear(.notBuzz(status: reply.status)) }
                pings[id] = answer.comment.date
                let name = answer.delivery.recipient ?? "the agent"
                if answer.delivery.ok { return nil }
                return switch answer.delivery.status {
                case "unknown": "Asked, but it is not known if \(name) got it."
                case "held": "Saved. The hub delivers it when \(name) is ready."
                default: "Saved on the thread, but not delivered to \(name)."
                }
            case .refused(_, let words): throw .refused(words)
            case .unclear(let why):
                // 429 is clear here: somebody asked less than ten minutes ago.
                if reply.status == 429, let recent = try? JSONDecoder.buzz.decode(Recent.self, from: reply.body) {
                    pings[id] = recent.detail.last_ping_at
                    return "Somebody has asked a short time ago."
                }
                return try await unclear(why)
            }
        }
    }

    // MARK: -

    private enum Reply {
        case done(HubReply), refused(Int, String), unclear(HubError)

        init(_ reply: HubReply) {
            // A 200 is not enough: a hotel's login page has that too.
            do { self = .done(try HubClient.judge(reply)) } catch {
                let error = HubError(error)
                if !error.isUnclear, case .refused(let status, let words) = error { self = .refused(status, words) } else { self = .unclear(error) }
            }
        }
    }

    private func send(_ method: String, _ path: String, _ fields: [String: Field]? = nil) async -> Reply {
        do { return Reply(try await client.ask(method, path, fields)) } catch { return .unclear(HubError(error)) }
    }

    private func change(_ id: Int, _ fields: [String: Field], isDone: @escaping @MainActor (BuzzTask) -> Bool) async throws(Problem) -> BuzzTask {
        try await alone(id) { [self] () async throws(Problem) in try await patch(id, fields, isDone: isDone) }
    }

    private func patch(_ id: Int, _ fields: [String: Field], isDone: @MainActor (BuzzTask) -> Bool) async throws(Problem) -> BuzzTask {
        let why: HubError
        switch await send("PATCH", "/tasks/\(id)", fields) {
        case .done(let reply):
            if let task = Self.task(in: reply) { onChange(id, task); return task }
            why = .notBuzz(status: reply.status)
        case .refused(404, let words) where words == "unknown task":
            onChange(id, nil)
            throw .gone
        case .refused(_, let words): throw .refused(words)
        case .unclear(let error): why = error
        }
        guard let now = try? await client.task(id) else { throw .notConfirmed(why) }
        onChange(id, now)
        guard isDone(now) else { throw .notConfirmed(why) }
        return now
    }

    private static func reading(_ error: HubError) -> Problem {
        if case .refused(404, _) = error { return .gone }
        return .notSent(error)
    }

    private static func task(in reply: HubReply) -> BuzzTask? {
        struct Answer: Decodable { var task: BuzzTask }
        return try? JSONDecoder.buzz.decode(Answer.self, from: reply.body).task
    }

    private func alone<T: Sendable>(_ id: Int, _ work: @escaping @MainActor () async throws(Problem) -> T) async throws(Problem) -> T {
        guard !busy.contains(id) else { throw .busy }
        busy.insert(id)
        defer { busy.remove(id) }
        return try await finish(work)
    }

    /// To its end, also when the view that asked is gone.
    private func finish<T: Sendable>(_ work: @escaping @MainActor () async throws(Problem) -> T) async throws(Problem) -> T {
        let all = Task { () async -> Result<T, Problem> in
            do throws(Problem) { return .success(try await work()) } catch { return .failure(error) }
        }
        return try await all.value.get()
    }

    /// A field of a request. `none` is sent as null, which clears it.
    private enum Field: Encodable, Sendable {
        case text(String), number(Int), list([String]), none

        static func of(_ text: String?) -> Field { text.map { .text($0) } ?? .none }

        func encode(to encoder: any Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .text(let text): try c.encode(text)
            case .number(let number): try c.encode(number)
            case .list(let list): try c.encode(list)
            case .none: try c.encodeNil()
            }
        }
    }
}

extension TaskActions.Problem: LocalizedError {
    public var errorDescription: String? {
        switch self {
        case .busy: "The last change is still on its way."
        case .notSent(let why): "Nothing was sent. " + why.localizedDescription
        case .notUploaded(let why): "Not created. " + why
        case .refused(let words): words
        case .notConfirmed(let why): "Not confirmed. " + why.localizedDescription + " Look at the task before you do it again."
        case .needsNote: "Write how to check the result."
        case .changed: "The title or the text was changed meanwhile. Your words are still here."
        case .madeBefore(let task): "The task you sent before was made: #\(task.id). What you wrote since then is still here."
        case .gone: "This task is gone."
        case .notSaved(let why): "This device could not save it, so nothing was sent. " + why
        }
    }
}

extension BuzzTask {
    /// A note with words in it. A task without one cannot be completed just so.
    public var hasNote: Bool { note?.trimmed != nil }

    var hasHolder: Bool { assignee != nil || teamID != nil }

    /// Who has it: its agent, else the queen of its team.
    public func holder(in teams: [Team]) -> String? { assignee ?? teams.first { $0.id == teamID }?.queen }

    public var target: TaskTarget { assignee.map { .agent($0) } ?? teamID.map { .team($0) } ?? .nobody }

    /// For how many hours a task in progress has had no word, from four on.
    public func quietHours(at now: Date = .now) -> Int? {
        guard status == .pickedUp else { return nil }
        let hours = Int(now.timeIntervalSince(max(updated, lastReply ?? .distantPast)) / 3600)
        return hours >= 4 ? hours : nil
    }
}

extension HubAddress {
    /// The page's address of a task, or of one comment on it.
    public func page(ofTask id: Int, comment: Int? = nil) -> URL {
        URL(string: url.absoluteString + "/#/tasks?q=%23\(id)" + (comment.map { "&comment=\($0)" } ?? ""))!
    }
}
