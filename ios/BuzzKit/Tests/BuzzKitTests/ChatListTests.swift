import Foundation
import Testing
@testable import BuzzKit

private func row(_ name: String, last: Int, match: Int? = nil) -> [String: Any] {
    ["agent": name, "count": 12, "last": message(last, name), "match": match.map { message($0, name) } ?? NSNull(), "matches": match == nil ? 0 : 3]
}

@MainActor @Suite struct ChatListTests {
    @Test func theHubSearches() async {
        let fake = Fake(), one = hub(fake)
        fake.on("/api/chats") { _ in .json(["chats": [row("stoat", last: 9), ["agent": "broken"]]]) }
        await one.chatList.load(one.chatList.request("  ", queensOnly: false))
        #expect(one.chatList.rows == [.init(name: "stoat", count: 12, message: one.chatList.rows![0].message, matches: nil)])
        #expect(one.chatList.rows?[0].message.id == 9 && fake.requests("/api/chats").last?.path == "/api/chats")

        fake.on("/api/chats?") { _ in .json(["chats": [row("stoat", last: 9, match: 4)]]) }
        await one.chatList.load(one.chatList.request("rain & 2+2 #1 ü", queensOnly: true))
        #expect(fake.requests("/api/chats?").last?.path == "/api/chats?q=rain%20%26%202%2B2%20%231%20%C3%BC&queens=true")
        #expect(one.chatList.rows?[0].message.id == 4 && one.chatList.rows?[0].matches == 3)
    }

    @Test func anAnswerToAnOlderTextIsNotShown() async {
        let fake = Fake(), one = hub(fake), list = one.chatList
        fake.on("/api/chats?q=old") { _ in
            // It does not listen to a cancel, like an answer that is already here.
            await Task.detached { try? await Task.sleep(for: .milliseconds(200)) }.value
            return .json(["chats": [row("stoat", last: 1, match: 1)]])
        }
        fake.on("/api/chats?q=new") { _ in .json(["chats": [row("otter", last: 2, match: 2)]]) }
        let old = Task { await list.load(list.request("old", queensOnly: false)) }
        while fake.requests("/api/chats?q=old").isEmpty { await Task.yield() }
        old.cancel()
        await list.load(list.request("new", queensOnly: false))
        await old.value
        #expect(list.rows?.map(\.name) == ["otter"] && list.problem == nil)
    }

    @Test func afterAFailureTheRowsOfTheSameTextStay() async {
        let fake = Fake(), one = hub(fake), list = one.chatList
        fake.on("/api/chats") { _ in .json(["chats": [row("stoat", last: 9)]]) }
        await list.load(list.request("", queensOnly: false))
        fake.on("/api/chats") { _ in throw HubError.noAnswer }
        await list.load(list.request("", queensOnly: false))
        #expect(list.rows?.count == 1 && list.problem == .noAnswer)
        await list.load(list.request("rain", queensOnly: false))
        #expect(list.rows == nil && list.problem == .noAnswer) // no rows of another text
    }

    @Test func excerpts() {
        let long = String(repeating: "dry ", count: 40) + "then **RAIN** fell\n\n" + String(repeating: "dry ", count: 100)
        let cut = Message.excerpt(long, around: ["rain"])
        #expect(cut.hasPrefix("…") && cut.hasSuffix("…") && cut.contains("RAIN") && cut.count == 242)
        #expect(Message.excerpt("one\n  two", around: []) == "one two" && Message.excerpt("", around: ["x"]) == "")
        let text = "Rain, rainfall and RAIN"
        #expect(Message.ranges(of: ["rain", "rainfall"], in: text).map { String(text[$0]) } == ["Rain", "rainfall", "RAIN"])
        #expect(Message.ranges(of: [], in: text).isEmpty)
    }

    @Test func pins() async throws {
        let fake = Fake(), one = hub(fake)
        fake.on("/api/state") { _ in state(messages: [message(1)]) }
        fake.on("/api/messages/1/pin") { _ in .json(["ok": true, "pins": []]) }
        await one.refresh()
        let looks = fake.requests("/api/state").count
        try await one.setPinned(one.snapshot!.messages[0], true)
        #expect(fake.requests("/api/messages/1/pin").map { $0.json["pinned"] as? Bool } == [true] && fake.requests("/api/state").count > looks)
        fake.on("/api/messages/1/pin") { _ in .json(["detail": ["error": "no message 1"]], status: 404) }
        await #expect(throws: HubError.self) { try await one.setPinned(one.snapshot!.messages[0], false) }

        var data = Snapshot(agents: [], messages: [])
        data.pins = [Message(id: 5, from: "stoat", "a"), Message(id: 4, from: "owner", to: "stoat", "b"), Message(id: 3, from: "stoat", to: "otter", "c")]
        let shown = Hub.preview(data)
        #expect(shown.pins(with: "stoat").map(\.id) == [5, 4] && shown.pins(with: "otter").isEmpty && shown.isPinned(data.pins[2]))
        #expect(data.pins.map(\.page) == ["stoat", "stoat", "otter"])
    }
}
