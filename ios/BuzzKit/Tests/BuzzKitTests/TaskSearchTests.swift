import Foundation
import Testing
@testable import BuzzKit

private func day(_ n: Int) -> Date { Date(timeIntervalSince1970: Double(n) * 86400) }

@Suite struct TaskSearches {
    /// 0: found by its title or names. 1: it took the note or a description. Nil: not found.
    private func rank(_ text: String, _ task: BuzzTask, details: Bool = false, teams: [Team] = []) -> Int? {
        var searcher = TaskSearcher(), filter = TaskFilter()
        filter.text = text
        filter.inDescriptions = details
        // Another task is there too, so that a number alone is no choice of this one.
        return searcher.results(filter, [task], teams: teams, live: []).hits.first.map { $0.isDeeper ? 1 : 0 }
    }

    // The cases of web/test/task-search.test.js.

    @Test func shortWordsAreWholeWords() {
        for title in ["Review PR #12", "organize the open PRs", "open-prs-recap.md"] { #expect(rank("pr", BuzzTask(id: 1, title: title)) == 0) }
        #expect(rank("pr", BuzzTask(id: 1, title: "Freeze prompt progress principles")) == nil)
    }

    @Test func longerWordsAreStarts() {
        #expect(rank("review", BuzzTask(id: 1, title: "three reviewers")) == 0)
        #expect(rank("view", BuzzTask(id: 1, title: "three reviewers")) == nil)
        #expect(rank("ÜBER straße", BuzzTask(id: 1, title: "Überblick der Straßen")) == 0)
    }

    @Test func everyTermCounts() {
        let task = BuzzTask(id: 1, title: "Review garden PR #12785")
        #expect(rank("PR review", task) == 0 && rank("PR review dashboard", task) == nil)
    }

    @Test func phrases() {
        let task = BuzzTask(id: 1, title: "organize the open PRs by theme")
        for text in ["\"open prs\"", "“open prs”", "\"open prs", "open-prs"] { #expect(rank(text, task) == 0, "\(text)") }
        for text in ["\"prs open\"", "\"open pr\"", "“prs open”"] { #expect(rank(text, task) == nil, "\(text)") }
        #expect(rank("open-prs", BuzzTask(id: 1, title: "open the PRs")) == nil)
    }

    @Test func whereWordsLook() {
        #expect(rank("open PRs", BuzzTask(id: 2, title: "Recap", note: "Audited 35 open PRs")) == 1)
        let task = BuzzTask(id: 3, title: "Recap", details: "list the open PRs", worktree: "/work/k/garden-task-4")
        #expect(rank("open PRs", task) == nil && rank("open PRs", task, details: true) == 1)
        #expect(rank("garden", task, details: true) == nil)
        #expect(rank("stoat meadow", BuzzTask(id: 1, title: "x", assignee: "stoat", teamID: 3), teams: [Team(id: 3, name: "Meadow")]) == 0)
    }

    @Test func numbersAndLinksLookEverywhere() {
        let task = BuzzTask(id: 768, title: "improve the page", details: "see https://example.com/o/r/pull/12960 first", worktree: "/work/k/garden-task-4")
        for text in ["12960", "https://example.com/o/r/PULL/12960", "pull/12960", "k/garden-task-4"] { #expect(rank(text, task) == 1, "\(text)") }
        #expect(rank("1296", task) == nil)
        #expect(rank("42", BuzzTask(id: 1, title: "v42b")) == 0) // digits end at a letter
    }

    @Test func taskNumbers() {
        let tasks = [BuzzTask(id: 42, title: "a"), BuzzTask(id: 43, title: "fix #42")]
        for text in ["#42", "42", " 42 "] { #expect(TaskQuery(text).picked(in: tasks)?.id == 42, "\(text)") }
        for text in ["99", "42 fix", "fix", "#99999999999999999999999"] { #expect(TaskQuery(text).picked(in: tasks) == nil, "\(text)") }
        #expect(rank("#42", tasks[1]) == nil && rank("42 fix", tasks[1]) == 0 && rank("42 fix", BuzzTask(id: 42, title: "fix the thing")) == 0)
    }

    @Test func marks() {
        func marked(_ query: String, _ text: String) -> [String] { TaskQuery(query).matches(in: text).map { String(text[$0]) } }
        #expect(marked("PR review \"open prs\" 12960 #7", "PRs prompt review reviewers open-prs 129601 12960 #7") == ["PRs", "review", "reviewers", "open-prs", "12960"])
        #expect(marked("#7", "#7").isEmpty && TaskQuery("\"\" ...").isEmpty)
        #expect(marked("o/r", "Um 🐝 O/R o/r") == ["O/R", "o/r"])
        let long = String(repeating: "word ", count: 100) + "needle " + String(repeating: "word ", count: 100)
        let part = TaskQuery("needle").excerpt(of: long)
        #expect(part.contains("needle") && part.hasPrefix("…") && part.hasSuffix("…") && part.count <= 222)
        #expect(TaskQuery("needle").excerpt(of: "short needle") == "short needle")
    }

    // The list around it.

    private let teams = [Team(id: 8, name: "Meadow", queen: "ferret"), Team(id: 3, name: "Brook")]
    private let tasks = [
        BuzzTask(id: 1, title: "Paint the gate", assignee: "stoat", teamID: 3, status: .done, created: day(1)),
        BuzzTask(id: 2, title: "Plant beans", details: "near the gate", assignee: "stoat", teamID: 8, status: .pickedUp, created: day(2)),
        BuzzTask(id: 3, title: "Water beans", teamID: 8, status: .open, created: day(3)),
        BuzzTask(id: 4, title: "Count the birds", note: "the gate has a list", assignee: "otter", teamID: 99, status: .done, created: day(4)),
    ]
    private func find(_ edit: (inout TaskFilter) -> Void) -> TaskResults {
        var searcher = TaskSearcher(), filter = TaskFilter()
        edit(&filter)
        return searcher.results(filter, tasks, teams: teams, live: ["stoat"])
    }

    @Test func orderAndCounts() {
        let all = find { _ in }
        #expect(all.hits.map(\.id) == [4, 3, 2, 1] && all.total == 4 && all.inDescriptions == nil)
        #expect(all.byStatus == [.done: 2, .open: 1, .pickedUp: 1] && all.byAgent == [.init(name: "stoat", count: 2)]) // otter does not run
        #expect(find { $0.oldestFirst = true }.hits.map(\.id) == [1, 2, 3, 4])
        let gate = find { $0.text = "gate" }
        #expect(gate.hits.map(\.id) == [1, 4] && gate.hits.map(\.isDeeper) == [false, true] && gate.inDescriptions == 1)
        #expect(find { $0.text = "gate"; $0.inDescriptions = true }.hits.map(\.id) == [1, 4, 2])
        // Each count leaves its own filter out.
        let done = find { $0.status = .done; $0.agent = "stoat" }
        #expect(done.hits.map(\.id) == [1] && done.byStatus == [.done: 1, .pickedUp: 1] && done.byAgent == [.init(name: "stoat", count: 1)])
        #expect(find { $0.agent = "nobody" }.byAgent.contains(.init(name: "nobody", count: 0)))
    }

    @Test func groups() {
        let all = find { _ in }.groups
        #expect(all.map(\.id) == [8, 3, 0] && all[0].active.map(\.id) == [2, 3] && all[1].done.map(\.id) == [1])
        #expect(all[2].done.map(\.id) == [4]) // a team that is gone
        #expect(all[0].counts == [.pickedUp: 1, .open: 1] && all[0].working.map(\.id) == [2])
        let some = find { $0.text = "paint" }.groups
        #expect(some.map(\.id) == [3])
        #expect(find { $0.team = 8 }.groups.isEmpty && find { $0.team = 8 }.hits.count == 2 && find { $0.byTeam = false }.groups.isEmpty)
    }

    /// Typing must not wait: a second search does not read the texts again.
    @Test func manyTasks() {
        let text = (0..<300).map { "word\($0 % 97) and path/to\($0)" }.joined(separator: " ")
        let many = (1...300).map { BuzzTask(id: $0, title: "Task of bean \($0)", details: text, note: text, status: .done, created: day($0)) }
        var searcher = TaskSearcher(), filter = TaskFilter()
        filter.text = "bean"
        let clock = ContinuousClock()
        let first = clock.measure { _ = searcher.results(filter, many, teams: [], live: []) }
        filter.text = "beans"
        let next = clock.measure { _ = searcher.results(filter, many, teams: [], live: []) }
        #expect(next < first)
    }
}
