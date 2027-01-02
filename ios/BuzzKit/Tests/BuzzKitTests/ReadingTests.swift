import Foundation
import Testing
@testable import BuzzKit

private func say(_ id: Int, _ name: String = "stoat", rev: Int = 0) -> Message {
    var message = Message(id: id, from: name, "Text \(id)", date: Date(timeIntervalSince1970: Double(id)))
    message.revision = rev
    return message
}

@MainActor @Suite struct Reading {
    let fake = Fake()

    /// The hub's side of the chat: the ids that are there.
    private func serve(_ ids: ClosedRange<Int>) {
        fake.on("/api/agents/stoat/messages") { request in
            let query = URLComponents(string: request.path)!.queryItems!.reduce(into: [:]) { $0[$1.name] = $1.value }
            let before = Int(query["before"] ?? "") ?? .max, limit = Int(query["limit"]!)!
            let found = ids.filter { $0 < before }
            return .json(["messages": found.suffix(limit).reversed().map { message($0) }, "has_more": found.count > limit])
        }
    }

    @Test func aChatByPages() async throws {
        serve(1...150)
        let hub = hub(fake)
        hub.take(Snapshot(messages: [say(149), say(150), say(148, "otter")]))
        let chat = hub.chat(with: "stoat")
        #expect(chat.messages.map(\.id) == [149, 150]) // at once, from the state
        await chat.open()
        #expect(chat.messages.map(\.id) == Array(89...150) && chat.hasOlder)
        await chat.loadOlder(); await chat.loadOlder()
        #expect(chat.messages.map(\.id) == Array(1...150) && !chat.hasOlder)
        await chat.loadOlder()
        #expect(fake.requests("/api/agents").count == 3)
        #expect(fake.requests("/api/agents")[0].path == "/api/agents/stoat/messages?scope=owner&limit=60&before=149")
    }

    @Test func whatIsNewComesWithTheState() async throws {
        serve(1...50)
        let hub = hub(fake), chat = hub.chat(with: "stoat")
        await chat.open()
        #expect(chat.messages.count == 50)
        hub.take(Snapshot(messages: [say(50, rev: 99), say(51, "otter"), say(52)]))
        #expect(chat.messages.map(\.id) == Array(1...50) + [52] && chat.messages[49].revision == 99)
        #expect(fake.requests("/api/agents").count == 1)
        // The state begins far after what is known: no silent hole.
        serve(1...400)
        hub.take(Snapshot(messages: [say(399), say(400)]))
        #expect(chat.messages.map(\.id) == [399, 400] && chat.hasOlder)
        await eventually("filled") { chat.messages.count == 62 }
    }

    @Test func aFailedPageCanBeAskedForAgain() async throws {
        let chat = hub(fake).chat(with: "stoat")
        await chat.open()
        #expect(chat.problem == .noAnswer && chat.hasOlder && !chat.isLoading)
        serve(1...3)
        await chat.loadOlder()
        #expect(chat.problem == nil && chat.messages.count == 3 && !chat.hasOlder)
    }

    private func serveThread(_ count: Int) {
        fake.on("/tasks/7/comments") { request in
            if request.method == "POST" { return .json(["ok": true, "comment": ["id": count], "deliveries": [["recipient": "stoat", "status": "failed"]]], status: 201) }
            let query = URLComponents(string: request.path)!.queryItems!.reduce(into: [:]) { $0[$1.name] = $1.value }
            let limit = Int(query["limit"]!)!, all = Array(1...count)
            let part = if let after = query["after"].flatMap({ Int($0) }) { Array(all.filter { $0 > after }.prefix(limit)) } else { Array(all.filter { $0 < Int(query["before"] ?? "") ?? .max }.suffix(limit)) }
            return .json(["comments": part.map { ["id": $0, "author": "stoat", "body": "C\($0)", "created_at": $0] }, "before": (part.first ?? 1) - 1, "after": part.last.map { count - $0 } ?? 0,
                          "quoted": [["id": 1, "author": "otter", "body": "start"]], "readers": ["assignee": ["stoat"], "nobody": [], "moon": ["x"]]] as [String: Any])
        }
    }

    @Test func aThreadByParts() async throws {
        serveThread(70)
        let hub = hub(fake), thread = hub.thread(of: 7)
        await thread.open()
        #expect(thread.comments.map(\.id) == Array(41...70) && thread.earlier == 40 && thread.readers == [.assignee: ["stoat"], .nobody: []])
        #expect(thread.comment(1)?.text == "start" && thread.comment(50)?.text == "C50" && thread.comment(2) == nil)
        await thread.loadEarlier(); await thread.loadEarlier(); await thread.loadEarlier()
        #expect(thread.comments.map(\.id) == Array(1...70) && thread.earlier == 0)

        func task(_ second: Double) -> Snapshot { Snapshot(tasks: [BuzzTask(id: 7, title: "t", lastComment: Date(timeIntervalSince1970: second))]) }
        let before = fake.requests("/tasks/7").count
        hub.take(task(70)); hub.take(task(70))
        #expect(fake.requests("/tasks/7").count == before)
        serveThread(72)
        hub.take(task(72))
        await eventually("new ones") { thread.comments.count == 72 }
        serveThread(999)
        hub.take(task(999))
        await eventually("a new start") { thread.comments.map(\.id) == Array(970...999) }
        thread.close()
        let count = fake.requests("/tasks/7").count
        hub.take(task(1000))
        try await Task.sleep(for: .milliseconds(30))
        #expect(fake.requests("/tasks/7").count == count)
    }

