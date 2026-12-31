import Foundation
import Testing
@testable import BuzzKit

/// A server made of closures. It notes every request.
final class Fake: HubTransport, @unchecked Sendable {
    typealias Answer = @Sendable (HubRequest) async throws -> HubReply
    private let lock = NSLock()
    private var answers: [(path: String, answer: Answer)] = []
    private var log: [HubRequest] = []

    init() {
        on("/api/chats") { _ in .json(["chats": []]) }
    }

    /// The newest answer for a path's start counts.
    func on(_ path: String, _ answer: @escaping Answer) { lock.withLock { answers.insert((path, answer), at: 0) } }
    func requests(_ path: String) -> [HubRequest] { lock.withLock { log.filter { $0.path.hasPrefix(path) } } }

    func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply {
        let answer = lock.withLock {
            log.append(request)
            return answers.first { request.path.hasPrefix($0.path) }?.answer
        }
        guard let answer else { throw HubError.noAnswer }
        return try await answer(request)
    }
}

extension HubReply {
    static func json(_ value: Any, status: Int = 200, etag: String? = nil) -> HubReply {
        HubReply(status: status, headers: etag.map { ["etag": $0] } ?? [:], body: try! JSONSerialization.data(withJSONObject: value))
    }
}

extension HubRequest {
    var json: [String: Any] { (body.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]) ?? [:] }
}

/// A whole `/api/state` answer.
func state(boot: String = "b1", etag: String = "\"1\"", version: String = "v1", messages: [[String: Any]] = [], agents: [[String: Any]] = [agent("stoat")],
           waiting: [[String: Any]] = [], tasks: [[String: Any]] = []) -> HubReply {
    let sections: [String: Any] = ["recipients": agents, "activity": ["stoat": ["status": "working"]], "teams": [["id": 3, "name": "Meadow", "queen": "stoat"]],
                                   "messages": messages, "tasks": tasks, "task_counts": ["done": 7], "waiting": waiting, "nodes": [1]]
    return .json(sections.merging(["now": 1.5, "boot": boot, "stamps": sections.mapValues { _ in version }]) { a, _ in a }, etag: etag)
}

func agent(_ name: String, alive: Bool = true) -> [String: Any] { ["user_id": name, "flavor": "claude", "pane_alive": alive, "team_id": 3] }

func message(_ id: Int, _ sender: String = "stoat", _ recipient: String = "owner", rev: Int? = nil, status: String = "delivered", client: String? = nil) -> [String: Any] {
    ["id": id, "sender": sender, "recipient": recipient, "content": "Text \(id)", "ts": Double(id), "status": status, "rev": rev ?? id].merging(client.map { ["client_id": $0] } ?? [:]) { a, _ in a }
}

let here = try! HubAddress("https://hub.example")

extension Timing {
    static let fast = Timing(state: .milliseconds(20), away: [.milliseconds(10), .milliseconds(20), .milliseconds(40)], screen: .milliseconds(20),
                             retries: [.milliseconds(20)])
    /// Nothing happens by itself.
    static let still = Timing(state: .seconds(999), away: [.seconds(999)], screen: .seconds(999), retries: [.seconds(999)])
}

func temporaryFolder() -> URL { FileManager.default.temporaryDirectory.appending(path: "buzzkit-\(UUID().uuidString)", directoryHint: .isDirectory) }

/// A folder that goes away with the test.
final class Folder: Sendable {
    let url = temporaryFolder()
    deinit { try? FileManager.default.removeItem(at: url) }
}

@MainActor func hub(_ fake: any HubTransport, _ timing: Timing = .still, folder: URL? = nil, at address: HubAddress = here) -> Hub {
    Hub(address, storage: Storage(folder: folder), transport: fake, timing: timing)
}

/// Wait until it is true, at most ten seconds.
@MainActor func eventually(_ what: Comment = "", at place: SourceLocation = #_sourceLocation, _ isTrue: () async throws -> Bool) async rethrows {
    for _ in 0..<1000 {
        if try await isTrue() { return }
        try? await Task.sleep(for: .milliseconds(10))
    }
    Issue.record("it did not happen: \(what)", sourceLocation: place)
}
typealias Comment = Testing.Comment
