import Foundation

/// The hub may return an older reading while its source is offline.
public struct WeeklyUsage: Sendable, Decodable {
    public struct Provider: Sendable, Identifiable, Decodable {
        public let id: String
        public let label: String
        public let severity: String
        public let reset: Date?
        public let error: String?
        private let percent: Int?
        private let read: Date?
        private let hasOwnDate: Bool

        enum CodingKeys: String, CodingKey {
            case id, label, percent, severity, error, reset = "resets_at", read = "fetched_at"
        }

        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            label = try c.decode(String.self, forKey: .label)
            severity = c.maybe(.severity) ?? "normal"
            percent = c.maybe(.percent)
            error = c.maybe(.error)
            reset = WeeklyUsage.date(c.maybe(.reset))
            read = WeeklyUsage.date(c.maybe(.read))
            hasOwnDate = c.contains(.read)
        }

        public func used(at now: Date) -> Int? {
            guard let percent, (0...100).contains(percent), reset.map({ $0 > now }) ?? true else { return nil }
            return percent
        }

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
