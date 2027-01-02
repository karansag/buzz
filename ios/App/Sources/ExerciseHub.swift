#if DEBUG
    import BuzzKit
    import UIKit

    /// In-process stand-in for the interactive simulator test. The real Hub
    /// encodes requests, saves drafts and retries. Nothing leaves this actor.
    actor ExerciseHub: HubTransport {
        private typealias Row = [String: Any]
        private var messages: [Row] = SampleData.messages.map {
            [
                "id": $0.id, "sender": $0.sender, "recipient": $0.recipient, "content": $0.text,
                "ts": $0.date.timeIntervalSince1970, "rev": $0.id, "status": "delivered",
            ]
        }
        private var accepted: Row?
        private var settled = false
        private var comments: [Row] = []
        private var ids = Set<String>()
        private var heard = 0
        private var files: [String: Data] = [:]
        /// How often the hub has another recording first. The app asks again every two seconds.
        private let busy: Int

        private let listen: Bool
        /// Refuses a recording, and hears it later. Takes only replies to comment 70.
        private let late: Bool
        /// A long chat, given by parts (`passage-pages`, `passage-end`).
        private let pages: Int

        init(_ sample: String) {
            busy = sample == "exercise-voice-slow" ? 15 : 1
            listen = sample == "exercise-listen"
            late = sample == "exercise-late"
            pages = sample.hasPrefix("passage-") ? 200 : 0
            if late { comments = [["id": 70, "author": "Almanac", "body": "Which meadow comes first?", "created_at": Date.now.timeIntervalSince1970 - 300]] }
        }

        func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply {
            let path = request.path.prefix { $0 != "?" }
            if path == "/voice" { return try reply(["stt": true, "tts": listen]) }
            if listen, path == "/voice/speak" {
                return HubReply(status: 200, headers: ["content-type": "audio/mpeg"], body: SavedSound.longSample)
            }
            if path == "/voice/transcribe" {
                guard request.body == (listen ? SavedSound.longSample : SavedSound.sound), request.headers["Content-Type"] == "audio/aac" else { return HubReply(status: 400) }
                if listen { return HubReply(status: 400) }
                heard += 1
                if late, heard <= 13 { return HubReply(status: heard == 1 ? 400 : 429, body: Data(#"{"detail": {"error": "busy"}}"#.utf8)) }
                if late { return try reply(["text": "the dusk visits"]) }
                // First the hub has another recording, then its speech server fails once.
                if heard <= busy { return HubReply(status: 429, body: Data(#"{"detail": {"error": "busy"}}"#.utf8)) }
                if heard == busy + 1 { return HubReply(status: 503, body: Data(#"{"detail": {"error": "speech to text is not running"}}"#.utf8)) }
                return try reply(["text": "the dusk visits"])
            }
            if path == "/attachments", let data = request.body {
                let name = AttachedFile.isPicture(data) ? "\(data.count).png" : "\(data.count).file.\(request.headers["X-Attachment-Filename"] ?? "")"
                files[name] = data
                return try reply(["ok": true, "name": name])
            }
            if path.hasPrefix("/attachments/") {
                return files[String(path.split(separator: "/")[1])].map { HubReply(status: 200, body: $0) } ?? HubReply(status: 404)
            }
            if request.method == "POST" {
                guard let data = request.body,
                    let body = try JSONSerialization.jsonObject(with: data) as? Row
                else { return HubReply(status: 400) }
                if path == "/waiting/7/close", body["version"] as? Int == 1 {
                    settled = true
                    return try reply(["ok": true])
                }
                guard let id = body["client_id"] as? String, !id.isEmpty
                else { return HubReply(status: 400) }
                if path == "/tasks/42/comments", let text = body["body"] as? String, ids.insert(id).inserted {
                    guard !late || (body["to"] as? String == "author" && body["reply_to"] as? Int == 70) else { return HubReply(status: 409) }
                    let comment: Row = [
                        "id": late ? 70 + comments.count : 71, "author": "owner", "body": text,
                        "created_at": Date.now.timeIntervalSince1970,
                        "attachments": body["attachments"] ?? [String](),
                    ]
                    comments.append(comment)
                    return try reply(["ok": true, "comment": comment])
                }
                guard path == "/owner/send", body["recipient"] as? String == "Dewdrop",
                    let text = body["content"] as? String
                else { return HubReply(status: 400) }
                let message: Row = [
                    "id": 31 + messages.count, "rev": 31 + messages.count,
                    "sender": "owner", "recipient": "Dewdrop", "content": text,
                    "attachments": body["attachments"] ?? [String](),
                    "client_id": id, "ts": Date.now.timeIntervalSince1970, "status": "delivered",
                ]
                if let quote = body["reply_to"] as? Int {
                    guard quote == 34, ids.insert(id).inserted else { return HubReply(status: 409) }
                    settled = true
                    messages.append(message.merging(["reply_to": quote]) { old, _ in old })
                } else if let accepted {
                    // A changed key or text must fail the test. Only publish the original
                    // once the outbox actually retries, so a poll cannot settle it first.
                    guard accepted["client_id"] as? String == id, accepted["content"] as? String == text,
                        accepted["attachments"] as? [String] == message["attachments"] as? [String],
                        messages.count == 4
                    else { return HubReply(status: 409) }
                    messages.append(accepted)
                } else {
                    accepted = message
                    ids.insert(id)
                    throw URLError(.networkConnectionLost)
                }
                return try reply(["ok": true, "status": "delivered"])
            }
            let task: Row = [
                "id": 42, "title": "Chart the meadow visits", "status": "picked_up",
                "assignee": "Dewdrop", "comment_count": comments.count,
            ]
            switch path {
            case "/api/state":
                let question: Row = [
                    "id": 7, "version": 1, "user_id": "Dewdrop", "why": "asked",
                    "question": SampleData.question, "message": messages[3],
                ]
                let state: Row = [
                    "recipients": [["user_id": "Dewdrop", "flavor": "claude", "pane_alive": true]],
                    "teams": [], "activity": Row(), "messages": messages, "tasks": [task],
                    "task_counts": ["picked_up": 1], "waiting": settled ? [] : [question],
                ]
                return try reply(
                    state.merging([
                        "now": Date.now.timeIntervalSince1970, "boot": "sample",
                        "stamps": state.mapValues { _ in "\(messages.count)-\(comments.count)" },
                    ]) { old, _ in old })
            case "/api/chats": return try reply(["chats": []])
            case "/api/agents/Dewdrop/messages" where pages > 0:
                // Like the hub: 40 at a time, from a chat of `pages` messages.
                var asked: [String: Int] = [:]
                for item in URLComponents(string: request.path)?.queryItems ?? [] { asked[item.name] = item.value.flatMap { Int($0) } }
                let all = Array(1...pages)
                let part: [Int] = if let id = asked["around"] { all.filter { $0 > id - 20 && $0 <= id + 20 } }
                    else if let id = asked["after"] { Array(all.filter { $0 > id }.prefix(40)) }
                    else { Array(all.filter { $0 < asked["before"] ?? .max }.suffix(40)) }
                let more = asked["after"] == nil ? part.first ?? 1 > 1 : part.last ?? pages < pages
                return try reply(["has_more": more, "messages": part.map { id -> Row in
                    ["id": id, "sender": "Dewdrop", "recipient": "owner", "content": "Bed \(id) has water." + (id % 7 == 0 ? "\n\nIts soil is dark.\n\nIts seeds are in." : ""),
                     "ts": Date.now.timeIntervalSince1970 - 900_000 + Double(id) * 600, "rev": id, "status": "delivered"]
                }])
            case "/api/agents/Dewdrop/messages":
                return try reply(["messages": messages, "has_more": false])
            case "/tasks/42/comments":
                // A part of the thread, as the hub gives it.
                var asked: [String: Int] = [:]
                for item in URLComponents(string: request.path)?.queryItems ?? [] { asked[item.name] = item.value.flatMap { Int($0) } }
                let limit = asked["limit"] ?? .max, ids = comments.compactMap { $0["id"] as? Int }
                let part = if let after = asked["after"] { Array(ids.filter { $0 > after }.prefix(limit)) } else { Array(ids.filter { $0 < asked["before"] ?? .max }.suffix(limit)) }
                let first = part.first ?? asked["before"] ?? .max, last = part.last ?? asked["after"] ?? .max
                return try reply(["comments": comments.filter { part.contains($0["id"] as? Int ?? 0) },
                                  "before": ids.count { $0 < first }, "after": ids.count { $0 > last }, "readers": ["assignee": ["Dewdrop"], "thread": late ? ["Almanac"] : [String]()]])
            case "/tasks/42": return try reply(["task": task])
            default: return HubReply(status: 404)
            }
        }

        private func reply(_ body: Row) throws -> HubReply {
            HubReply(status: 200, body: try JSONSerialization.data(withJSONObject: body))
        }
    }

    extension Hub {
        /// A reply, half written. Its spoken words come late (`exercise-late`).
        func addLateSample() {
            drafts[.task(42)] = Draft("Start in the north.", replyTo: .init(id: 70, sender: "Almanac", text: "Which meadow comes first?"))
        }

        /// A drawn picture and a small table, as if the owner had just picked them.
        func addSampleFiles() async {
            let size = CGSize(width: 900, height: 600)
            let picture = UIGraphicsImageRenderer(size: size).pngData { context in
                UIColor(red: 0.55, green: 0.75, blue: 0.9, alpha: 1).setFill()
                context.fill(CGRect(origin: .zero, size: size))
                UIColor(red: 0.3, green: 0.55, blue: 0.3, alpha: 1).setFill()
                context.fill(CGRect(x: 0, y: 380, width: 900, height: 220))
                UIColor(red: 1, green: 0.85, blue: 0.35, alpha: 1).setFill()
                context.cgContext.fillEllipse(in: CGRect(x: 640, y: 80, width: 140, height: 140))
            }
            try? await attach(picture, name: "Photo.png", to: .agent("Dewdrop"))
            try? await attach(Data("meadow,mm\nnorth,4.1\n".utf8), name: "rain.csv", to: .agent("Dewdrop"))
        }
    }
#endif