    /// Also from a hub that sends more than the app asked for.
    @Test func aCommentIsThereOnce() async throws {
        fake.on("/tasks/7/comments") { _ in .json(["comments": [70, 71].map { ["id": $0, "author": "stoat", "body": "C", "created_at": $0] }]) }
        let thread = hub(fake).thread(of: 7)
        await thread.open(); await thread.reload(); await thread.reload()
        #expect(thread.comments.map(\.id) == [70, 71])
    }

    /// A comment that is only known from a quote is not on the screen yet.
    @Test func aCommentFurtherUp() async throws {
        serveThread(70)
        let hub = hub(fake), thread = hub.thread(of: 7)
        await thread.open()
        #expect(await thread.find(50) == true && thread.comments.count == 30)
        #expect(thread.comment(1) != nil)
        #expect(await thread.find(1) == true && thread.comments.first?.id == 1)
        #expect(await thread.find(999) == false)
    }

    @Test func aCommentIsPosted() async throws {
        serveThread(3)
        let hub = hub(fake), thread = hub.thread(of: 7)
        await thread.open()
        hub.drafts[.task(7)] = Draft("Good", replyTo: thread.comments[2].asQuote, readers: .team)
        serveThread(4)
        let item = try hub.send(.task(7))
        #expect(thread.outgoing.map(\.id) == [item.id])
        await eventually("shown") { thread.outgoing.isEmpty && thread.comments.count == 4 }
        let sent = fake.requests("/tasks/7").first { $0.method == "POST" }!.json
        #expect(sent["body"] as? String == "Good" && sent["to"] as? String == "team" && sent["reply_to"] as? Int == 3 && sent["client_id"] as? String == item.id)
        #expect(thread.notice == "Posted, but not delivered to stoat.")
    }

    @Test func aScreenOnlyWhileItIsOpen() async throws {
        fake.on("/api/state") { _ in state() }
        fake.on("/api/peek/stoat") { _ in .json(["text": "\u{1b}[31mred\u{1b}[0m\n\n"]) }
        let hub = hub(fake, .fast), screen = hub.screen(of: "stoat")
        screen.open()
        #expect(fake.requests("/api/peek").isEmpty) // the app is not in front yet
        hub.start()
        await eventually("read twice") { fake.requests("/api/peek").count >= 2 }
        #expect(screen.text?.plain == "red" && screen.date != nil && screen.problem == nil)
        fake.on("/api/peek/stoat") { _ in .json(["text": NSNull(), "error": "no such pane"]) }
        await eventually("problem") { screen.problem == "no such pane" }
        #expect(screen.text?.plain == "red")
        await hub.pause()
        let count = fake.requests("/api/peek").count
        try await Task.sleep(for: .milliseconds(80))
        #expect(fake.requests("/api/peek").count == count)
        hub.start()
        await eventually("goes on") { fake.requests("/api/peek").count > count }
        screen.close()
        await hub.pause()
    }

    /// An iPad that turns: the new view opens it, then the old one closes it.
    @Test func whatTwoViewsShowStaysOpenForTheSecond() async throws {
        fake.on("/api/state") { _ in state() }
        fake.on("/api/peek/stoat") { _ in .json(["text": "red"]) }
        fake.on("/api/agents/stoat/messages") { _ in .json(["messages": [message(1)], "has_more": true]) }
        serveThread(3)
        let hub = hub(fake, .fast), screen = hub.screen(of: "stoat"), chat = hub.chat(with: "stoat"), thread = hub.thread(of: 7)
        for _ in 0..<2 { screen.open(); await chat.open(); await thread.open() }
        screen.close(); chat.close(); thread.close()
        hub.start()
        await eventually("the screen is read") { fake.requests("/api/peek").count >= 2 }
        // A gap in the messages starts the chat anew, and it fills itself.
        let pages = fake.requests("/api/agents/stoat/messages").count, parts = fake.requests("/tasks/7/comments").count
        fake.on("/api/state") { _ in state(etag: "\"2\"", version: "v2", messages: [message(900)], tasks: [["id": 7, "title": "t", "last_comment_at": 99]]) }
        await eventually("the chat fills itself") { fake.requests("/api/agents/stoat/messages").count > pages }
        await eventually("the thread too") { fake.requests("/tasks/7/comments").count > parts }

        screen.close(); chat.close(); thread.close()
        screen.close() // once too often does no harm
        try await Task.sleep(for: .milliseconds(40))
        let count = fake.requests("/api/peek").count
        try await Task.sleep(for: .milliseconds(80))
        #expect(fake.requests("/api/peek").count == count)
        screen.open()
        await eventually("and it opens again") { fake.requests("/api/peek").count > count }
        await hub.pause()
    }

    @Test func aPreviewUsesNoNetwork() async throws {
        let hub = Hub.preview(Snapshot(agents: [Agent(id: "stoat")], messages: [say(1)], tasks: [BuzzTask(id: 7, title: "t")]), unread: ["stoat": 3],
                              comments: [7: [BuzzKit.Comment(id: 1, author: "stoat", "x")]], screens: ["stoat": "hi"],
                              outgoing: [OutgoingItem(to: .agent("stoat"), "wait", state: .refused("no"))], drafts: [.task(7): Draft("half")])
        hub.start(); await hub.refresh(); await hub.chat(with: "stoat").open(); await hub.thread(of: 7).open()
        #expect(hub.connection == .live && hub.chats[0].unread == 3 && hub.chat(with: "stoat").outgoing.count == 1)
        #expect(hub.thread(of: 7).comments.count == 1 && hub.thread(of: 7).problem == nil && hub.screen(of: "stoat").text?.plain == "hi" && hub.drafts[.task(7)].text == "half")
    }
}
