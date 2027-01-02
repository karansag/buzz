import Foundation
import Observation
import Testing
@testable import BuzzKit

/// How long the work takes with as much data as a busy hub has. All of it is
/// invented; only the amounts are real. Run it alone, as a release build:
///
///     BUZZKIT_AMOUNTS=1 swift test -c release -Xswiftc -enable-testing --filter Amounts
@MainActor @Suite(.serialized, .enabled(if: ProcessInfo.processInfo.environment["BUZZKIT_AMOUNTS"] != nil))
struct Amounts {
    // MARK: Invented data

    nonisolated private static let words = "meadow clover gauge the rain of north and count bee a hive seven path is open `net/gate.py` **late** walk field over to #42 in".split(separator: " ").map(String.init)

    nonisolated private static func text(_ length: Int, _ seed: Int) -> String {
        var all = "", i = seed
        while all.utf8.count < length {
            i = (i &* 7 &+ 5) % 9973
            all += words[i % words.count] + (i % 41 == 0 ? "\n\n- " : i % 17 == 0 ? ".\n" : " ")
        }
        return String(all.prefix(length))
    }

    /// Many of middle length and a few long ones, as on a real hub.
    nonisolated private static func length(_ i: Int, _ middle: Int, _ long: Int) -> Int { i % 20 == 0 ? long : middle / 2 + i % 7 * middle / 6 }

    nonisolated private static func message(_ id: Int) -> [String: Any] {
        ["id": id, "sender": "agent\(id % 46)", "recipient": id % 3 == 0 ? "owner" : "agent\(id % 45 + 1)", "content": text(length(id, 330, 2000), id), "ts": Double(id), "status": "delivered", "rev": id,
         "context": "task #\(id)", "delivered_at": Double(id), "attachments": [String](), "other": text(380, id)]
    }

    nonisolated private static func task(_ id: Int, whole: Bool) -> [String: Any] {
        var task: [String: Any] = ["id": id, "title": text(70, id), "status": whole ? "picked_up" : "done", "assignee": "agent\(id % 46)", "team_id": id % 8 + 1, "created_at": Double(id), "updated_at": Double(id), "comment_count": id % 12,
                                   "attachments": [String](), "depends_on": [Int](), "worktree": "/work/task-\(id)", "other": text(130, id)]
        if whole { task["description"] = text(length(id, 800, 2500), id) } else { task["needs_text"] = true }
        return task
    }

    private struct Server {
        var version = 1, newest = 300, asks = 0
        var sections: [String: Any] = [
            "recipients": (0..<46).map { ["user_id": "agent\($0)", "flavor": "claude", "pane_alive": true, "team_id": $0 % 8 + 1, "model": "m", "cwd": "/work/\($0)", "description": text(1250, $0)] as [String: Any] },
            "teams": (1...8).map { ["id": $0, "name": "Team \($0)", "queen": "agent\($0)"] as [String: Any] },
            "messages": (1...300).map(message), "tasks": (1331...1388).map { task($0, whole: true) }, "task_counts": ["done": 1330, "picked_up": 58],
            "waiting": [[String: Any]](), "pins": (1...13).map(message),
        ]
        var stamps: [String: String] = [:]

        mutating func full() -> HubReply {
            sections["activity"] = activity()
            stamps = sections.mapValues { _ in "1" }
            return answer(sections)
        }
        func activity() -> [String: Any] { Dictionary(uniqueKeysWithValues: (0..<46).map { ("agent\($0)", ["status": ($0 + version) % 3 == 0 ? "idle" : "working", "context_percent": ($0 + version) % 90] as [String: Any]) }) }
        func answer(_ more: [String: Any]) -> HubReply { .json(more.merging(["now": 1.5, "boot": "b1", "stamps": stamps]) { a, _ in a }, etag: "\"\(version)\"") }
        mutating func activityChanged() -> HubReply {
            version += 1
            stamps["activity"] = "\(version)"
            return answer(["activity": activity()])
        }
        mutating func messageCame() -> HubReply {
            version += 1
            newest += 1
            stamps["messages"] = "\(version)"
            return answer(["messages_delta": ["window": (newest - 299...newest).map { [$0, $0] }, "items": [message(newest)]] as [String: Any]])
        }
        mutating func tasksChanged() -> HubReply {
            version += 1
            stamps["tasks"] = "\(version)"
            return answer(["tasks": (1331...1388).map { id in task(id, whole: true).merging(["updated_at": Double(id + version)]) { _, b in b } }])
        }
    }

    // MARK: Measuring

