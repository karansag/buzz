#if DEBUG
    import BuzzKit
    import Foundation

    /// A hub that keeps its tasks for one test, and loses the answer to each
    /// first change of a kind. A change that came twice would show.
    actor TaskExercise: HubTransport {
        private typealias Row = [String: Any]
        private var tasks: [Row] = [
            [
                "id": 42, "title": "Chart the meadow visits", "description": "Add totals for each day.", "status": "picked_up",
                "assignee": "Dewdrop", "team_id": 101, "created_at": 1.0, "updated_at": Date.now.timeIntervalSince1970,
            ]
        ]
        private var lost = Set<String>()
        private var version = 1

        func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply {
            let parts = request.path.prefix { $0 != "?" }.split(separator: "/").map(String.init)
            if request.method == "GET" { return try read(parts) }
            if parts == ["attachments"] {
                let name = request.headers["X-Attachment-Filename"]?.removingPercentEncoding ?? "file"
                return try reply(["ok": true, "name": "1a2b.file.\(name)"])
            }
            guard parts.first == "tasks", let body = try JSONSerialization.jsonObject(with: request.body ?? Data("{}".utf8)) as? Row else { return HubReply(status: 400) }
            version += 1
            let id = parts.count > 1 ? Int(parts[1]) ?? 0 : 40 + version * 10
            if request.method == "POST", parts.count == 1 {
                tasks.append(["id": id, "status": "open", "created_at": Double(version)])
            } else if request.method != "PATCH" { return HubReply(status: 404) }
            guard let i = tasks.firstIndex(where: { $0["id"] as? Int == id }) else { return HubReply(status: 404) }
            for (key, value) in body { tasks[i][key] = value is NSNull ? nil : value }
            tasks[i]["updated_at"] = Date.now.timeIntervalSince1970
            if lost.insert(request.method).inserted { throw URLError(.networkConnectionLost) }
            return try reply(["ok": true, "task": tasks[i]])
        }

        private func read(_ parts: [String]) throws -> HubReply {
            switch parts {
            case ["api", "state"]:
                let counts = Dictionary(grouping: tasks) { $0["status"] as? String ?? "" }.mapValues(\.count)
                let state: Row = [
                    "recipients": [["user_id": "Dewdrop", "flavor": "claude", "pane_alive": true, "team_id": 101]],
                    "teams": [["id": 101, "name": "Field notes", "queen": "Dewdrop", "members": ["Dewdrop"]]],
                    "activity": Row(), "messages": [Row](), "tasks": tasks, "task_counts": counts, "waiting": [Row](),
                ]
                let stamps = state.mapValues { _ in String(version) }
                return try reply(state.merging(["now": Date.now.timeIntervalSince1970, "boot": "sample", "stamps": stamps]) { old, _ in old })
            case ["api", "chats"]: return try reply(["chats": [Row]()])
            case ["tasks"]: return try reply(["tasks": tasks])
            case ["tasks", "ids"]: return try reply(["ids": tasks.compactMap { $0["id"] as? Int }])
            default:
                guard parts.count > 1, parts[0] == "tasks", let task = tasks.first(where: { String($0["id"] as? Int ?? 0) == parts[1] }) else { return HubReply(status: 404) }
                return try reply(parts.count == 2 ? ["task": task] : ["comments": [Row]()])
            }
        }

        private func reply(_ body: Row) throws -> HubReply { HubReply(status: 200, body: try JSONSerialization.data(withJSONObject: body)) }
    }
#endif
