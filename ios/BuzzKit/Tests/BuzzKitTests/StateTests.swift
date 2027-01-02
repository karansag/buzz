import Foundation
import Observation
import Testing
@testable import BuzzKit

@Suite struct State {
    /// Whoever asks while the hub is being asked wants to see what happened
    /// since: it needs a look that began after its call.
    @MainActor @Test func aRefreshNeverEndsWithAnOlderLook() async {
        for _ in 0..<200 {
            let fake = Fake(), one = hub(fake)
            // Each answer has the number of its look.
            fake.on("/api/state") { _ in
                let look = fake.requests("/api/state").count
                try await Task.sleep(for: .microseconds(200))
                return state(etag: "\"\(look)\"", version: "v\(look)", messages: [message(look)])
            }
            @MainActor func ask() async -> Bool {
                let begun = fake.requests("/api/state").count
                await one.refresh()
                return (one.snapshot?.messages.last?.id ?? 0) > begun
            }
            async let first = ask()
            while fake.requests("/api/state").isEmpty { await Task.yield() }
            async let second = ask()
            async let third = ask()
            #expect(await [first, second, third] == [true, true, true])
        }
    }

    @Test func onlyWhatChangedIsSent() async throws {
        let fake = Fake(), client = HubClient(here, transport: fake)
        fake.on("/api/state") { _ in state(messages: [message(1), message(2, rev: 5)]) }
        let first = try await client.state()
        #expect(first.agents.map(\.status) == [.working] && first.teams[0].name == "Meadow" && first.taskCounts == [.done: 7])
        #expect(fake.requests("/api/state")[0].headers.isEmpty)

        fake.on("/api/state") { _ in HubReply(status: 304) }
        let same = try await client.state()
        #expect(same.messages == first.messages && same.date > first.date)
        let asked = fake.requests("/api/state")[1].headers
        #expect(asked["If-None-Match"] == "\"1\"")
        // Also the section that this app does not read, or the hub never answers 304.
        #expect(Set(asked["X-State-Have"]?.split(separator: ",") ?? []) == ["boot:b1", "rev:5", "activity:v1", "messages:v1", "nodes:v1", "recipients:v1", "tasks:v1", "task_counts:v1", "teams:v1", "waiting:v1"])

        fake.on("/api/state") { _ in
            .json(["boot": "b1", "stamps": ["recipients": "v1", "activity": "v2", "teams": "v1", "messages": "v2", "tasks": "v1", "task_counts": "v1", "waiting": "v1", "nodes": "v1"],
                   "activity": ["stoat": ["status": "idle"]],
                   "messages_delta": ["window": [[2, 5], [3, 6]], "items": [message(3, rev: 6)]]], etag: "\"2\"")
        }
        let next = try await client.state()
        #expect(next.messages.map(\.id) == [2, 3] && next.agents.map(\.status) == [.idle] && next.teams == first.teams)
    }

    @Test(arguments: [
        ["window": [[1, 1], [9, 9]], "items": []], // a row it never saw
        ["window": [[1, 2]], "items": []],         // an older copy of a row
    ] as [[String: [[Int]]]])
    func anAnswerThatDoesNotFitIsAskedForWhole(delta: [String: [[Int]]]) async throws {
        let fake = Fake(), client = HubClient(here, transport: fake)
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        _ = try await client.state()
        fake.on("/api/state") { request in
            if request.headers.isEmpty { return state(version: "v2", messages: [message(9)]) }
            return .json(["boot": "b1", "stamps": ["messages": "v2"], "messages_delta": delta])
        }
        #expect(try await client.state().messages.map(\.id) == [9])
        #expect(fake.requests("/api/state").count == 3)
    }

    @Test func aRestartedHubStartsAnew() async throws {
        let fake = Fake(), client = HubClient(here, transport: fake)
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        _ = try await client.state()
        fake.on("/api/state") { _ in .json(["boot": "b2", "stamps": ["teams": "v1"], "teams": []]) }
        #expect(try await client.state().messages.isEmpty)
    }

    @Test func aPageOfSomethingElseIsNoState() async throws {
        let fake = Fake(), client = HubClient(here, transport: fake)
        fake.on("/api/state") { _ in HubReply(status: 200, body: Data("<html>".utf8)) }
        await #expect(throws: HubError.notBuzz(status: 200)) { try await client.state() }
        fake.on("/api/state") { _ in HubReply(status: 304) }
        await #expect(throws: HubError.notBuzz(status: 304)) { try await client.state() }
    }
}

