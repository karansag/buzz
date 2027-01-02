import Foundation
import Testing
@testable import BuzzKit

/// The sample `exercise-late`: after "Try again" the hub is busy twelve times,
/// then it hears the words. The owner taps Send at any moment of that.
@MainActor @Suite(.serialized) struct SendAmidWords {
    /// Over the time in which the words come.
    @Test func aroundTheWords() async throws {
        for step in 0..<40 { #expect(try await once { app, _ in try await Task.sleep(for: .milliseconds(step * 4)) }.hasSuffix("arrived")) }
    }

    /// The words are in the field, for a while or only just.
    @Test(arguments: [0, 1, 50]) func afterTheWords(pause: Int) async throws {
        for _ in 0..<10 {
            let end = try await once { app, _ in
                await eventually("the words") { app.drafts[.task(42)].hasText }
                try await Task.sleep(for: .milliseconds(pause))
            }
            #expect(end == "after arrived")
        }
    }

    /// The page was drawn before the words came, and the tap reaches that page.
    @Test func fromThePageBeforeTheWords() async throws {
        for _ in 0..<10 {
            let end = try await once(isOld: true) { app, _ in await eventually("the words") { app.drafts[.task(42)].hasText } }
            #expect(end == "after arrived")
        }
    }

    private func once(isOld: Bool = false, _ pause: (Hub, TaskThread) async throws -> Void) async throws -> String {
        let fake = Fake(), folder = Folder(), place = Destination.task(42)
        let task = try JSONDecoder.buzz.decode(BuzzTask.self, from: Data(#"{"id": 42, "title": "Chart", "status": "picked_up", "assignee": "Dewdrop", "created_at": 1, "updated_at": 2, "comment_count": 1}"#.utf8))
        nonisolated(unsafe) var comments: [[String: Any]] = [["id": 70, "author": "Almanac", "body": "Which meadow?", "created_at": 1.0]]
        nonisolated(unsafe) var heard = 0, refused: [String] = []
        let lock = NSLock()
        fake.on("/voice/transcribe") { _ in
            lock.withLock { heard += 1 }
            if heard == 1 { return .json(["detail": ["error": "busy"]], status: 400) }
            if heard <= 13 { return .json(["detail": ["error": "busy"]], status: 429) }
            return .json(["text": "the dusk visits"])
        }
        fake.on("/tasks/42/comments") { request in
            lock.withLock {
                let readers: [String: Any] = ["assignee": ["Dewdrop"], "thread": ["Almanac"]]
                if request.method == "POST" {
                    let body = request.json
                    guard body["to"] as? String == "author", body["reply_to"] as? Int == 70 else {
                        refused.append("\(body["to"] ?? "-") \(body["reply_to"] ?? "-")")
                        return .json(["detail": "no"], status: 409)
                    }
                    let comment: [String: Any] = ["id": 70 + comments.count, "author": "owner", "body": body["body"] ?? "", "created_at": 2.0]
                    comments.append(comment)
                    return .json(["ok": true, "comment": comment])
                }
                return .json(["comments": comments, "readers": readers])
            }
        }
        var timing = Timing.still
        timing.hubBusy = .milliseconds(2)
        let app = hub(fake, timing, folder: folder.url)
        app.dictation.recorder = SavedSound()
        app.dictation.resume()
        app.drafts[place] = Draft("Start in the north.", replyTo: .init(id: 70, sender: "Almanac", text: "Which meadow?"))
        let thread = app.thread(of: 42)
        await thread.open()
        func shown() -> ReaderChoice { app.commentChoices(for: task).shown }
        await app.dictation.start(for: place, showing: shown().kind)
        app.dictation.stop()
        await app.dictation.finish()
        try app.comment(on: task, seen: shown())
        await eventually("the first") { thread.comments.contains { $0.id == 71 } }
        app.dictation.tryAgain(try #require(app.dictation.failed(for: place).first))
        let old = shown()
        try await pause(app, thread)
        let isHere = app.drafts[place].hasText
        do { try app.comment(on: task, seen: isOld ? old : shown()) } catch { return "\(isHere ? "after" : "before") \(error)" }
        for _ in 0..<400 {
            if thread.comments.contains(where: { $0.id == 72 && $0.text == "the dusk visits" }) { return (isHere ? "after" : "before") + " arrived" }
            try await Task.sleep(for: .milliseconds(5))
        }
        return "\(isHere ? "after" : "before") never: \(refused) \(app.outbox.items.map { "\($0.state)" }) \(thread.comments.map(\.id))"
    }
}
