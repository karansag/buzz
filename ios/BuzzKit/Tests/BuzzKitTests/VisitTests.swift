import Foundation
import Testing
@testable import BuzzKit

@Suite struct AVisit {
    let now = Date(timeIntervalSince1970: 1_000_000)

    @Test func theFirstVisitGoesBackADay() {
        #expect(Visits.Visit.at(now, after: nil) == .init(since: now - 86400, seen: now))
    }

    @Test func aLookSoonAfterIsTheSameVisit() {
        let last = Visits.Visit(since: now - 5000, seen: now - 60)
        #expect(Visits.Visit.at(now, after: last) == .init(since: now - 5000, seen: now))
    }

    @Test func aLookAfterTenMinutesAwayIsANewVisit() {
        let last = Visits.Visit(since: now - 5000, seen: now - 601)
        #expect(Visits.Visit.at(now, after: last) == .init(since: now - 601, seen: now))
    }
}

@MainActor @Suite struct TheRestOfTheOverview {
    let fake = Fake()
    let folder = Folder()
    let now = Date(timeIntervalSince1970: 1_000_000)

    private func task(_ id: Int, _ status: BuzzTask.Status, hoursAgo: Double) -> BuzzTask {
        BuzzTask(id: id, title: "Task \(id)", status: status, updated: now - hoursAgo * 3600)
    }

    @Test func finishedSinceTheLastVisit() async {
        let hub = hub(fake, folder: folder.url)
        hub.take(Snapshot(tasks: [task(1, .done, hoursAgo: 30), task(2, .done, hoursAgo: 5), task(3, .done, hoursAgo: 1), task(4, .open, hoursAgo: 1)]))
        let visits = hub.visits
        hub.start()
        visits.look(at: now - 3 * 3600) // a visit three hours ago
        visits.look(at: now)             // and now, after more than ten minutes
        let done = visits.finished(at: now)
        #expect(done.tasks.map(\.id) == [3] && done.sinceVisit && done.from == now - 3 * 3600)
        visits.clear(at: now)
        #expect(visits.finished(at: now).tasks.isEmpty)
        await hub.pause()
    }

    @Test func theFirstVisitShowsTheLastDay() async {
        let hub = hub(fake, folder: folder.url)
        hub.take(Snapshot(tasks: [task(1, .done, hoursAgo: 30), task(2, .done, hoursAgo: 5), task(3, .done, hoursAgo: 1)]))
        hub.start()
        hub.visits.look(at: now)
        let done = hub.visits.finished(at: now)
        #expect(done.tasks.map(\.id) == [3, 2] && !done.sinceVisit)
        await hub.pause()
    }

    @Test func aLookFromTheBackIsNoVisit() {
        let hub = hub(fake, folder: folder.url)
        let before = hub.visits.since
        hub.visits.look(at: now + 86400 * 30)
        #expect(hub.visits.since == before)
    }

    @Test func visitsAndAsideAreKeptForTheNextStart() async {
        let first = hub(fake, folder: folder.url)
        first.start()
        first.visits.look(at: now)
        first.visits.look(at: now + 3600)
        first.visits.putAside("e:stoat:5")
        await first.pause()
        let second = hub(fake, folder: folder.url)
        #expect(second.visits.since == now && second.visits.isAside("e:stoat:5"))
    }

    @Test func asideKeepsTheNewest() {
        let hub = hub(fake)
        for n in 0..<(Visits.asideLimit + 5) { hub.visits.putAside("k\(n)") }
        hub.visits.putAside("k3") // again: it moves to the end
        #expect(hub.visits.aside.count == Visits.asideLimit && hub.visits.aside.last == "k3" && !hub.visits.isAside("k5"))
        hub.visits.putBack("k3")
        #expect(!hub.visits.isAside("k3"))
    }