@MainActor @Suite struct Hubs {
    @Test func itAsksLessOftenWhileAwayAndAtOnceOnReturn() async throws {
        let fake = Fake()
        let hub = hub(fake, Timing(state: .milliseconds(10), away: [.milliseconds(10), .milliseconds(20), .seconds(999)], screen: .seconds(9), retries: [.seconds(9)]))
        #expect(hub.connection == .connecting)
        hub.start()
        await eventually("three looks") { fake.requests("/api/state").count == 3 }
        try await Task.sleep(for: .milliseconds(100))
        #expect(fake.requests("/api/state").count == 3)
        guard case .away(let since, .noAnswer) = hub.connection else { Issue.record("not away"); return }

        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        await hub.pause()
        hub.start() // the app comes back, long before the next look is due
        await eventually("live") { hub.connection == .live }
        #expect(hub.snapshot?.messages.count == 1 && since < .now)
        await hub.pause()
        let count = fake.requests("/api/state").count
        try await Task.sleep(for: .milliseconds(80))
        #expect(fake.requests("/api/state").count == count)
    }

    @Test func aRequestFromBeforeTheBreakHoldsNothingUp() async throws {
        let fake = Fake()
        fake.on("/api/state") { _ in try await Task.sleep(for: .seconds(60)); return state() }
        let hub = hub(fake, .fast)
        hub.start()
        await eventually("asked") { !fake.requests("/api/state").isEmpty }
        fake.on("/api/state") { _ in state() }
        await hub.pause()
        hub.start()
        await eventually("live") { hub.connection == .live }
        await hub.pause()
    }

    @Test func afterAPauseNothingIsAskedAnyMore() async throws {
        for steps in 0..<40 { // the pause comes at another moment each time
            let fake = Fake()
            fake.on("/api/state") { _ in state() }
            let hub = hub(fake, Timing(state: .zero, away: [.zero], screen: .zero, retries: [.zero]))
            hub.start()
            for _ in 0..<steps { await Task.yield() }
            await hub.pause()
            let count = fake.requests("/").count
            try await Task.sleep(for: .milliseconds(5))
            #expect(fake.requests("/").count == count, "after \(steps) steps")
        }
    }

    @Test func theLastStateIsThereWithoutTheHub() async throws {
        let folder = temporaryFolder(), fake = Fake()
        defer { try? FileManager.default.removeItem(at: folder) }
        fake.on("/api/state") { _ in state(messages: [message(5)]) }
        let first = hub(fake, folder: folder)
        first.start()
        await eventually("live") { first.connection == .live }
        await first.pause()
        let again = hub(Fake(), folder: folder)
        #expect(again.snapshot?.messages.map(\.id) == [5] && again.connection == .connecting)
        #expect(again.chats.map(\.name) == ["stoat"] && again.chats[0].latest?.id == 5)
        #expect(again.chat(with: "stoat").messages.map(\.id) == [5])
        await again.refresh()
        #expect(again.snapshot?.messages.count == 1)
        guard case .away = again.connection else { Issue.record("not away"); return }
    }

    @Test func rowsUnreadAndOrder() async throws {
        let folder = temporaryFolder(), fake = Fake()
        defer { try? FileManager.default.removeItem(at: folder) }
        fake.on("/api/chats") { _ in .json(["chats": [["agent": "otter", "last": message(2, "otter")], ["agent": "svc:nightly", "last": message(3, "svc:nightly")], ["agent": "left~1", "last": message(1, "left~1")]]]) }
        fake.on("/api/state") { _ in state(messages: [message(4)], agents: [agent("otter"), agent("stoat"), agent("tapir")]) }
        let one = hub(fake, folder: folder)
        await one.refresh()
        #expect(one.chats.map(\.name) == ["stoat", "svc:nightly", "otter", "tapir"]) // newest first; one that left is not there
        #expect(one.chats.map(\.unread) == [0, 0, 0, 0]) // what was there before the app counts as read
        #expect(one.chats[1].canReply == false)
        fake.on("/api/state") { _ in state(etag: "\"2\"", version: "v2", messages: [message(4), message(5, "otter"), message(6, "owner", "otter"), message(7, "otter"), message(8, "otter", "stoat")], agents: [agent("otter"), agent("stoat")]) }
        await one.refresh()
        #expect(one.chats[0].name == "otter" && one.chats[0].unread == 2 && one.chats[0].latest?.id == 7)
        one.markRead("otter")
        #expect(one.chats[0].unread == 0)
        let again = hub(fake, folder: folder)
        await again.refresh()
        #expect(again.chats[0].unread == 0)
    }

