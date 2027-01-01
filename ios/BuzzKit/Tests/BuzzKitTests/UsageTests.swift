import Foundation
import Testing
@testable import BuzzKit

@MainActor @Test func usageCanAgeAndExpireWhileTheHubIsAway() async throws {
    let fake = Fake(), dashboard = hub(fake)
    fake.on("/api/usage-summary") { _ in
        .json(["fetched_at": "2026-01-01T00:00:00Z", "providers": [
            ["id": "a", "label": "A", "percent": 92, "resets_at": "2026-01-01T01:00:00.000+00:00"],
            ["id": "b", "label": "B", "percent": 101, "fetched_at": NSNull()],
            ["id": "c", "label": "C", "percent": 0, "fetched_at": "2025-12-31T23:30:00Z"],
            ["label": "broken"]
        ]])
    }
    let result = await WeeklyUsage.refresh(nil, from: dashboard)
    let first = try #require(result)
    let now = try Date("2026-01-01T00:00:00Z", strategy: .iso8601)
    #expect(first.providers.map { $0.used(at: now) } == [92, nil, 0])
    #expect(first.providers.map { $0.updated(in: first) } == [now, nil, now.addingTimeInterval(-1800)])
    fake.on("/api/usage-summary") { _ in throw HubError.offline }
    let saved = await WeeklyUsage.refresh(first, from: dashboard)
    #expect(saved?.stale == true)
    #expect(saved?.providers.first?.used(at: now.addingTimeInterval(3600)) == nil)
    fake.on("/api/usage-summary") { _ in .json(["providers": [], "configured": false]) }
    let disabled = await WeeklyUsage.refresh(saved, from: dashboard)
    #expect(disabled?.providers.isEmpty == true)
}

@Test func onlyNewOwnerAlertsInFront() {
    var cursor = AlertCursor()
    func notice(_ id: Int, to: String = Message.owner) -> Message {
        var row = Message(id: id, from: "Breeze", to: to, "Ready")
        row.facts.notifies = true
        return row
    }
    #expect(cursor.take([notice(2)]).isEmpty)
    #expect(cursor.take([notice(2), notice(3), notice(4, to: "Rain"), Message(id: 5, from: "Rain", "Hello"), notice(6)]).map(\.id) == [3, 6])
    #expect(cursor.take([]).isEmpty)
    #expect(cursor.take([notice(6)]).isEmpty)
}
