import Foundation
import Testing
@testable import BuzzKit

private let url = ProcessInfo.processInfo.environment["BUZZKIT_TEST_HUB"]

/// With the real server and invented data: Tests/hub.py, started by test.sh.
@MainActor @Suite(.serialized, .enabled(if: url != nil, "run test.sh")) struct PrivateHub {
    let address: HubAddress
    let folder = Folder()

    init() throws { address = try HubAddress(url!) }

    struct Seen: Decodable {
        struct Typed: Decodable { var agent: String, text: String }
        var typed: [Typed], requests: [String: Int]
    }

    private func change(_ json: String) async throws {
        let reply = try await NetworkTransport().send(HubRequest(method: "POST", path: "/_test", headers: ["Content-Type": "application/json"], body: Data(json.utf8)), to: address)
        #expect(reply.status == 200)
    }
    private func seen() async throws -> Seen {
        try await JSONDecoder().decode(Seen.self, from: NetworkTransport().send(HubRequest(path: "/_test"), to: address).body)
    }
    private func live(_ timing: Timing = .fast) async -> Hub {
        let hub = hub(NetworkTransport(), timing, folder: folder.url, at: address)
        hub.start()
        await eventually("live") { hub.connection == .live }
        return hub
    }

    #if canImport(FoundationNetworking)
    /// Sweep across the end of a local GET. Either the reply or cancellation
    /// may win, but both must return and leave the session usable.
    @Test func cancelWhileReceiving() async throws {
        let network = NetworkTransport(), request = HubRequest(path: "/_test")
        for i in 0..<128 {
            let read = Task { try await network.send(request, to: address) }
            try await Task.sleep(for: .microseconds(200 + (i % 24) * 125))
            read.cancel()
            do {
                let reply = try await read.value
                #expect(reply.status == 200)
            } catch is CancellationError {}
            catch let error as URLError where error.code == .cancelled {}
        }
        #expect(try await network.send(request, to: address).status == 200)
    }
    #endif

    @Test func stateChatAndScreen() async throws {
        try await Hub.check(address)
        let hub = await live()
        #expect(Set(hub.snapshot!.agents.map(\.id)) == ["stoat", "ferret", "otter", "tapir"])
        #expect(hub.agent("stoat")?.status == .idle && hub.agent("stoat")?.activity.contextPercent == 41 && hub.team(hub.agent("stoat")?.teamID)?.queen == "ferret")
        #expect(hub.snapshot?.taskCounts[.done] == 2)

        try await change(#"{"say": ["stoat", "A fresh one"]}"#)
        await eventually("unread") { hub.chats.first?.name == "stoat" && hub.chats.first?.unread == 1 }
        let chat = hub.chat(with: "stoat")
        await chat.open()
        while chat.hasOlder, chat.problem == nil { await chat.loadOlder() }
        #expect(chat.messages.count >= 151 && chat.messages.first?.text == "Message 0" && Set(chat.messages.map(\.id)).count == chat.messages.count)

        let screen = hub.screen(of: "stoat")
        screen.open()
        await eventually("screen") { screen.text?.plain == "ok stoat" }
        #expect(screen.text?.lines[0][0].style.foreground == .named(2))
        await hub.pause()
    }

    @Test func dictation() async throws {
        let hub = await live(), microphone = SavedSound(), place = Destination.agent("otter")
        hub.dictation.recorder = microphone
        await hub.dictation.look()
        #expect(hub.dictation.isOffered && hub.dictation.offer?.stt == true && hub.dictation.offer?.defaultVoice == "eve" && hub.dictation.offer?.voices.count == 5)
        try await change(#"{"deaf": 1}"#)
        hub.drafts[place].text = "First:"
        await hub.dictation.start(for: place)
        hub.dictation.stop()
        await eventually("the words") { hub.dictation.recordings.isEmpty }
        // The first try failed; the sound came in whole, under the name that ffmpeg goes by.
        #expect(hub.drafts[place] == Draft("First: heard speech.aac, \(SavedSound.sound.count) bytes"))
        let seen = try await seen()
        #expect(seen.requests["/voice/transcribe"] == 2 && !seen.typed.contains { $0.text.contains("heard") })
        await hub.pause()
    }

    @Test func aQuietHubSaysOnlyThatNothingChanged() async throws {
        let client = HubClient(address, transport: Counting())
        _ = try await client.state()
        let first = Counting.last.value
        _ = try await client.state()
        #expect(first == 200 && Counting.last.value == 304)
    }

    @Test func aLostAnswerIsTypedOnce() async throws {
        let hub = await live()
        try await change(#"{"lose": 2}"#)
        hub.drafts[.agent("otter")].text = "Once only"
        let item = try hub.send(.agent("otter"))
        await eventually("shown") { hub.chat(with: "otter").messages.contains { $0.clientID == item.id } && hub.outbox.items.isEmpty }
        let seen = try await seen()
        #expect(seen.typed.filter { $0.text.contains("Once only") }.count == 1 && seen.requests["/owner/send"]! >= 3)
        await hub.pause()
    }

    @Test func anAgentThatIsGone() async throws {
        let hub = await live(), chat = hub.chat(with: "tapir")
        try await change(#"{"gone": "tapir"}"#)
        hub.drafts[.agent("tapir")].text = "Are you there?"
        try hub.send(.agent("tapir"))
        // The hub keeps it for later, and says why.
        await eventually("held") { chat.messages.last?.status == .held && chat.outgoing.isEmpty }
        #expect(chat.messages.last?.statusReason?.isEmpty == false && hub.agent("tapir")?.status == .stopped)
        try await hub.cancel(chat.messages.last!)
        #expect(chat.messages.last?.status == .cancelled)
        await #expect(throws: HubError.self) { try await hub.cancel(Message(id: 1, from: "owner", "")) } // the agent has it
        try await change(#"{"back": "tapir"}"#)

        hub.drafts[.agent("nobody")].text = "Hello?"
        let item = try hub.send(.agent("nobody"))
        await eventually("refused") { hub.outbox.items.first?.state == .refused("recipient not registered") }
        #expect(await hub.takeBack(item, intoDraft: true) == .yes)
        #expect(hub.drafts[.agent("nobody")].text == "Hello?" && hub.outbox.items.isEmpty)
        await hub.pause()
        #expect(try await seen().typed.allSatisfy { $0.agent != "tapir" })
    }

    @Test func anAnswerSettlesTheQuestion() async throws {
        let hub = await live()
        try await change(#"{"say": ["ferret", "I looked at both colours.", "Red or blue?"]}"#)
        await eventually("asked") { hub.questions.contains { $0.agent == "ferret" } }
        let question = hub.questions.first { $0.agent == "ferret" }!
        #expect(question.text == "Red or blue?" && question.message.text.contains("both colours") && question.canClose)
        let destination = Destination.answer(agent: "ferret", message: question.message.id)
        hub.drafts[destination].text = "Blue"
        try hub.send(destination)
        await eventually("settled") { !hub.questions.contains { $0.id == question.id } }
        // The hub reads its messages before its questions: the chat can be one look behind.
        await eventually("shown as a reply") { hub.chat(with: "ferret").messages.last?.replyTo?.id == question.message.id }

        try await change(#"{"say": ["ferret", "Another.", "Big or small?"]}"#)
        await eventually("asked again") { hub.questions.contains { $0.text == "Big or small?" } }
        try await hub.close(hub.questions.first { $0.text == "Big or small?" }!)
        #expect(!hub.questions.contains { $0.text == "Big or small?" })
        await hub.pause()
    }

    @Test func aThread() async throws {
        let hub = await live(), thread = hub.thread(of: 5)
        await thread.open()
        #expect(thread.comments.count == 30 && thread.readers[.assignee] == ["stoat"] && thread.readers[.queen] == ["ferret"])
        while thread.earlier > 0, thread.problem == nil { await thread.loadEarlier() }
        #expect(thread.comments.first?.text == "Comment 0" && thread.comments.count == 75)
        try await change(#"{"comment": [5, "stoat", "Done with the first half"]}"#)
        await eventually("new comment") { thread.comments.last?.text == "Done with the first half" }
        try await change(#"{"lose": 1}"#)
        hub.drafts[.task(5)] = Draft("Go on", replyTo: thread.comments.last?.asQuote)
        try hub.send(.task(5))
        await eventually("posted") { thread.comments.last?.text == "Go on" && thread.outgoing.isEmpty }
        #expect(thread.comments.filter { $0.text == "Go on" }.count == 1 && thread.comments.last?.readers == ["stoat"])
        #expect(try await seen().typed.filter { $0.text.contains("Go on") }.count == 1)

        let done = try await hub.allTasks().first { $0.id == 1 }!
        #expect(done.needsText && done.details == nil)
        #expect(try await hub.task(1).note == "It works.")
        await #expect(throws: HubError.refused(status: 404, "unknown task")) { try await hub.task(99) }
        await hub.pause()
    }

    @Test func tasks() async throws {
        let hub = await live(), actions = hub.taskActions, list = hub.taskList
        await list.open()
        list.filter.text = "works"
        await eventually("the texts of finished tasks") { Set(list.results.hits.map(\.id)) == [1, 2] }
        list.filter.text = ""

        try await change(#"{"lose": 1}"#)
        var task = try await actions.create(NewTask(title: "Water the beans", details: "All rows", target: .agent("otter")), from: .anywhere)
        #expect(task.assignee == "otter" && task.status == .open && list.tasks.first?.id == task.id)
        task = try await actions.start(task)
        task = try await actions.edit(task, title: "Water the tall beans", details: "")
        #expect(task.title == "Water the tall beans" && task.details == nil)
        task = try await actions.assign(task, to: .team(task.teamID!))
        #expect(task.assignee == nil && task.target == .team(task.teamID!))
        task = try await actions.assign(task, to: .agent("otter"))
        #expect(actions.pingState(of: task, in: hub.snapshot) == .ready("otter"))
        #expect(try await actions.ping(task) == nil)
        guard case .asked = actions.pingState(of: task, in: hub.snapshot) else { Issue.record("just asked"); return }
        #expect(try await actions.ping(task) == "Somebody has asked a short time ago.")
        await #expect(throws: TaskActions.Problem.needsNote) { try await actions.complete(task) }
        task = try await actions.complete(task, note: "Feel the soil.")
        task = try await actions.reopen(task)
        task = try await actions.complete(task)
        #expect(task.status == .done && task.note == "Feel the soil.")
        try await actions.trash(task)
        await eventually("gone") { !list.tasks.contains { $0.id == task.id } && hub.snapshot?.tasks.contains { $0.id == task.id } == false }
        await #expect(throws: TaskActions.Problem.gone) { try await actions.reopen(task) }
        #expect(try await seen().typed.filter { $0.text.contains("You are assigned") && $0.text.contains("Water the beans") }.count == 1)
        await hub.pause()
    }
}

/// The network, noting the last status.
private struct Counting: HubTransport {
    final class Box: @unchecked Sendable { var value = 0 }
    static let last = Box()

    func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply {
        let reply = try await NetworkTransport().send(request, to: address)
        Self.last.value = reply.status
        return reply
    }
}