    @Test func questions() async throws {
        let fake = Fake(), hub = hub(fake)
        let waiting = state(waiting: [["id": 11, "version": 2, "user_id": "stoat", "why": "asked", "question": "Red or blue?", "task_ids": [4], "message": ["id": 21, "ts": 1, "content": "Long text"]] as [String: Any], ["user_id": "otter", "why": "last", "message": ["id": 22]], ["id": 12, "user_id": "otter", "why": "asked", "closed": true, "message": ["id": 23]],
                                                     ["user_id": "otter", "why": "question", "message": ["id": 24, "content": "Now?"]], ["user_id": "broken"]])
        fake.on("/api/state") { _ in waiting }
        await hub.refresh()
        #expect(hub.questions.map(\.id) == ["q11", "m24"] && hub.questions.map(\.canClose) == [true, false])
        var missingVersion = hub.questions[0]
        missingVersion.version = nil
        #expect(!missingVersion.canClose)
        #expect(hub.questions[0].text == "Red or blue?" && hub.questions[0].message.sender == "stoat" && hub.questions[0].taskIDs == [4])
        #expect(hub.chats[0].questions == 1)

        fake.on("/owner/send") { _ in .json(["ok": true, "status": "delivered"]) }
        hub.drafts[.agent("stoat")].text = "free text"
        hub.drafts[.answer(agent: "stoat", message: 21)].text = "Blue"
        try hub.send(.answer(agent: "stoat", message: 21))
        await hub.outbox.finishSending()
        let sent = fake.requests("/owner/send")[0].json
        #expect(sent["reply_to"] as? Int == 21 && sent["seen_message_id"] as? Int == 21 && sent["content"] as? String == "Blue" && sent["recipient"] as? String == "stoat")
        #expect(hub.drafts[.agent("stoat")].text == "free text" && hub.drafts[.answer(agent: "stoat", message: 21)].isBlank)

        // A question that is off the list: the quote kept in the draft, and never another message's.
        for (kept, text) in [(77, "Old question?"), (5, "")] {
            hub.drafts[.answer(agent: "stoat", message: 77)] = Draft("Late", replyTo: .init(id: kept, sender: "stoat", text: "Old question?"))
            let late = try hub.send(.answer(agent: "stoat", message: 77))
            #expect(late.quote == Message.Quote(id: 77, sender: "stoat", text: text))
        }
        await hub.outbox.finishSending()
        #expect(fake.requests("/owner/send").suffix(2).allSatisfy { $0.json["reply_to"] as? Int == 77 })

        fake.on("/waiting/11/close") { _ in .json(["detail": "entry changed, reload it"], status: 409) }
        await #expect(throws: HubError.refused(status: 409, "entry changed, reload it")) { try await hub.close(hub.questions[0]) }
        #expect(fake.requests("/waiting/11/close")[0].json["version"] as? Int == 2)
    }

    @Test func tailscaleIsOnlyNamedWhenItFits() async throws {
        let net = try HubAddress("https://box.meadow.ts.net")
        let away = Fake()
        away.on("/api/state") { _ in throw URLError(.cannotFindHost) }
        let one = hub(away, at: net), other = hub(away)
        await one.refresh(); await other.refresh()
        #expect(one.mayNeedTailscale && !other.mayNeedTailscale)
        away.on("/api/state") { _ in HubReply(status: 502) }
        await one.refresh()
        #expect(!one.mayNeedTailscale)
    }

    @Test func aHubThatIsLeftGoesAway() async throws {
        let fake = Fake()
        fake.on("/api/state") { _ in state() }
        fake.on("/api/peek") { _ in try await Task.sleep(for: .milliseconds(50)); return .json(["text": "x"]) }
        weak var gone: Hub?
        var screen: LiveScreen?, chat: Chat?, thread: TaskThread?
        do {
            let hub = hub(fake, .fast)
            gone = hub
            hub.start()
            screen = hub.screen(of: "stoat"); chat = hub.chat(with: "stoat"); thread = hub.thread(of: 1)
            screen?.open()
            await eventually("live") { hub.connection == .live }
            await hub.pause()
        }
        await eventually("freed") { gone == nil }
        // A view may still hold these for a moment.
        screen?.open(); await chat?.open(); await thread?.open(); await thread?.loadEarlier()
        #expect(chat?.outgoing.isEmpty == true)
    }
}

/// The hub is asked every two seconds. Each view that reads a changed value is
/// made anew, so only what changed may be set.
@MainActor @Suite struct QuietLooks {
    private let fake = Fake()

    private func wakes(_ page: () -> Void, _ work: () async -> Void) async -> Bool {
        final class Flag: @unchecked Sendable { var isSet = false }
        let flag = Flag()
        withObservationTracking { page() } onChange: { flag.isSet = true }
        await work()
        return flag.isSet
    }