    @Test func anErrorTheOwnerKnowsAbout() {
        let hub = hub(fake)
        let since = Date(timeIntervalSince1970: 500)
        hub.take(Snapshot(agents: [
            Agent(id: "stoat", activity: .init(.idle, error: "rate limited", since: since)),
            Agent(id: "wren", activity: .init(.idle, error: "context full", since: since - 100)),
            Agent(id: "moss", isRunning: false, activity: .init(.idle, error: "gone", since: since)),
        ]))
        #expect(hub.errorCards.map(\.agent) == ["wren", "stoat"])
        let known = hub.errorCards[1]
        hub.visits.putAside(known.id)
        #expect(hub.errorCards.map(\.agent) == ["wren"])
        // The same error again, at another time, is another card.
        hub.take(Snapshot(agents: [Agent(id: "stoat", activity: .init(.idle, error: "rate limited", since: since + 60))]))
        #expect(hub.errorCards.map(\.agent) == ["stoat"])
    }

    @Test func machinesAwayOrOld() {
        let hub = hub(fake)
        var snapshot = Snapshot(agents: [Agent(id: "stoat", machine: "field-box"), Agent(id: "wren", machine: "field-box"), Agent(id: "moss", machine: "hub-box")])
        snapshot.machines = [Machine(name: "field-box", isConnected: false, lastSeen: now - 7200),
                             Machine(name: "hub-box", isLocal: true, isOutdated: true),
                             Machine(name: "shed", isConnected: false, isOutdated: true)]
        hub.take(snapshot)
        #expect(hub.machineLines(at: now).map(\.text) == [
            "Buzz on hub-box is out of date",
            "field-box is away, last here 2h ago · 2 agents",
            "shed is away · 0 agents",
            "Buzz on shed was out of date when last connected",
        ])
        #expect(hub.machineLines(at: now)[0].help?.contains("restart its buzz-node") == true)
    }
}

private func waiting(_ id: Int?, why: String = "asked", closed: Bool = false, resolution: [String: Any]? = nil) -> [String: Any] {
    var entry: [String: Any] = ["user_id": "stoat", "why": why, "closed": closed, "question": "Which way?",
                                "message": message(id ?? 90, "stoat", "owner")]
    if let id { entry["id"] = id; entry["version"] = 4 }
    if let resolution { entry["resolution"] = resolution }
    return entry
}

@MainActor @Suite struct PuttingBack {
    let fake = Fake()

    private func hubWithList() async -> Hub {
        fake.on("/api/state") { _ in
            state(waiting: [waiting(1), waiting(2, closed: true), waiting(3, closed: true, resolution: ["id": 77, "sender": "wren", "ts": 5.0]),
                            waiting(nil, why: "last")])
        }
        let hub = hub(fake)
        await hub.refresh()
        return hub
    }

    @Test func theSections() async {
        let hub = await hubWithList()
        #expect(hub.closedByBrief.map(\.id) == ["q3"] && hub.closedByBrief.first?.settledBy?.sender == "wren")
        #expect(hub.restingChats.map(\.id) == ["q2", "m90"])
    }

    @Test func putBackOnTheHubsList() async throws {
        let hub = await hubWithList()
        fake.on("/waiting/2/reopen") { _ in .json(["ok": true]) }
        let closed = try #require(hub.restingChats.first)
        let before = fake.requests("/api/state").count
        #expect(await hub.reopen(closed) == .done("It waits for you again."))
        #expect(fake.requests("/waiting/2/reopen").first?.json["version"] as? Int == 4)
        #expect(fake.requests("/api/state").count == before + 1)
        fake.on("/waiting/2/reopen") { _ in .json(["detail": ["error": "version changed"]], status: 409) }
        #expect(await hub.reopen(closed) == .refused("It changed meanwhile. Look at it again."))
        fake.on("/waiting/2/reopen") { _ in throw URLError(.timedOut) }
        #expect(await hub.reopen(closed).kind == .notConfirmed)
        #expect(fake.requests("/waiting/2/reopen").count == 3)
        let lastOnly = try #require(hub.restingChats.last)
        #expect(await hub.reopen(lastOnly).kind == .refused)
        #expect(fake.requests("/waiting").count == 3)
    }
}
