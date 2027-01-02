import Foundation
import Testing
@testable import BuzzKit

private func compaction(on: Bool, tokens: Int = 80_000) -> [String: Any] {
    ["settings": ["enabled": on ? 1 : 0, "min_tokens": tokens, "idle_minutes": 30, "enabled_at": 5.0],
     "harnesses": [["flavor": "agy", "mode": "compact", "note": "types /compact"]],
     "agents": [["user_id": "stoat", "state": "waiting", "reason": "idle 4 minutes"]],
     "recent": [["id": 3, "user_id": "stoat", "claimed_at": 50.0, "result": "compacted", "tokens": 91_000], ["broken": 1]]]
}

@MainActor @Suite struct Automation {
    let fake = Fake()

    @Test func readIdleCompaction() async throws {
        fake.on("/idle-compact") { _ in .json(compaction(on: true)) }
        let view = try await hub(fake).idleCompaction()
        #expect(view.isOn && view.minTokens == 80_000 && view.idleMinutes == 30)
        #expect(view.agents.first?.agent == "stoat" && view.recent.map(\.id) == [3] && view.harnesses.first?.mode == "compact")
    }

    @Test func aChangeSendsOnlyWhatChanged() async throws {
        let hub = hub(fake)
        fake.on("/idle-compact") { request in .json(compaction(on: request.method == "PUT", tokens: 50_000)) }
        let result = await hub.changeIdleCompaction(on: true)
        #expect(result.problem == nil && result.value?.isOn == true)
        let sent = try #require(fake.requests("/idle-compact").first)
        #expect(sent.method == "PUT" && sent.json.keys.sorted() == ["enabled"])
        _ = await hub.changeIdleCompaction(minTokens: 50_000)
        #expect(fake.requests("/idle-compact").last?.json.keys.sorted() == ["min_tokens"])
    }

    @Test func aNumberOutOfRangeIsNotSent() async {
        let hub = hub(fake)
        fake.on("/idle-compact") { _ in .json(compaction(on: false)) }
        let low = await hub.changeIdleCompaction(minTokens: 10)
        #expect(low.problem == "At least 1000 tokens." && low.value?.minTokens == 80_000)
        #expect(await hub.changeIdleCompaction(idleMinutes: 0).problem == "Between 1 minute and a day.")
        #expect(fake.requests("/idle-compact").allSatisfy { $0.method == "GET" })
    }

    @Test func aLostChangeShowsWhatTheHubHas() async {
        let hub = hub(fake)
        fake.on("/idle-compact") { request in
            if request.method == "PUT" { throw URLError(.timedOut) }
            return .json(compaction(on: false))
        }
        let result = await hub.changeIdleCompaction(on: true)
        #expect(result.problem == "Not confirmed. This is what the hub has now." && result.value?.isOn == false)
        #expect(fake.requests("/idle-compact").map(\.method) == ["PUT", "GET"])
    }

    @Test func helpForStuckAgents() async {
        let hub = hub(fake)
        fake.on("/unblock") { request in
            .json(["enabled": request.method == "PUT",
                   "looks": [["id": 9, "agent": "stoat", "started": 70.0, "question": "Allow edit?", "rule": "edits in its folder", "key": "1", "result": "helped"]]])
        }
        let before = try? await hub.stuckHelp()
        #expect(before?.isOn == false && before?.looks.first?.question == "Allow edit?")
        let after = await hub.changeStuckHelp(on: true)
        #expect(after.value?.isOn == true && after.problem == nil)
        #expect(fake.requests("/unblock").last?.json["enabled"] as? Bool == true)
        fake.on("/unblock") { request in
            request.method == "PUT" ? .json(["detail": [["msg": "Input should be a valid boolean"]]], status: 422) : .json(["enabled": false, "looks": []])
        }
        let refused = await hub.changeStuckHelp(on: true)
        #expect(refused.problem == "Not changed: Input should be a valid boolean" && refused.value?.isOn == false)
    }
}
