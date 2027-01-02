import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct MessageActionTests {
    private let fake = Fake()

    @Test func independentHistoryAndLiveUpdates() async throws {
        let hub = hub(fake)
        let peers = hub.peerChat(with: "stoat"), mine = hub.chat(with: "stoat")
        let direct = Message(id: 8, from: "stoat", "Private")
        let peer = Message(id: 9, from: "otter", to: "stoat", "Hello")
        hub.take(Snapshot(messages: [direct, peer]))
        fake.on("/api/agents/stoat/messages?scope=peers&limit=60&before=9") { _ in
            .json(["messages": [message(4, "stoat", "ferret"), message(3), message(2, "otter", "ferret")], "has_more": true])
        }
        fake.on("/api/agents/stoat/messages?scope=peers&limit=60&before=4") { _ in
            .json(["messages": [message(1, "ferret", "stoat")], "has_more": false])
        }
        await peers.open()
        await peers.loadOlder()
        #expect(peers.messages.map(\.id) == [1, 4, 9])
        #expect(!peers.hasOlder && mine.hasOlder)
        let later = Message(id: 10, from: "stoat", to: "otter", "Morning")
        hub.take(Snapshot(messages: [direct, peer, later, Message(id: 11, from: "owner", to: "stoat", "Reply")]))
        #expect(peers.messages.map(\.id) == [1, 4, 9, 10])
        #expect(mine.messages.map(\.id) == [8, 11])
        peers.close()
        let preview = Hub.preview(Snapshot(), outgoing: [OutgoingItem(to: .agent("stoat"), "Only mine")])
        #expect(!preview.canMessage("stoat"))
        #expect(preview.peerChat(with: "stoat").outgoing.isEmpty)
        #expect(preview.chat(with: "stoat").outgoing.count == 1)
    }

    @Test func readOnlyEvenWhenANameIsReused() {
        var snapshot = Snapshot(agents: [Agent(id: "stoat", isRunning: false), Agent(id: "svc:garden")])
        snapshot.retired = [RetiredAgent(id: "archive-1", name: "stoat", retired: .now)]
        let hub = Hub.preview(snapshot)
        #expect(hub.chatTitle("archive-1") == "stoat (retired)")
        #expect(!hub.canMessage("archive-1"))
        #expect(!hub.canMessage("svc:garden"))
        #expect(!hub.canMessage("gone"))
        #expect(hub.canMessage("stoat"))
    }

    @Test func waitingInTheTranscript() async throws {
        fake.on("/api/state") { _ in
            var item = message(5, "owner", "stoat", status: "unknown")
            item["history_wait"] = 1
            return state(messages: [item])
        }
        fake.on("/api/messages/5/seen") { _ in .json(["ok": true]) }
        let hub = hub(fake)
        hub.start()
        await eventually { hub.connection == .live }
        let action = hub.messageActions(for: "stoat")
        var item = try #require(hub.chat(with: "stoat").messages.first)
        #expect(action.canMarkSeen(item))
        item.status = .held
        #expect(!action.canMarkSeen(item))
        item.status = .delivered
        item.facts.isInHistory = true
        #expect(!action.canMarkSeen(item))
        item.facts.isInHistory = false
        try await action.markSeen(item)
        #expect(!action.canMarkSeen(item))
        #expect(fake.requests("/api/messages/5/seen").map(\.method) == ["POST"])
        await hub.pause()
    }

    @Test func replyBeforeDeliveryDoesNotCount() {
        var agent = Agent(id: "stoat", activity: .init(.working))
        agent.activity.hasQueued = true
        var sent = Message(id: 1, from: "owner", to: agent.id, "Hello")
        sent.facts.typed = Date(timeIntervalSince1970: 30)
        let before = Message(id: 2, from: agent.id, "Earlier", date: Date(timeIntervalSince1970: 20))
        let after = Message(id: 3, from: agent.id, "Later", date: Date(timeIntervalSince1970: 30))
        let hub = Hub.preview(Snapshot(agents: [agent], messages: [sent, before]))
        let controls = hub.messageActions(for: agent.id)
        #expect(controls.queuedID == 1)
        hub.take(Snapshot(agents: [agent], messages: [sent, before, after]))
        #expect(controls.queuedID == nil)
    }

    private func working() async -> Hub {
        fake.on("/api/state") { _ in
            .json(["boot": "one", "stamps": ["recipients": "1", "activity": "1", "messages": "1"],
                   "recipients": [agent("stoat")], "activity": ["stoat": ["status": "working", "queued": true]],
                   "messages": [message(6, "owner", "stoat")]])
        }
        let hub = hub(fake)
        hub.start()
        await eventually { hub.connection == .live }
        return hub
    }

    @Test func onePressAcrossWindows() async throws {
        let path = "/agents/stoat/terminal"
        fake.on(path) { _ in .json(["ok": true]) }
        let hub = await working()
        let item = try #require(hub.chat(with: "stoat").messages.first)
        let presses = (0..<8).map { _ in
            Task { try await hub.messageActions(for: "stoat").sendNow(item) }
        }
        var accepted = 0
        for press in presses {
            if case .success(.pressed) = await press.result { accepted += 1 }
        }
        #expect(accepted == 1)
        let calls = fake.requests(path)
        #expect(calls.map(\.method) == ["POST"])
        #expect(calls.first?.json as? [String: Bool] == ["send_queued": true])
        #expect(hub.messageActions(for: "stoat").queuedID == nil)
        await hub.pause()
    }

    @Test func lostReplyDoesNotRepeatAndEmptyIsNotSuccess() async throws {
        let path = "/agents/stoat/terminal"
        fake.on(path) { _ in throw HubError.noAnswer }
        let hub = await working()
        let item = try #require(hub.chat(with: "stoat").messages.first)
        let controls = hub.messageActions(for: "stoat")
        await #expect(throws: HubError.noAnswer) { try await controls.sendNow(item) }
        await hub.refresh()
        #expect(fake.requests(path).count == 1 && hub.outbox.items.isEmpty)
        fake.on(path) { _ in .json(["ok": true, "queued": false]) }
        #expect(try await controls.sendNow(item) == .empty)
        await hub.pause()
        await #expect(throws: HubError.offline) { try await controls.sendNow(item) }
        #expect(fake.requests(path).count == 2)
    }
}
