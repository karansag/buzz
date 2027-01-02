import Foundation
import Testing
@testable import BuzzKit

private func answer(_ status: String, _ extra: [String: Any] = [:]) -> HubReply { .json(["status": status].merging(extra) { a, _ in a }) }

@Suite struct Outcomes {
    @Test func whatAnAnswerToAMessageProves() {
        for word in ["delivered", "held", "pending", "unknown", "cancelled"] { #expect(Outcome(message: answer(word)) == .sent()) }
        #expect(Outcome(message: answer("failed", ["delivery_error": "blank screen"])) == .unclear("blank screen"))
        #expect(Outcome(message: .json(["detail": ["error": "recipient offline"]], status: 409)) == .refused("recipient offline"))
        #expect(Outcome(message: .json(["detail": ["error": "lost", "status": "unknown"]], status: 502)) == .sent())
        for reply in [HubReply(status: 200, body: Data("{\"stat".utf8)), answer("dreaming"), HubReply(status: 502), HubReply(status: 404, body: Data("<html>".utf8)), .json(["detail": "slow down"], status: 429), .json(["detail": "x"], status: 500)] {
            guard case .unclear = Outcome(message: reply) else { Issue.record("\(reply)"); continue }
        }
    }

    @Test func whatAnAnswerToACommentProves() {
        let comment: [String: Any] = ["id": 1, "author": "owner"]
        #expect(Outcome(comment: .json(["ok": true, "comment": comment, "deliveries": [["recipient": "stoat", "status": "held"]]], status: 201)) == .sent())
        #expect(Outcome(comment: .json(["ok": true, "comment": comment, "deliveries": [["recipient": "stoat", "status": "failed"], ["recipient": "otter", "status": "delivered"]]], status: 201))
                == .sent(note: "Posted, but not delivered to stoat."))
        #expect(Outcome(comment: .json(["detail": ["error": "unknown task"]], status: 404)) == .refused("unknown task"))
        guard case .unclear = Outcome(comment: HubReply(status: 201)) else { Issue.record("a broken 201 is not clear"); return }
    }
}

@MainActor @Suite struct Sending {
    let folder = temporaryFolder()
    let fake = Fake()

    private func write(_ hub: Hub, _ text: String, to destination: Destination = .agent("stoat")) throws -> OutgoingItem {
        hub.drafts[destination].text = text
        return try hub.send(destination)
    }
    private func sent() -> [String] { fake.requests("/owner/send").compactMap { $0.json["content"] as? String } }
    private func ids() -> [String] { fake.requests("/owner/send").compactMap { $0.json["client_id"] as? String } }
    private func state(_ hub: Hub, _ item: OutgoingItem) -> OutgoingItem.State? { hub.outbox.items.first { $0.id == item.id }?.state }

    @Test func aLostAnswerRepeatsTheSameMessage() async throws {
        let hub = hub(fake, .fast)
        let item = try write(hub, " Hello \n")
        await eventually("three attempts") { sent().count >= 3 }
        fake.on("/owner/send") { _ in answer("held") }
        await eventually("sent") { state(hub, item) == .sent }
        #expect(Set(sent()) == ["Hello"] && Set(ids()) == [item.id])
        #expect(hub.chat(with: "stoat").outgoing.map(\.id) == [item.id]) // until the hub's copy shows
        hub.take(Snapshot(messages: [Message(id: 1, from: "owner", to: "stoat", "Hello", clientID: item.id)]))
        #expect(hub.outbox.items.isEmpty && hub.chat(with: "stoat").messages.count == 1)
    }

    @Test func oneAtATimeAndInOrder() async throws {
        let hub = hub(fake, .fast)
        fake.on("/owner/send") { request in
            try await Task.sleep(for: .milliseconds(20))
            if request.json["content"] as? String == "two" { return .json(["detail": ["error": "too long"]], status: 422) }
            return answer("delivered")
        }
        let all = try ["one", "two", "three"].map { try write(hub, $0) }
        _ = try write(hub, "to otter", to: .agent("otter"))
        await eventually("refused") { state(hub, all[1]) == .refused("too long") }
        await hub.outbox.finishSending()
        #expect(sent().filter { $0 != "to otter" } == ["one", "two"] && sent().contains("to otter"))
        #expect(state(hub, all[2]) == .waiting)
        hub.outbox.wake() // a new connection does not repeat what was refused
        #expect(state(hub, all[1]) == .refused("too long"))
        #expect(await hub.takeBack(all[1], intoDraft: true) == .yes)
        await eventually("three") { sent().last == "three" }
        #expect(hub.drafts[.agent("stoat")].text == "two")
    }

