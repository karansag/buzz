import Foundation
import Observation

// The rest of the overview: what finished since the last visit, errors the
// owner knows about, what was put aside and can be put back, what the brief
// closed, the chats that end with a message to the owner, and the machines
// that are away or run old Buzz.
//
// The last visit and what is put aside count on this device only, as on the
// web page, where they count for one browser. Closing and putting back a
// question of the hub's list counts on the hub, for every device.

/// The owner's visits to the overview, and what they put aside, on this
/// device. `Hub.visits` gives it.
@MainActor @Observable public final class Visits {
    /// Where the list of finished tasks begins: the end of the visit before
    /// this one, at most a day back.
    public private(set) var since: Date
    /// The keys of cards the owner put aside, the newest last.
    public private(set) var aside: [String]

    /// Away this long, and the next look is another visit.
    nonisolated public static let gap: TimeInterval = 10 * 60
    nonisolated static let day: TimeInterval = 24 * 3600
    static let asideLimit = 300

    @ObservationIgnored private weak var hub: Hub?
    @ObservationIgnored private let storage: Storage
    @ObservationIgnored private var visit: Visit

    struct Visit: Codable, Hashable {
        /// The end of the visit before this one.
        var since: Date
        /// The last look.
        var seen: Date

        /// The visit that a look at `now` belongs to. The first ever goes back a day.
        static func at(_ now: Date, after last: Visit?) -> Visit {
            guard let last else { return Visit(since: now - Visits.day, seen: now) }
            if now.timeIntervalSince(last.seen) > Visits.gap { return Visit(since: last.seen, seen: now) }
            return Visit(since: last.since, seen: max(last.seen, now))
        }
    }

    init(_ storage: Storage, hub: Hub) {
        self.storage = storage
        self.hub = hub
        visit = storage.read("visit.json") ?? Visit(since: .now - Self.day, seen: .now)
        since = visit.since
        aside = storage.read("aside.json") ?? []
    }

    /// The owner looks at the overview now. Only while the app is in front:
    /// a look from the back is no visit.
    public func look(at now: Date = .now) {
        guard hub?.isRunning == true else { return }
        let last: Visit? = storage.read("visit.json")
        remember(Visit.at(now, after: last))
    }

    /// "Seen": the list starts again from now.
    public func clear(at now: Date = .now) {
        remember(Visit(since: now, seen: now))
    }

    private func remember(_ next: Visit) {
        visit = next
        since = next.since
        try? storage.write(next, "visit.json")
    }

    /// The tasks finished since the last visit, newest first. The state has the
    /// tasks finished in the last day, so the list never goes further back.
    public func finished(at now: Date = .now) -> (from: Date, sinceVisit: Bool, tasks: [BuzzTask]) {
        let from = max(since, now - Self.day)
        let tasks = (hub?.snapshot?.tasks ?? []).filter { $0.status == .done && $0.updated > from }.sorted { $0.updated > $1.updated }
        return (from, since > now - Self.day, tasks)
    }

    // MARK: Aside

    public func isAside(_ key: String) -> Bool { aside.contains(key) }

    public func putAside(_ key: String) {
        change { list in list.filter { $0 != key } + [key] }
    }

    public func putBack(_ key: String) {
        change { list in list.filter { $0 != key } }
    }

    private func change(_ make: ([String]) -> [String]) {
        aside = Array(make(aside).suffix(Self.asideLimit))
        try? storage.write(aside, "aside.json")
    }
}

/// An agent whose last turn ended with an error. "I know" puts it aside; the
/// next error is another card.
public struct ErrorCard: Identifiable, Hashable, Sendable {
    /// A turn can end twice on the same error: the time makes it another one.
    public var id: String
    public var agent: String
    public var error: String
    public var since: Date?
}

/// One line about a machine.
public struct MachineLine: Identifiable, Hashable, Sendable {
    public var id: String
    public var text: String
    /// Its Buzz is older than the hub's: this says what to do.
    public var help: String?
}

extension Hub {
    /// What the owner looked at and put aside on this device.
    public var visits: Visits { part("visits") { Visits(storage.within("overview"), hub: self) } }

    /// The error cards, oldest first, without those the owner knows about.
    public var errorCards: [ErrorCard] {
        (snapshot?.agents ?? []).compactMap { agent -> ErrorCard? in
            guard agent.isRunning, let error = agent.activity.error, !error.isEmpty else { return nil }
            let key = "e:\(agent.id):\(agent.activity.since.map { String($0.timeIntervalSince1970) } ?? "")"
            return visits.isAside(key) ? nil : ErrorCard(id: key, agent: agent.id, error: error, since: agent.activity.since)
        }.sorted { ($0.since ?? .distantPast) < ($1.since ?? .distantPast) }
    }

    /// The questions that the nightly brief closed, with the message that settled each.
    public var closedByBrief: [Question] { (snapshot?.resting ?? []).filter { $0.settledBy != nil } }

    /// The chats that end with an agent's message to the owner without a
    /// question, and the questions the owner closed: those can be put back.
    public var restingChats: [Question] {
        (snapshot?.resting ?? []).filter { $0.settledBy == nil }
    }

    /// Put a closed question back on the hub's list.
    public func reopen(_ question: Question) async -> ControlResult {
        struct Body: Encodable, Sendable { var version: Int }
        guard let entry = question.entry, let version = question.version, question.isClosed else {
            return .refused("This question is not on the hub's list.")
        }
        let result: ControlResult
        do {
            try await client.change("POST", "/waiting/\(entry)/reopen", Body(version: version))
            result = .done("It waits for you again.")
        } catch {
            let error = HubError(error)
            if case .refused(409, _) = error { result = .refused("It changed meanwhile. Look at it again.") }
            else if error.isUnclear { result = .notConfirmed("Not confirmed. Look at the list again.") }
            else { result = .refused("Not saved: \(error.localizedDescription)") }
        }
        await refresh()
        return result
    }

    /// A line for each machine that is away or runs old Buzz, the hub's own first.
    public func machineLines(at now: Date = .now) -> [MachineLine] {
        let agents = snapshot?.agents ?? []
        return (snapshot?.machines ?? []).sorted { ($0.isLocal ? 0 : 1, $0.name) < ($1.isLocal ? 0 : 1, $1.name) }.flatMap { machine -> [MachineLine] in
            var lines: [MachineLine] = []
            let count = agents.filter { $0.machine == machine.name }.count
            if !machine.isConnected {
                let last = machine.lastSeen.map { ", last here \(Self.ago($0, now))" } ?? ""
                lines.append(MachineLine(id: "\(machine.name) away", text: "\(machine.name) is away\(last) · \(count) agent\(count == 1 ? "" : "s")"))
            }
            if machine.isOutdated {
                lines.append(MachineLine(id: "\(machine.name) old",
                                         text: "Buzz on \(machine.name) \(machine.isConnected ? "is out of date" : "was out of date when last connected")",
                                         help: "Fixes that the hub has are missing on \(machine.name). Update Buzz there and restart its buzz-node."))
            }
            return lines
        }
    }

    /// "just now", "5m ago", "3h ago", "2d ago", as the page says it.
    static func ago(_ date: Date, _ now: Date) -> String {
        let seconds = max(0, now.timeIntervalSince(date))
        if seconds < 50 { return "just now" }
        if seconds < 3600 { return "\(Int((seconds / 60).rounded()))m ago" }
        if seconds < 86400 { return "\(Int((seconds / 3600).rounded()))h ago" }
        return "\(Int((seconds / 86400).rounded()))d ago"
    }
}
