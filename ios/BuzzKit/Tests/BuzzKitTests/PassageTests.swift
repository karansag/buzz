import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct PassageTests {
    @Test func bothWays() async {
        let fake = Fake(), one = hub(fake), all = 1...200
        // As the hub answers: `limit` messages on the asked side, and whether there are more.
        fake.on("/api/agents/stoat/messages?scope=owner") { request in
            let q = Dictionary(uniqueKeysWithValues: URLComponents(string: request.path)!.queryItems!.map { ($0.name, Int($0.value!) ?? 0) }), limit = q["limit"]!
            func answer(_ ids: some Collection<Int>, _ more: Bool) -> HubReply { .json(["messages": ids.map { message($0) }, "has_more": more]) }
            if let id = q["around"] { return answer(all.filter { $0 > id - limit / 2 && $0 <= id + limit / 2 }, id > limit / 2) }
            if let id = q["before"] { return answer(all.filter { $0 < id }.suffix(limit), id > limit + 1) }
            return answer(all.filter { $0 > q["after"]! }.prefix(limit), q["after"]! + limit < 200)
        }
        let passage = Passage("stoat", around: 100, hub: one)
        await passage.open()
        #expect(passage.messages.map(\.id) == Array(81...120) && passage.hasOlder && passage.hasNewer && !passage.isMissing)
        while passage.hasNewer { await passage.loadNewer() }
        while passage.hasOlder { await passage.loadOlder() }
        #expect(passage.messages.map(\.id) == Array(all) && passage.problem == nil)
        #expect(one.chat(with: "stoat").messages.isEmpty) // the chat is not touched
    }

    /// "Try again" after "Later messages" must not load earlier ones.
    @Test func retryStaysOnItsSide() async {
        let fake = Fake(), one = hub(fake), passage = Passage("stoat", around: 30, hub: one), path = "/api/agents/stoat/messages"
        fake.on(path) { request in
            if request.path.contains("around=") { return .json(["messages": (11...50).map { message($0) }, "has_more": true]) }
            if fake.requests(path).count == 2 { return .json(["detail": "busy"], status: 503) }
            return .json(["messages": [message(51)], "has_more": false])
        }
        await passage.open()
        await passage.loadNewer()
        #expect(passage.problem != nil && passage.hasNewer && passage.messages.count == 40)
        await passage.retry()
        #expect(fake.requests(path).map { $0.path.hasSuffix("&after=50") } == [false, true, true])
        #expect(passage.problem == nil && passage.messages.last?.id == 51 && passage.messages.count == 41 && !passage.hasNewer)
        await passage.retry() // nothing failed
        #expect(fake.requests(path).count == 3)
    }

    @Test func missingAndFailed() async {
        let fake = Fake(), one = hub(fake), passage = Passage("stoat", around: 7, hub: one)
        await passage.open()
        #expect(passage.problem == .noAnswer && !passage.isMissing)
        fake.on("/api/agents/stoat/messages") { _ in .json(["messages": [], "has_more": false, "peer_target": true]) }
        await passage.open()
        #expect(passage.problem == nil && passage.isMissing)
    }

    @Test func findInAChat() async {
        let fake = Fake(), one = hub(fake), find = ChatFind("stoat", hub: one)
        fake.on("/api/agents/stoat/messages/search") { request in
            let first = request.path.hasSuffix("offset=0")
            return .json(["matches": (first ? [5, 4] : [4, 2]).map { ["id": $0, "ts": 1.0, "sender": "owner", "snippet": "rain \($0)"] }, "total": 3, "terms": ["rain"]])
        }
        await find.find(" rain & sun ")
        #expect(fake.requests("/api/agents/stoat/messages/search").last?.path == "/api/agents/stoat/messages/search?q=rain%20%26%20sun&limit=100&offset=0")
        #expect(find.matches.map(\.id) == [5, 4] && find.total == 3 && find.words == ["rain"])
        await find.more() // a new message moved the pages by one
        #expect(find.matches.map(\.id) == [5, 4, 2])
        await find.more()
        #expect(fake.requests("/api/agents/stoat/messages/search").count == 2)
        await find.find("")
        #expect(find.matches.isEmpty && find.total == 0 && !find.isLoading)
    }

    @Test func aCancelledSearchChangesNothing() async {
        let fake = Fake(), one = hub(fake), find = ChatFind("stoat", hub: one)
        fake.on("/api/agents/stoat/messages/search?q=old") { _ in
            await Task.detached { try? await Task.sleep(for: .milliseconds(300)) }.value
            return .json(["matches": [["id": 1, "ts": 1.0, "sender": "owner", "snippet": "old"]], "total": 1, "terms": ["old"]])
        }
        fake.on("/api/agents/stoat/messages/search?q=new") { _ in .json(["matches": [["id": 2, "ts": 1.0, "sender": "stoat", "snippet": "new"]], "total": 1, "terms": ["new"]]) }
        let closed = Task { await find.find("old") }
        while fake.requests("/api/agents/stoat/messages/search?q=old").isEmpty { await Task.yield() }
        closed.cancel()
        await closed.value
        #expect(find.matches.isEmpty && !find.isLoading)
        let old = Task { await find.find("old") }
        while fake.requests("/api/agents/stoat/messages/search?q=old").count < 2 { await Task.yield() }
        old.cancel()
        await find.find("new")
        await old.value
        #expect(find.matches.map(\.id) == [2] && !find.isLoading)
    }
}
