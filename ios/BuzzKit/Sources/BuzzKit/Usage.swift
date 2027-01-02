import Foundation
import Observation

/// The hub may return an older reading while its source is offline.
public struct WeeklyUsage: Sendable, Decodable {
    public struct Limit: Sendable, Decodable {
        public let label: String
        public let severity: String
        public let reset: Date?
        private let percent: Int?

        enum CodingKeys: String, CodingKey { case label, percent, severity, reset = "resets_at" }

        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            label = try c.decode(String.self, forKey: .label)
            severity = c.maybe(.severity) ?? "normal"
            percent = c.maybe(.percent)
            reset = WeeklyUsage.date(c.maybe(.reset))
        }

        public func used(at now: Date) -> Int? {
            guard let percent, (0...100).contains(percent), reset.map({ $0 > now }) ?? true else { return nil }
            return percent
        }
    }

    public struct Provider: Sendable, Identifiable, Decodable {
        public let id: String
        public let weekly: Limit
        public let limits: [Limit]
        public let error: String?
        private let read: Date?
        private let hasOwnDate: Bool

        public var label: String {
            switch id {
            case "anthropic": "Claude"
            case "openai": "Codex"
            default: weekly.label
            }
        }

        enum CodingKeys: String, CodingKey { case id, limits, error, read = "fetched_at" }

        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            weekly = try Limit(from: decoder)
            limits = (c.maybe(.limits, [Lossy<Limit>].self) ?? []).compactMap(\.value).filter { !$0.label.isEmpty }
            error = c.maybe(.error)
            read = WeeklyUsage.date(c.maybe(.read))
            hasOwnDate = c.contains(.read)
        }

        public func used(at now: Date) -> Int? { weekly.used(at: now) }

        /// An explicit null means there was no individual reading.
        public func updated(in summary: WeeklyUsage) -> Date? { hasOwnDate ? read : summary.read }
    }

    public let providers: [Provider]
    public private(set) var stale: Bool
    private let read: Date?

    enum CodingKeys: String, CodingKey { case providers, stale, read = "fetched_at", error }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rows = try c.decode([Lossy<Provider>].self, forKey: .providers)
        var ids = Set<String>()
        providers = rows.compactMap(\.value).filter { !$0.label.isEmpty && ids.insert($0.id).inserted }
        stale = c.flag(.stale) || c.maybe(.error, String.self) != nil
        read = Self.date(c.maybe(.read))
    }

    private static func date(_ value: String?) -> Date? {
        guard let value else { return nil }
        return try? Date.ISO8601FormatStyle().parse(value)
    }

    /// Keep the gauges through a failed refresh, still observing their reset times.
    public static func refresh(_ last: WeeklyUsage?, from hub: Hub) async -> WeeklyUsage? {
        do {
            let next = try await hub.client.get("/api/usage-summary", as: WeeklyUsage.self)
            if !next.providers.isEmpty || !next.stale { return next }
        } catch is CancellationError {
            return last
        } catch {
            // The optional endpoint may be unreachable while the dashboard still works.
        }
        var cached = last
        cached?.stale = true
        return cached
    }
}

/// A single cache per hub, including when two windows show the same account.
@MainActor @Observable public final class UsageReadings {
    public private(set) var summary: WeeklyUsage?
    public var loading: Bool { nextCheck == nil || fetching }
    private var fetching = false
    private var nextCheck: ContinuousClock.Instant?

    public func refresh(from hub: Hub, manual: Bool = false) async {
        guard !fetching else { return }
        if !manual, let nextCheck, nextCheck > .now { return }
        fetching = true
        defer { fetching = false }
        let next = await WeeklyUsage.refresh(summary, from: hub)
        guard !Task.isCancelled else { return }
        summary = next
        nextCheck = .now.advanced(by: .seconds(120))
    }
}

/// One window's high-water mark. Seed from the first live snapshot in front.
public struct AlertCursor {
    private var newest: Int?

    public init() {}

    public mutating func take(_ messages: [Message]) -> [Message] {
        let previous = newest
        newest = max(previous ?? 0, messages.map(\.id).max() ?? 0)
        guard let previous else { return [] }
        return messages.filter { $0.id > previous && $0.facts.notifies == true && $0.recipient == Message.owner }
    }
}