    /// The quickest of some runs: other programs only make it slower.
    private func time(_ name: String, runs: Int = 15, before: () async throws -> Void = {}, _ work: () async throws -> Void) async throws {
        var best = Duration.seconds(999)
        for _ in 0..<runs {
            try await before()
            best = min(best, try await ContinuousClock().measure { try await work() })
        }
        let (seconds, rest) = best.components
        say(name, String(format: "%.3f ms", Double(seconds) * 1000 + Double(rest) / 1e15))
    }

    private func say(_ name: String, _ value: String) { print("amount |", name, "|", value, "|") }

    /// On Linux what it holds now, elsewhere the most so far.
    private func memory(_ name: String) {
        #if os(Linux)
            let pages = (try? String(contentsOfFile: "/proc/self/statm", encoding: .utf8))?.split(separator: " ").dropFirst().first.flatMap { Int($0) } ?? 0
            say("memory after " + name, "\(pages * 4 / 1024) MB")
        #else
            var usage = rusage()
            getrusage(RUSAGE_SELF, &usage)
            say("memory after " + name, "\(usage.ru_maxrss / 1024 / 1024) MB")
        #endif
    }

    /// Does this work make views read the snapshot again?
    private func wakes(_ page: () -> Void, _ work: () async -> Void) async -> Bool {
        final class Flag: @unchecked Sendable { var isSet = false }
        let flag = Flag()
        withObservationTracking { page() } onChange: { flag.isSet = true }
        await work()
        return flag.isSet
    }

