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

@MainActor @Test func usageWindowsShareOneReadingAndExpireSeparately() async throws {
    let fake = Fake(), dashboard = hub(fake)
    let path = "/api/usage-summary"
    fake.on(path) { _ in
        .json(["providers": [
            ["id": "anthropic", "label": "Anthropic", "percent": 80, "severity": "warning",
             "fetched_at": "2026-04-01T12:00:00.123456+00:00",
             "limits": [
                ["label": "Session", "percent": 99, "severity": "critical", "resets_at": "2026-04-01T13:00:00Z"],
                ["label": "Weekly", "percent": 80],
                ["label": "Model", "percent": NSNull()],
                ["label": "Other", "percent": -1], ["percent": 42]
             ]],
            ["id": "openai", "label": "OpenAI", "percent": 0],
            ["id": "google", "label": "Google", "error": "Weekly usage unavailable"]
        ]])
    }
    await dashboard.usage.refresh(from: dashboard)
    await dashboard.usage.refresh(from: dashboard)
    #expect(fake.requests(path).count == 1)
    let summary = try #require(dashboard.usage.summary)
    #expect(summary.providers.map(\.label) == ["Claude", "Codex", "Google"])
    let account = summary.providers[0]
    let read = try #require(account.updated(in: summary))
    #expect(account.weekly.severity == "warning" && account.limits[0].severity == "critical")
    #expect(account.limits.map { $0.used(at: read) } == [99, 80, nil, nil])
    #expect(account.limits.map { $0.used(at: read.addingTimeInterval(3600)) } == [nil, 80, nil, nil])
    #expect(summary.providers[1].limits.isEmpty && summary.providers[1].used(at: read) == 0)
    #expect(summary.providers[2].error != nil && summary.providers[2].used(at: read) == nil)
    fake.on(path) { _ in throw HubError.offline }
    await dashboard.usage.refresh(from: dashboard, manual: true)
    #expect(fake.requests(path).count == 2 && dashboard.usage.summary?.stale == true)
}

@MainActor @Test func usageWaitsForTheFirstResultBeforeReportingUnavailable() async {
    let fake = Fake(), dashboard = hub(fake)
    fake.on("/api/usage-summary") { _ in throw HubError.offline }
    #expect(dashboard.usage.loading)
    await dashboard.usage.refresh(from: dashboard)
    #expect(!dashboard.usage.loading && dashboard.usage.summary == nil)
}