    @Test func anAnswerAndAChatTextKeepTheirOrder() async throws {
        let hub = hub(fake, .fast)
        fake.on("/owner/send") { _ in try await Task.sleep(for: .milliseconds(10)); return answer("delivered") }
        _ = try write(hub, "a", to: .answer(agent: "stoat", message: 5))
        _ = try write(hub, "b")
        await hub.outbox.finishSending()
        #expect(sent() == ["a", "b"])
    }

    @Test func aRestartKeepsTheTextAndItsId() async throws {
        defer { try? FileManager.default.removeItem(at: folder) }
        let first = hub(fake, folder: folder)
        let item = try write(first, "Hello"), next = try write(first, "Second")
        await first.outbox.finishSending()
        let again = hub(fake, folder: folder)
        #expect(again.outbox.items.map(\.text) == ["Hello", "Second"] && again.drafts[.agent("stoat")].isBlank)
        guard case .retrying = state(again, item) else { Issue.record("it should go out by itself"); return }
        #expect(sent().count == 1) // not before the hub answers
        fake.on("/api/state") { _ in BuzzKitTests.state() }
        fake.on("/owner/send") { _ in answer("delivered") }
        await again.refresh()
        await again.outbox.finishSending()
        #expect(sent() == ["Hello", "Hello", "Second"] && ids() == [item.id, item.id, next.id])
        #expect(hub(fake, folder: folder).outbox.items.isEmpty)
    }

    @Test func anOldTextWaitsForTheOwner() async throws {
        defer { try? FileManager.default.removeItem(at: folder) }
        let old = Storage(folder: folder).within("outbox")
        let long = OutgoingItem(to: .agent("stoat"), "Old", date: .now - 7200, state: .sending), never = OutgoingItem(to: .agent("otter"), "Never sent", date: .now - 7200)
        for item in [long, never] { try old.write(item, item.id + ".json") }
        fake.on("/api/state") { _ in BuzzKitTests.state() }
        fake.on("/owner/send") { _ in answer("delivered") }
        let hub = hub(fake, .fast, folder: folder)
        await hub.refresh()
        await hub.outbox.finishSending()
        #expect(sent().isEmpty && hub.outbox.items.allSatisfy(\.needsOwner))
        hub.outbox.sendAgain(long.id)
        await hub.outbox.finishSending()
        #expect(sent() == ["Old"] && ids() == [long.id])
    }

    @Test func whatIsTakenBackIsNeverSentAgain() async throws {
        defer { try? FileManager.default.removeItem(at: folder) }
        let first = hub(fake, folder: folder)
        let item = try write(first, "Oh no")
        await first.outbox.finishSending()
        #expect(await first.takeBack(item, intoDraft: true) == .notKnown) // no answer to the cancel
        #expect(first.drafts[.agent("stoat")].isBlank)
        guard case .unclear = state(first, item) else { Issue.record("it stays, for the owner"); return }
        // Also when the app ended in the middle of it.
        var middle = item
        middle.state = .takingBack
        middle.attempts = 1
        try Storage(folder: folder).within("outbox").write(middle, item.id + ".json")
        fake.on("/api/state") { _ in BuzzKitTests.state() }
        let again = hub(fake, .fast, folder: folder)
        await again.refresh()
        await again.outbox.finishSending()
        #expect(sent().count == 1)
        fake.on("/owner/cancel") { _ in answer("cancelled") }
        #expect(await again.takeBack(item, intoDraft: true) == .yes)
        #expect(fake.requests("/owner/cancel").last?.json["client_id"] as? String == item.id)
        #expect(again.drafts[.agent("stoat")].text == "Oh no" && again.outbox.items.isEmpty)
        #expect(hub(fake, folder: folder).outbox.items.isEmpty)
    }

    @Test func aPausedHubSendsNothingMore() async throws {
        defer { try? FileManager.default.removeItem(at: folder) }
        func posts() -> Int { fake.requests("/tasks/7/comments").count { $0.method == "POST" } }
        fake.on("/api/state") { _ in BuzzKitTests.state() }
        let old = hub(fake, .fast, folder: folder)
        old.start()
        await eventually("live") { old.connection == .live }
        let item = try write(old, "Oh no", to: .task(7))
        await eventually("tried twice") { posts() >= 2 }
        await old.pause()
        let count = posts()
        // The owner looks at another hub, comes back, and takes the comment back there.
        let new = hub(fake, .still, folder: folder)
        #expect(await new.takeBack(item, intoDraft: false) == .notKnown && new.outbox.items.isEmpty)
        try await Task.sleep(for: .milliseconds(150))
        #expect(posts() == count)
        await old.refresh() // nor does an answer wake it
        await old.outbox.finishSending()
        #expect(posts() == count)
        // The same hub in front again goes on.
        old.start()
        await eventually("goes on") { posts() > count }
        await old.pause()
    }

