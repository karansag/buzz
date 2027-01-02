import Foundation
import Testing
@testable import BuzzKit

/// All ways of a typed and a spoken text through field, outbox and restart.
/// Each piece of text has a word of its own, so each POST tells what is in it.
/// - No POST has words of another receiver.
/// - Each word is posted once. When the app ends after any single change on the
///   disk, it is posted once or twice, and never lost.
/// - What the owner discarded, or holds back, is not posted.
@MainActor @Suite struct ReceiverWalk {
    enum Place: String, CaseIterable, Sendable { case task, chat, answer, answerClosed }
    enum Words: String, CaseIterable, Sendable {
        /// There before Send.
        case onTime
        /// The first try fails, the typed text is sent, and they come later: by themselves, by hand, after a new start.
        case late, byHand, restart
        /// Sent while the owner speaks.
        case sending
    }
    enum Action: String, CaseIterable, Sendable { case send, edit, discard }
    /// When the owner picks the other receiver, and what happens to the typed
    /// text before that. The reply and the readers stay with the deleted text.
    enum Way: String, CaseIterable, Sendable {
        case plain, afterStop, deletedWhileSpeaking, deletedAfterStop, deletedBesideAFile
        var isLate: Bool { self != .plain && self != .deletedWhileSpeaking }
        var deletes: Bool { self != .plain && self != .afterStop }
    }
    struct Case: CustomStringConvertible, Sendable {
        var place: Place, words: Words, action: Action
        var first: Receiver, picked: Receiver, typed: Bool, next: Draft
        var way = Way.plain
        /// The words have nothing to do with the field any more when the owner picks.
        var isCut: Bool { way == .deletedAfterStop || way == .deletedBesideAFile }
        func name(_ r: Receiver) -> String { "#\(r.quote?.id ?? 0)/\(r.readers?.rawValue ?? "-")" }
        var description: String { "\(place) \(words) \(action): \(typed ? "typed" : "only spoken") (\(way)) for \(name(first)), picked \(name(picked)), then \"\(next.text)\" \(name(Receiver(first.destination, next)))" }
    }

    static func cases(_ place: Place, _ words: Words) -> [Case] {
        let to: Destination = switch place { case .task: .task(7); case .chat: .agent("stoat"); case .answer, .answerClosed: .answer(agent: "stoat", message: 9) }
        let a = Message.Quote(id: 11, sender: "stoat", text: "Which?"), b = Message.Quote(id: 12, sender: "otter", text: "When?")
        let isFree = to == .task(7) || place == .chat
        let replies: [Message.Quote?] = isFree ? [nil, a, b] : [nil], readers: [CommentReaders?] = place == .task ? [nil, .nobody] : [nil]
        let all = replies.flatMap { reply in readers.map { Receiver(to, quote: reply, readers: $0) } }
        let drafts = all.flatMap { [Draft("typed2", replyTo: $0.quote, readers: $0.readers), Draft(replyTo: $0.quote, readers: $0.readers)] }
        let starts = all.filter { $0.quote?.id != 12 }
        let actions = words == .sending || words == .byHand ? Action.allCases : [.send]
        return starts.flatMap { first in
            ([first] + all.filter { $0 != first && ($0.quote?.id == 12 || $0.readers == nil) }).flatMap { picked in
                ([(false, .plain)] + Way.allCases.map { (true, $0) }).flatMap { (typed: Bool, way: Way) in drafts.flatMap { next in actions.map {
                    Case(place: place, words: words, action: $0, first: first, picked: picked, typed: typed, next: next, way: way)
                } } }
            }
        }
    }

    /// A sample beside the other tests, because all of it needs the main thread
    /// for minutes. All of it: `BUZZKIT_WALK=1 swift test --filter ReceiverWalk`.
    static func some(_ step: Int, _ place: Place, _ words: Words) -> [Case] {
        let all = cases(place, words)
        return ProcessInfo.processInfo.environment["BUZZKIT_WALK"] != nil ? all : stride(from: 0, to: all.count, by: step).map { all[$0] }
    }

