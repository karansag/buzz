import Foundation
import Observation

/// The comments on one task. `Hub.thread(of:)` gives it.
@MainActor @Observable public final class TaskThread: Identifiable {
    public let task: Int
    /// Without a gap up to the newest, oldest first.
    public private(set) var comments: [Comment] = []
    /// How many comments come before these.
    public private(set) var earlier = 0
    public private(set) var isLoaded = false
    public private(set) var isLoading = false
    public private(set) var problem: HubError?
    /// Who each choice stands for on this task. An empty list: nobody.
    public private(set) var readers: [CommentReaders: [String]] = [:]
    /// What to know about the last comment that was posted.
    public private(set) var notice: String?

    @ObservationIgnored private let client: HubClient?
    @ObservationIgnored private let outbox: Outbox
    @ObservationIgnored private var quoted: [Int: Comment] = [:]
    /// How many views show it. When an iPad turns, or with a second window, a
    /// new view opens it before the old one closes it.
    @ObservationIgnored private var views = 0
    var isOpen: Bool { views > 0 }
    @ObservationIgnored private var seen: Mark?

    private struct Mark: Equatable { var lastComment: Date?, assignee: String?, team: Int? }

    static let page = 30

    nonisolated public var id: Int { task }

    init(_ task: Int, hub: Hub) {
        self.task = task
        client = hub.isPreview ? nil : hub.client
        outbox = hub.outbox
    }

    public var outgoing: [OutgoingItem] { outbox.items(for: .task(task)) }

    /// A comment by its id, also one that is only quoted here (then only its start).
    public func comment(_ id: Int) -> Comment? { comments.first { $0.id == id } ?? quoted[id] }

    /// The thread is on the screen. It stays current until `close`.
    public func open() async {
        views += 1
        await reload()
    }

    public func close() { views = max(0, views - 1) }

    /// Get what is new.
    public func reload() async {
        await load {
            guard let last = $0.comments.last?.id else {
                let part = try await $1.thread($0.task, .newest, limit: Self.page)
                $0.comments = part.comments
                $0.earlier = part.before
                return part
            }
            var part = try await $1.thread($0.task, .after(last), limit: 200)
            if part.after > 0 {
                // A long time has passed: start again at the end.
                part = try await $1.thread($0.task, .newest, limit: Self.page)
                $0.comments = part.comments
                $0.earlier = part.before
            } else {
                // The same id twice would leave empty room in the list.
                $0.comments += part.comments.filter { $0.id > last }
            }
            return part
        }
    }

    /// Load earlier comments until this one is here. False: the whole thread
    /// is here, without it. Nil: not known, for example after a failed load.
    public func find(_ id: Int) async -> Bool? {
        // `comment` also knows those that are only quoted.
        func isHere() -> Bool { comments.contains { $0.id == id } }
        while !isHere(), earlier > 0, !isLoading {
            let before = comments.count
            await loadEarlier()
            if comments.count == before { break }
        }
        if isHere() { return true }
        return earlier == 0 && problem == nil && !isLoading ? false : nil
    }

    public func loadEarlier() async {
        guard let first = comments.first?.id, earlier > 0 else { return }
        await load {
            let part = try await $1.thread($0.task, .before(first), limit: Self.page)
            guard $0.comments.first?.id == first else { return part }
            $0.comments = part.comments + $0.comments
            $0.earlier = part.before
            return part
        }
    }

    @ObservationIgnored private var line: Task<Void, Never>?

    /// One request at a time, each from what the one before it left.
    private func load(_ ask: @escaping @MainActor (TaskThread, HubClient) async throws -> HubClient.ThreadPart) async {
        guard let client else { return }
        let before = line
        let mine = Task {
            await before?.value
            isLoading = true
            defer { isLoading = false }
            do {
                let part = try await ask(self, client)
                for comment in part.quoted { quoted[comment.id] = comment }
                readers = Dictionary(uniqueKeysWithValues: part.readers.compactMap { key, names in CommentReaders(rawValue: key).map { ($0, names) } })
                isLoaded = true
                problem = nil
            } catch { problem = HubError(error) }
        }
        line = mine
        await mine.value
    }

    func take(_ snapshot: Snapshot) {
        guard isOpen, let task = snapshot.tasks.first(where: { $0.id == task }) else { return }
        let mark = Mark(lastComment: task.lastComment, assignee: task.assignee, team: task.teamID)
        // After a failed load the next look at the hub tries again.
        guard mark != seen || problem != nil else { return }
        let first = seen == nil && isLoaded
        seen = mark
        if first, let last = task.lastComment, comments.last.map({ $0.date >= last }) == true { return }
        Task { await reload() }
    }

    func posted(_ item: OutgoingItem, note: String?) {
        notice = note
        Task {
            await reload()
            if problem == nil { outbox.settle([item.id]) }
        }
    }

    func show(_ comments: [Comment], readers: [CommentReaders: [String]]) {
        self.comments = comments
        self.readers = readers
        isLoaded = true
    }
}
