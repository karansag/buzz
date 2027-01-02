import Foundation
import Observation

/// Every task of the hub, with its search. `Hub.taskList` has it.
///
/// The state has only the unfinished tasks and those closed in the last day.
/// The others come once, without their texts, and again when the number of
/// tasks changes. A search gets the texts that are missing.
@MainActor @Observable public final class TaskList {
    /// The newest first.
    public private(set) var tasks: [BuzzTask] = []
    public private(set) var results = TaskResults()
    public var filter = TaskFilter() { didSet { if filter != oldValue { search() } } }
    /// The whole list is here, perhaps an older copy of it.
    public private(set) var isLoaded = false
    /// Older tasks, or texts to search in, are on their way.
    public var isLoading: Bool { isLoadingAll || textLoad != nil }
    /// Why the list, or what the search looked at, is not complete.
    public private(set) var problem: HubError?

    private var isLoadingAll = false
    private var textLoad: Task<Void, Never>?
    @ObservationIgnored private let client: HubClient?
    /// How many views show it, as in `TaskThread`.
    @ObservationIgnored private var views = 0
    private var isOpen: Bool { views > 0 }
    @ObservationIgnored private var all: [BuzzTask] = []
    @ObservationIgnored private var snapshot: Snapshot?
    /// Tasks seen newer, or with more text, than in the whole list.
    @ObservationIgnored private var seen: [Int: BuzzTask] = [:]
    /// Made here a moment ago: neither the whole list nor the state has them yet.
    @ObservationIgnored private var made: Set<Int> = []
    @ObservationIgnored private var gone: Set<Int> = []
    @ObservationIgnored private var texts: [Int: Text] = [:]
    @ObservationIgnored private var counts: [BuzzTask.Status: Int]?
    @ObservationIgnored private var lastTry = Date.distantPast
    @ObservationIgnored private var line: Task<Void, Never>?
    @ObservationIgnored private var searcher = TaskSearcher()

    private struct Text: Sendable { var updated: Date, details: String? = nil, note: String? = nil, isMissing = false }

    init(_ client: HubClient?) { self.client = client }

    /// The list is on the screen. It stays current until `close`.
    public func open() async {
        views += 1
        if !isLoaded || counts != snapshot?.taskCounts || problem != nil { await reload() }
    }

    public func close() { views = max(0, views - 1) }

    public func reload() async {
        guard let client else { return }
        let before = line
        let mine = Task {
            await before?.value
            isLoadingAll = true
            defer { isLoadingAll = false }
            lastTry = .now
            let asked = snapshot?.taskCounts
            do {
                let found = try await client.allTasks()
                all = found
                isLoaded = true
                counts = asked
                problem = nil
                let ids = Set(found.map(\.id))
                made.subtract(ids)
                texts = texts.filter { ids.contains($0.key) && !$0.value.isMissing }
            } catch { problem = HubError(error) }
            merge()
        }
        line = mine
        await mine.value
    }

    /// The state as the hub told it now.
    func take(_ next: Snapshot) {
        let isSame = snapshot?.tasks == next.tasks, isFound = snapshot?.teams == next.teams && snapshot.map(live) == live(next)
        snapshot = next
        if !isSame { merge() } else if !isFound { search() }
        guard isOpen, !isLoadingAll else { return }
        // After a failure not at each look: the list is large.
        if isLoaded ? counts != next.taskCounts && (problem == nil || waited) : waited { Task { await reload() } }
    }

    private var waited: Bool { Date.now.timeIntervalSince(lastTry) > 10 }

    /// A task as it is after an action, or that it is gone (nil).
    func note(_ id: Int, _ task: BuzzTask?) {
        if let task {
            seen[id] = task
            if !all.contains(where: { $0.id == id }) { made.insert(id) }
        } else { gone.insert(id) }
        merge()
    }

    private func merge() {
        var byID = Dictionary(all.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        let current = snapshot?.tasks ?? []
        for task in current { byID[task.id] = task }
        // A task leaves the state a day after it is done: that does not mean it is
        // gone. One that neither list has is gone, except when it is this new.
        for (id, last) in seen {
            guard let task = byID[id] else {
                if made.contains(id) { byID[id] = last } else { seen[id] = nil }
                continue
            }
            if last.updated < task.updated { seen[id] = nil } else if last.updated > task.updated { byID[id] = last } else if task.needsText { byID[id] = last }
        }
        for task in current { seen[task.id] = byID[task.id] }
        for id in gone { byID[id] = nil }
        tasks = byID.values.sorted { $0.id > $1.id }.map { task in
            guard task.needsText, let text = texts[task.id], text.updated == task.updated, !text.isMissing else { return task }
            var whole = task
            (whole.details, whole.note, whole.needsText) = (text.details, text.note, false)
            return whole
        }
        search()
    }

    private func live(_ snapshot: Snapshot) -> Set<String> { Set(snapshot.agents.filter { $0.status != .stopped }.map(\.id)) }

    private func search() {
        let next = searcher.results(filter, tasks, teams: snapshot?.teams ?? [], live: snapshot.map(live) ?? [])
        if next != results { results = next }
        loadTexts()
    }

    /// A search looks at every task, so it needs every text.
    private func loadTexts() {
        let query = TaskQuery(filter.text)
        guard let client, textLoad == nil, !query.isEmpty, query.picked(in: tasks) == nil else { return }
        let missing = tasks.filter { $0.needsText && texts[$0.id]?.updated != $0.updated }
        guard !missing.isEmpty else { return }
        textLoad = Task {
            let parts = stride(from: 0, to: missing.count, by: 300).map { missing[$0..<min($0 + 300, missing.count)].map(\.id) }
            var found: [Int: Text] = [:], failure: HubError?
            await withTaskGroup(of: Result<[(HubClient.TaskText, TaskSearcher.Read)], HubError>.self) { group in
                for ids in parts {
                    group.addTask {
                        // Their words are taken apart here, away from the main thread.
                        do { return .success(try await client.texts(of: ids).map { ($0, TaskSearcher.Read(note: $0.note, details: $0.description)) }) } catch { return .failure(HubError(error)) }
                    }
                }
                for await part in group {
                    switch part {
                    case .success(let rows):
                        for (row, words) in rows {
                            found[row.id] = Text(updated: row.updated_at, details: row.description, note: row.note)
                            searcher.learn(words, of: row.id)
                        }
                    case .failure(let why): failure = why
                    }
                }
            }
            for task in missing {
                // A text of another version is no use: the next whole list sets it right.
                texts[task.id] = found[task.id].flatMap { $0.updated == task.updated ? $0 : nil } ?? Text(updated: task.updated, isMissing: true)
            }
            if let failure { problem = failure }
            textLoad = nil
            merge()
        }
    }
}

extension HubClient {
    struct TaskText: Decodable, Sendable { var id: Int, updated_at: Date, description: String?, note: String? }

    func texts(of ids: [Int]) async throws -> [TaskText] {
        struct Answer: Decodable { var tasks: [Lossy<TaskText>] }
        return try await get("/tasks/text?ids=" + ids.map(String.init).joined(separator: ","), as: Answer.self).tasks.compactMap(\.value)
    }
}