    /// One phone with its disk, and the hub that it talks to.
    @MainActor final class Phone {
        let fake = Fake(), folder: URL, to: Destination
        var hub: Hub
        /// Who may get each word. Two while the owner picks another receiver.
        var wanted: [String: Set<String>] = [:]
        /// Said or typed, and saved.
        var alive: Set<String> = [], discarded: Set<String> = [], held: Set<String> = []
        let hears = Box<String?>(nil)
        /// What was where, for the report of a fault.
        private(set) var story: [String] = []
        func tell(_ what: String) {
            let draft = hub.drafts[to]
            story.append("\(what): field \"\(draft.text)\" \(name(Receiver(to, draft))) \(draft.attached.count) files, heard \(draft.heard?.count ?? 0); outbox \(hub.outbox.items.map { "\"\($0.text)\" \($0.state)" }); sounds \(hub.dictation.recordings.map { "\($0.state) \($0.tries) \($0.words ?? "-") \($0.problem ?? "") \(name($0.receiver))" }); disk \(((try? FileManager.default.subpathsOfDirectory(atPath: folder.path)) ?? []).filter { $0.contains(".") && !$0.hasPrefix("cache") })")
        }
        private var before: [(id: String, to: String, text: String)] = []

        init(_ folder: URL, _ to: Destination) {
            (self.folder, self.to) = (folder, to)
            hub = Phone.open(fake, folder)
            fake.on("/api/state") { _ in state() }
            fake.on("/voice/transcribe") { [hears] _ in
                guard let text = hears.value else { throw HubError.noAnswer }
                return .json(["text": text])
            }
            fake.on("/owner/send") { _ in .json(["ok": true, "status": "delivered"]) }
            fake.on("/attachments") { _ in .json(["ok": true, "name": "rain.csv"]) }
            fake.on("/tasks/7/comments") { $0.method == "POST" ? .json(["ok": true]) : .json(["comments": []]) }
        }
        /// As it was at this moment, for a new start.
        init(_ old: Phone, _ folder: URL) {
            (self.folder, to, wanted, alive, discarded, held, before, story) = (folder, old.to, old.wanted, old.alive, old.discarded, old.held, old.posts, old.story)
            hub = old.hub
            fake.on("/voice/transcribe") { [hears] _ in
                guard let text = hears.value else { throw HubError.noAnswer }
                return .json(["text": text])
            }
            fake.on("/owner/send") { _ in .json(["ok": true, "status": "delivered"]) }
            fake.on("/attachments") { _ in .json(["ok": true, "name": "rain.csv"]) }
            fake.on("/tasks/7/comments") { $0.method == "POST" ? .json(["ok": true]) : .json(["comments": []]) }
        }
        static func open(_ fake: Fake, _ folder: URL) -> Hub {
            let hub = BuzzKitTests.hub(fake, folder: folder)
            hub.dictation.recorder = SavedSound()
            hub.dictation.resume()
            return hub
        }
        func restart() { hub = Phone.open(fake, folder) }