    @Test func aLookWithoutAChangeWakesNoView() async {
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        let hub = hub(fake)
        await hub.refresh()
        let chat = hub.chat(with: "stoat"), first = hub.checked!
        #expect(hub.snapshot?.date == first)
        func page() { _ = (hub.snapshot, hub.chats, hub.questions, hub.agent("stoat"), hub.team(3), hub.newestTask, hub.connection, chat.messages, chat.outgoing, hub.taskList.results, hub.taskList.tasks) }
        // A hub that answers with everything again, and one that says "the same".
        for reply in [state(etag: "\"2\"", messages: [message(1)]), HubReply(status: 304)] {
            fake.on("/api/state") { _ in reply }
            let before = hub.checked!
            #expect(await !wakes(page) { await hub.refresh() })
            #expect(hub.checked! > before)
        }
    }

    @Test func aPageAboutOneAgentWakesOnlyForIt() async {
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        let hub = hub(fake)
        await hub.refresh()
        func page() { _ = (hub.agent("stoat"), hub.team(3), hub.questions, hub.newestTask) }
        func look(_ reply: HubReply) async -> Bool {
            fake.on("/api/state") { _ in reply }
            return await wakes(page) { await hub.refresh() }
        }
        #expect(await !look(state(version: "v2", messages: [message(1), message(2, "otter")])))
        #expect(hub.snapshot?.messages.count == 2 && hub.chats.first?.latest?.id == 1)
        #expect(await look(state(version: "v3", tasks: [["id": 9, "title": "T", "status": "open", "created_at": 1.0, "updated_at": 1.0]])))
        #expect(hub.newestTask == 9)
        #expect(await look(state(version: "v4", agents: [agent("stoat", alive: false)])))
        #expect(hub.agent("stoat")?.isRunning == false && hub.agent("otter") == nil && hub.team(3)?.name == "Meadow" && hub.team(nil) == nil)
    }

    /// The read marks are lost, and the hub has nothing new: nothing is unread then.
    @Test func lostReadMarksWithTheSameState() async throws {
        let folder = Folder()
        fake.on("/api/state") { _ in state(messages: [message(1), message(2)]) }
        fake.on("/api/chats") { _ in .json(["chats": [["agent": "stoat", "last": message(2), "count": 2] as [String: Any]]]) }
        let first = hub(fake, folder: folder.url)
        await first.refresh()
        #expect(first.chats.map(\.unread) == [0])
        await first.pause()
        let marks = try #require(FileManager.default.enumerator(at: folder.url, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL }.first { $0.lastPathComponent == "read.json" })
        try FileManager.default.removeItem(at: marks)
        let again = hub(fake, .fast, folder: folder.url)
        again.start() // asks for the chats, too
        await eventually("live") { again.connection == .live }
        #expect(again.chats.map(\.unread) == [0])
        await again.pause()
    }

    /// The time of the last look is kept, also when nothing changed since.
    @Test func theKeptCopyKnowsTheLastLook() async {
        let folder = Folder()
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        let first = hub(fake, folder: folder.url)
        await first.refresh()
        fake.on("/api/state") { _ in HubReply(status: 304) }
        await first.refresh()
        await first.pause()
        let again = hub(fake, folder: folder.url)
        #expect(abs(again.checked!.timeIntervalSince(first.checked!)) < 0.01)
        #expect(again.agent("stoat") != nil && again.team(3) != nil)
    }
}

@Test func screenAlertsFollowDeltas() throws {
    var memory = StateMemory()
    let first = HubReply.json([
        "boot": "one", "stamps": ["recipients": "1", "activity": "1", "stuck": "1"],
        "recipients": [["user_id": "Blue", "pane_alive": true], ["user_id": "Gold", "pane_alive": true]],
        "activity": ["Blue": ["status": "needs_attention", "detail": "Choose a font"],
                     "Gold": ["status": "needs_attention"]],
        "stuck": [["user_id": "Gold", "why": "cannot type", "minutes": 12, "waiting": 2, "running": false]]
    ])
    _ = try memory.apply(first, at: .now)
    let saved = try JSONDecoder().decode(Snapshot.self, from: JSONEncoder().encode(memory.snapshot))
    #expect(saved.screenAlerts.map(\.id) == ["Blue", "Gold"])
    #expect(saved.screenAlerts.first?.detail == "Choose a font")
    #expect(saved.screenAlerts.last?.running == false)
    _ = try memory.apply(.json(["boot": "one", "stamps": ["activity": "2", "stuck": "1"],
                                "activity": [:] as [String: String]]), at: .now)
    #expect(memory.snapshot?.screenAlerts.map(\.id) == ["Gold"])
    _ = try memory.apply(.json(["boot": "one", "stamps": ["stuck": "2"], "stuck": [] as [String]]), at: .now)
    #expect(memory.snapshot?.screenAlerts.isEmpty == true)
}