    @Test func state() async throws {
        memory("nothing")
        let server = Box(Server()), fake = Fake(), folder = Folder(), full = server.value.full()
        say("size of the whole state", "\(full.body.count / 1024) KB")
        var kept = StateMemory()
        try await time("read the whole state") { kept = StateMemory(); _ = try kept.apply(full, at: .now) }
        var next = full
        try await time("read a change of activity", before: { next = server.value.activityChanged() }) { _ = try kept.apply(next, at: .now) }
        try await time("read one new message", before: { next = server.value.messageCame() }) { _ = try kept.apply(next, at: .now) }
        try await time("read a change of the tasks", before: { next = server.value.tasksChanged() }) { _ = try kept.apply(next, at: .now) }
        memory("reading states")

        server.value = Server()
        let first = server.value.full()
        fake.on("/api/state") { _ in first }
        fake.on("/api/agents/agent3/messages") { request in
            let before = request.path.split(separator: "=").last.flatMap { Int($0) } ?? 300
            return .json(["messages": (max(1, before - 200)..<before).map { ($0, Self.message($0)) }.map { $0.1.merging(["sender": "agent3", "recipient": "owner"]) { _, b in b } }, "has_more": true])
        }
        let hub = hub(fake, folder: folder.url)
        await hub.refresh()
        fake.on("/api/state") { _ in HubReply(status: 304) }
        try await time("a look without a change, all of it") { await hub.refresh() }
        // A page that asks for one agent, as an open chat does.
        for (name, reply) in [("no change", HubReply(status: 304)), ("a new message", server.value.messageCame()), ("a change of the tasks", server.value.tasksChanged()), ("a change of activity", { _ = server.value.activityChanged(); return server.value.activityChanged() }())] {
            fake.on("/api/state") { _ in reply }
            say("\(name) wakes a page about one agent", "\(await wakes({ _ = hub.agent("agent3")?.status; _ = hub.team(1); _ = hub.questions.count }) { await hub.refresh() })")
        }
        fake.on("/api/state") { _ in HubReply(status: 304) }
        say("a look without a change wakes the lists", "\(await wakes({ _ = hub.snapshot?.agents.count; _ = hub.chats.count }) { await hub.refresh() })")
        func put(_ reply: HubReply) { fake.on("/api/state") { _ in reply } }
        try await time("a change of activity, no chat open", before: { put(server.value.activityChanged()) }) { await hub.refresh() }
        fake.on("/api/state") { _ in HubReply(status: 304) }
        let chat = hub.chat(with: "agent3")
        chat.show((-4844...300).map { Message(id: $0, from: $0 % 2 == 0 ? "owner" : "agent3", to: $0 % 2 == 0 ? "agent3" : "owner", "Text \($0)") })
        try await time("the same, with a chat of 5144 messages") { await hub.refresh() }
        try await time("a change of activity, with that chat", before: { put(server.value.activityChanged()) }) { await hub.refresh() }
        try await time("one new message, with that chat", before: { put(server.value.messageCame()) }) { await hub.refresh() }
        try await time("a change of the tasks, with that chat", before: { put(server.value.tasksChanged()) }) { await hub.refresh() }

        await hub.pause()
        let file = try #require(FileManager.default.enumerator(at: folder.url, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL }.first { $0.lastPathComponent == "state.json" })
        say("size of the kept copy", "\(try Data(contentsOf: file).count / 1024) KB")
        try await time("save the kept copy") { hub.start(); await hub.pause() }
        try await time("start with the kept copy") { #expect(self.hub(fake, folder: folder.url).snapshot?.tasks.count == 58) }
        memory("the kept copy")
    }

    private func hub(_ fake: Fake, folder: URL?) -> Hub { BuzzKitTests.hub(fake, folder: folder) }

    final class Box<Value>: @unchecked Sendable {
        var value: Value
        init(_ value: Value) { self.value = value }
    }

    @Test func tasks() async throws {
        let fake = Fake(), server = Box(Server()), first = server.value.full()
        fake.on("/api/state") { _ in first }
        let all = (1...1388).map { Self.task($0, whole: $0 > 1330) }
        let whole = HubReply.json(["tasks": all])
        say("size of all tasks", "\(whole.body.count / 1024) KB")
        fake.on("/tasks?compact") { _ in whole }
        fake.on("/tasks/text") { request in
            let ids = request.path.split(separator: "=").last!.split(separator: ",").compactMap { Int($0) }
            return .json(["tasks": ids.map { ["id": $0, "updated_at": Double($0), "description": Self.text(Self.length($0, 400, 4500), $0), "note": Self.text(Self.length($0, 500, 4000), $0 + 1)] as [String: Any] }])
        }
        let hub = hub(fake, folder: nil), list = hub.taskList
        await hub.refresh()
        try await time("read all tasks", runs: 5) { _ = try await HubClient(here, transport: fake).allTasks() }
        await list.open()
        #expect(list.tasks.count == 1388)
        try await time("the first search, with all texts to load", runs: 1) {
            var longest = Duration.zero
            func step(_ work: () -> Void) { longest = max(longest, ContinuousClock().measure(work)) }
            step { list.filter.text = "clo" }
            while list.isLoading {
                // It should take a millisecond. More: the main thread was busy.
                longest = max(longest, await ContinuousClock().measure { try? await Task.sleep(for: .milliseconds(1)) })
            }
            say("the longest time that the screen stands still in it", String(format: "%.0f ms", Double(longest.components.attoseconds) / 1e15))
        }
        #expect(!list.results.hits.isEmpty && list.problem == nil)
        var i = 0
        let typed = ["clov", "clove", "clover", "clover r", "clover ra"]
        try await time("one more letter in the search", runs: 15) { list.filter.text = typed[i % 5]; i += 1 }
        list.filter.text = ""
        try await time("no search: the list again", runs: 15) { list.filter.oldestFirst.toggle() }
        func put(_ reply: HubReply) { fake.on("/api/state") { _ in reply } }
        try await time("a new message while the list is open", before: { put(server.value.messageCame()) }) { await hub.refresh() }
        try await time("a change of activity while the list is open", before: { put(server.value.activityChanged()) }) { await hub.refresh() }
        try await time("a change of the tasks while the list is open", before: { put(server.value.tasksChanged()) }) { await hub.refresh() }
        memory("all tasks with their texts")
    }

    @Test func texts() async throws {
        for (name, length) in [("a usual text", 350), ("the longest message", 10_700), ("the longest task", 32_500)] {
            let text = Self.text(length, 3)
            try await time("Markdown of \(name), \(length) characters") { _ = Markdown(text) }
        }
        let chat = (1...60).map { Self.text(Self.length($0, 350, 1900), $0) }
        try await time("Markdown of 60 messages") { for text in chat { _ = Markdown(text) } }
        memory("Markdown")
    }

    @Test func outbox() async throws {
        let fake = Fake(), folder = Folder(), place = Destination.agent("agent1"), photo = Data(repeating: 7, count: 3_000_000)
        fake.on("/attachments") { _ in throw HubError.noAnswer }
        let hub = hub(fake, folder: folder.url)
        try await time("attach a photo of 3 MB", runs: 10) { try await hub.attach(photo, name: "a.jpg", to: place) }
        hub.drafts[place].text = "See"
        try await time("send it with 10 photos, until the field is free", runs: 1) { try hub.send(place) }
        for i in 0..<50 { hub.drafts[place].text = Self.text(350, i); try hub.send(place) }
        await hub.outbox.finishSending()
        try await time("start with 51 texts and 30 MB of files that wait") { #expect(self.hub(fake, folder: folder.url).outbox.items.count == 51) }
        memory("30 MB of files")
    }
}