    @Test func tooLateToTakeBack() async throws {
        let hub = hub(fake)
        let item = try write(hub, "Gone out")
        await hub.outbox.finishSending()
        fake.on("/owner/cancel") { _ in .json(["ok": false, "status": "delivered"]) }
        #expect(await hub.takeBack(item, intoDraft: true) == .tooLate)
        #expect(hub.outbox.items.isEmpty && hub.drafts[.agent("stoat")].isBlank)
    }

    @Test func aTextThatCannotBeSavedIsNotSent() async throws {
        let file = temporaryFolder() // a file where the folder should be
        try Data().write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let hub = hub(fake, folder: file)
        hub.drafts[.agent("stoat")].text = "Keep me"
        #expect(hub.drafts.problem != nil)
        #expect(throws: Hub.SendProblem.self) { try hub.send(.agent("stoat")) }
        #expect(hub.drafts[.agent("stoat")].text == "Keep me" && sent().isEmpty && hub.outbox.items.isEmpty)
    }

    /// Else its file would say "never sent" after it was.
    @Test func anAttemptThatCannotBeNotedIsNotMade() async throws {
        let place = folder.appending(path: "outbox").path, manager = FileManager.default
        defer { try? manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: place); try? manager.removeItem(at: folder) }
        fake.on("/owner/send") { _ in try await Task.sleep(for: .milliseconds(50)); return answer("delivered") }
        let hub = hub(fake, folder: folder)
        _ = try write(hub, "one")
        let second = try write(hub, "two")
        try manager.setAttributes([.posixPermissions: 0o500], ofItemAtPath: place) // as a full disk
        await hub.outbox.finishSending()
        guard case .refused = state(hub, second) else { Issue.record("not noted, so not sent"); return }
        #expect(sent() == ["one"])
        try manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: place)
        hub.outbox.sendAgain(second.id)
        await hub.outbox.finishSending()
        #expect(sent() == ["one", "two"])
    }

    @Test func nothingToSendAndNobodyToReadIt() {
        let hub = hub(fake)
        hub.drafts[.agent("stoat")].text = " \n"
        #expect(throws: Hub.SendProblem.empty) { try hub.send(.agent("stoat")) }
        hub.drafts[.agent("svc:nightly")].text = "Thanks"
        #expect(throws: Hub.SendProblem.cannotRead) { try hub.send(.agent("svc:nightly")) }
    }

    @Test func draftsStayApart() throws {
        defer { try? FileManager.default.removeItem(at: folder) }
        let one = Drafts(Storage(folder: folder))
        let all: [Destination: String] = [.agent("stoat"): "a", .agent("st/oat 日"): "b", .answer(agent: "stoat", message: 3): "c", .answer(agent: "stoat", message: 4): "d", .task(3): "e"]
        for (destination, text) in all { one[destination].text = text }
        one[.task(3)].readers = .team
        one[.agent("stoat")].text = ""
        let again = Drafts(Storage(folder: folder))
        for (destination, text) in all { #expect(again[destination].text == (destination == .agent("stoat") ? "" : text)) }
        one[.task(9)].readers = .queen // no text yet
        #expect(Set(one.unsent) == Set(all.keys).subtracting([.agent("stoat")]) && Set(again.unsent) == Set(one.unsent))
        one[.task(9)] = Draft()
        #expect(again[.task(3)].readers == .team && again[.task(4)] == Draft())
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 4)
    }

    @Test func aTextPutBackDoesNotReplaceANewOne() {
        let drafts = Drafts(Storage(folder: nil)), quote = Message.Quote(id: 1, sender: "stoat", text: "q")
        let item = OutgoingItem(to: .agent("stoat"), "old", quote: quote)
        drafts[.agent("stoat")] = Draft("new", replyTo: quote)
        #expect(drafts.putBack(item) == 5 && drafts[.agent("stoat")] == Draft("new\n\nold", replyTo: quote))
        // For someone else: nothing changes.
        drafts[.agent("stoat")] = Draft("new")
        #expect(drafts.putBack(item) == nil && drafts[.agent("stoat")] == Draft("new"))
        drafts[.agent("stoat")] = Draft()
        #expect(drafts.putBack(item) == 0 && drafts[.agent("stoat")] == Draft("old", replyTo: quote))
    }
}
