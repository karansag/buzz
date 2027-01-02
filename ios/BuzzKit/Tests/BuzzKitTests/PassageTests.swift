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

    @Test func missingAndFailed() async {
        let fake = Fake(), one = hub(fake), passage = Passage("stoat", around: 7, hub: one)
        await passage.open()
        #expect(passage.problem == .noAnswer && !passage.isMissing)
        fake.on("/api/agents/stoat/messages") { _ in .json(["messages": [], "has_more": false, "peer_target": true]) }
        await passage.open()
        #expect(passage.problem == nil && passage.isMissing)
    }
}