        /// What the hub got: each message once, by its client id.
        var posts: [(id: String, to: String, text: String)] {
            var all = before
            for request in fake.requests("/owner/send") + fake.requests("/tasks/7/comments") where request.method == "POST" {
                let body = request.json, id = body["client_id"] as? String ?? "?"
                guard !all.contains(where: { $0.id == id }) else { continue }
                all.append((id, "#\(body["reply_to"] as? Int ?? 0)/\(body["to"] as? String ?? "-")", (body["body"] ?? body["content"]) as? String ?? ""))
            }
            return all
        }
        func name(_ r: Receiver) -> String {
            if case .answer(_, let message) = to { return "#\(message)/-" }
            return "#\(r.quote?.id ?? 0)/\(r.readers?.rawValue ?? "-")"
        }
        func settle() async {
            await hub.dictation.finish()
            await hub.outbox.finishSending()
        }
        /// The owner sends all that is left, one after the other.
        func sendTheRest() async throws {
            for _ in 0..<12 {
                tell("round")
                hub.dictation.wake() // as when the connection is there again
                hub.outbox.wake()
                for recording in hub.dictation.failed(for: to) {
                    // The app ended before the microphone opened: nothing was said.
                    if recording.problem?.contains("no longer") == true { hub.dictation.delete(recording) } else { hub.dictation.tryAgain(recording) }
                }
                await settle()
                // A comment with files only is refused; they are of no interest here.
                if hub.drafts[to].hasText || (!hub.drafts[to].isBlank && to != .task(7)) { try hub.send(to) } else if hub.drafts[to] != Draft() { hub.drafts[to] = Draft() }
                for item in hub.outbox.items where item.needsOwner { hub.outbox.sendAgain(item.id) }
                await settle()
                for item in hub.outbox.items where item.isSetAside && hub.recording(of: item) == nil && hub.obstacle(to: item) == nil { await hub.takeBack(item, intoDraft: true) }
                hub.outbox.settle(Set(hub.outbox.items.map(\.id)))
                if hub.outbox.items.isEmpty, hub.drafts[to] == Draft(), hub.dictation.recordings.isEmpty { return }
            }
            let rest = hub.outbox.items.map { "\($0.text) \($0.state)" } + [hub.drafts[to].text] + hub.dictation.recordings.map { "\($0.state) \($0.problem ?? "")" }
            Issue.record("something does not go out: \(rest)")
        }
        func check(most: Int, _ what: String) {
            let posts = posts
            for post in posts { for word in wanted.keys where post.text.contains(word) {
                if !wanted[word]!.contains(post.to) { Issue.record("\(what): \(word) went to \(post.to), not \(wanted[word]!)") }
                if discarded.contains(word) { Issue.record("\(what): \(word) was discarded, and went out") }
            } }
            for word in alive.subtracting(discarded) {
                let count = posts.filter { $0.text.contains(word) }.count
                if count < 1 || count > most { Issue.record("\(what): \(word) was posted \(count) times; \(posts.map { "\($0.to) \($0.text)" })\n\(story.joined(separator: "\n"))") }
            }
        }
    }
    /// Linux waits for the disk at each write, and here are many.
    static func fastFolder() -> URL {
        let memory = URL(filePath: "/dev/shm", directoryHint: .isDirectory), name = "buzzkit-\(UUID().uuidString)"
        return FileManager.default.isWritableFile(atPath: memory.path) ? memory.appending(path: name, directoryHint: .isDirectory) : temporaryFolder()
    }
    /// The state is saved beside the main thread: a late one would make its folder again.
    static func lastSaves() async { try? await Task.sleep(for: .milliseconds(300)) }
    final class Box<Value>: @unchecked Sendable { var value: Value; init(_ value: Value) { self.value = value } }

    private func ask(_ hub: Hub, _ isOpen: Bool) {
        let asked = Message(id: 9, from: "stoat", "Dusk too?")
        hub.take(Snapshot(agents: [Agent(id: "stoat")], questions: isOpen ? [Question(agent: "stoat", text: "Dusk too?", message: asked, taskIDs: [], listed: 7)] : []))
    }

    private func walk(_ one: Case, _ phone: Phone) async throws {
        let to = phone.to, first = phone.name(one.first), picked = phone.name(one.picked)
        if one.place != .task, one.place != .chat { ask(phone.hub, true) }
        // The first text: typed and spoken.
        (phone.wanted["typed1"], phone.wanted["said1"]) = ([first, picked], [first, picked])
        phone.hub.drafts[to] = Draft(one.typed ? "typed1" : "", replyTo: one.first.quote, readers: one.first.readers)
        if one.typed { phone.alive.insert("typed1") }
        phone.hears.value = one.words == .onTime || one.words == .sending ? "said1" : nil
        await phone.hub.dictation.start(for: to)
        phone.alive.insert("said1")
        /// Here the app may end, too.
        func step(_ what: String) { phone.tell(what); Storage.changed?() }
        func pick() {
            if one.way.deletes {
                phone.alive.remove("typed1")
                phone.hub.drafts[to].text = ""
                phone.discarded.insert("typed1")
                if one.isCut { phone.wanted["said1"] = [first] }
            }
            if one.picked != one.first {
                var draft = phone.hub.drafts[to]
                (draft.replyTo, draft.readers) = (one.picked.quote, one.picked.readers)
                phone.hub.drafts[to] = draft
            }
            (phone.wanted["typed1"], phone.wanted["said1"]) = ([picked], [one.isCut ? first : picked])
            step("picked")
        }
        step("speaks")
        if !one.way.isLate { pick() }
        var item: OutgoingItem?
        if one.way == .deletedBesideAFile { try await phone.hub.attach(Data("rain".utf8), name: "rain.csv", to: to) }
        // No wait between these two: the words are still on the wire.
        if one.way.isLate || one.words != .sending { phone.hub.dictation.stop() }
        if one.way.isLate { pick() }
        if one.words == .sending {
            // Refused when the field is empty, and the words belong to someone else.
            item = try? phone.hub.send(to) // the words come when this waits for the first time
        } else {
            await phone.hub.dictation.finish()
            if !phone.hub.drafts[to].isBlank { _ = try? phone.hub.send(to) } // what is there by now
            if one.words != .onTime { await phone.hub.outbox.finishSending() }
        }
        step("sent")
        // The owner goes on with the next text.
        if one.next.hasText { phone.wanted["typed2"] = [phone.name(Receiver(to, one.next))] }
        phone.hub.drafts[to] = one.next
        if one.next.hasText { phone.alive.insert("typed2") }
        if one.place == .answerClosed { ask(phone.hub, false) }
        switch one.words {
        case .onTime, .sending: break
        case .late: phone.hears.value = "said1"; phone.hub.dictation.wake()
        case .restart: phone.restart(); phone.hears.value = "said1"; phone.hub.dictation.wake()
        case .byHand:
            phone.hears.value = "said1"
            if let failed = phone.hub.dictation.failed(for: to).first { phone.hub.dictation.tryAgain(failed) }
            if !phone.hub.drafts[to].isBlank || phone.hub.dictation.isBusy(for: to) { item = try phone.hub.send(to) }
        }
        if let item, item.state == .writingDown, one.action != .send {
            let words = Set(phone.wanted.keys.filter { item.text.contains($0) } + ["said1"])
            if one.action == .discard { phone.alive.subtract(words) }
            phone.held = ["?"] // from its first change on
            let answer = await phone.hub.takeBack(item, intoDraft: one.action == .edit)
            if one.action == .discard, answer == .yes { phone.discarded = words }
            phone.held = []
            phone.tell("\(one.action) gave \(answer)")
        }
        await phone.settle()
    }

    @Test(arguments: Place.allCases, Words.allCases) func everyWay(_ place: Place, _ words: Words) async throws {
        let whole = Self.fastFolder()
        defer { try? FileManager.default.removeItem(at: whole) }
        for one in Self.some(place == .task ? 17 : 5, place, words) {
            let root = whole.appending(path: UUID().uuidString), live = root.appending(path: "live")
            defer { try? FileManager.default.removeItem(at: root) }
            let phone = Phone(live, one.first.destination)
            try await walk(one, phone)
            phone.hears.value = "said1"
            try await phone.sendTheRest()
            phone.check(most: 1, "\(one)")
        }
        await Self.lastSaves()
    }

    /// The same, and the app ends after each single change on the disk.
    @Test(arguments: Place.allCases, Words.allCases) func theAppEndsAnywhere(_ place: Place, _ words: Words) async throws {
        let whole = Self.fastFolder()
        defer { try? FileManager.default.removeItem(at: whole) }
        for one in Self.some(place == .task ? 97 : 17, place, words) {
            let root = whole.appending(path: UUID().uuidString), live = root.appending(path: "live")
            defer { try? FileManager.default.removeItem(at: root) }
            let phone = Phone(live, one.first.destination), ends = Box<[Phone]>([])
            let note: @MainActor @Sendable () -> Void = {
                let copy = root.appending(path: "\(ends.value.count)")
                // The state is saved beside the main thread: a file can go while it
                // is copied. Half a disk would look like a lost text.
                for attempt in 1...100 {
                    do { try FileManager.default.copyItem(at: live, to: copy); break } catch {
                        try? FileManager.default.removeItem(at: copy)
                        if attempt == 100 { Issue.record("the disk of \(one) could not be copied: \(error)"); return }
                    }
                }
                ends.value.append(Phone(phone, copy))
            }
            try await Storage.$changed.withValue({ MainActor.assumeIsolated(note) }) { try await walk(one, phone) }
            for (number, end) in ends.value.enumerated() {
                end.restart()
                end.tell("start")
                end.hears.value = "said1"
                let posted = end.posts.count
                if !end.held.isEmpty {
                    // The owner has taken it back: it does not go out by itself.
                    end.hub.dictation.wake()
                    end.hub.outbox.wake()
                    await end.settle()
                    let new = end.posts.dropFirst(posted).filter { $0.text.contains("said1") }
                    if !new.isEmpty { Issue.record("\(one), end \(number): a text that is taken back went out") }
                }
                try await end.sendTheRest()
                end.check(most: 2, "\(one), end \(number)")
            }
        }
        await Self.lastSaves()
    }
}
