import Foundation
import Testing
@testable import BuzzKit

private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
private let chat = Destination.agent("stoat")
private func delivered() -> HubReply { .json(["status": "delivered"]) }

/// Takes uploads as the hub does: the name comes from the bytes.
private func takeUploads(_ fake: Fake) {
    fake.on("/attachments") { request in
        let name = (request.headers["X-Attachment-Filename"] ?? "").removingPercentEncoding ?? ""
        return .json(["ok": true, "name": "h\(request.body?.count ?? 0)" + (AttachedFile.isPicture(request.body ?? Data()) ? ".png" : ".file.\(name)")])
    }
}

@MainActor @Suite struct Attachments {
    let folder = Folder(), fake = Fake()
    private var onDisk: Int { (try? FileManager.default.contentsOfDirectory(atPath: folder.url.appending(path: "files").path).count) ?? 0 }
    private func names(_ path: String = "/owner/send") -> [[String]?] { fake.requests(path).map { $0.json["attachments"] as? [String] } }

    @Test func filesGoFirstAndThenTheText() async throws {
        takeUploads(fake)
        fake.on("/owner/send") { _ in delivered() }
        let hub = hub(fake, .fast, folder: folder.url)
        try await hub.attach(png, name: "a.png", to: chat)
        try await hub.attach(Data("rain".utf8), name: "regen größe.csv", to: chat)
        hub.drafts[chat].text = "See"
        #expect(hub.drafts[chat].attached.map(\.isPicture) == [true, false] && onDisk == 2)
        let item = try hub.send(chat)
        #expect(hub.drafts[chat].isBlank && onDisk == 2)
        await hub.outbox.finishSending()
        #expect(names() == [["h11.png", "h4.file.regen größe.csv"]])
        #expect(fake.requests("/attachments").map(\.body) == [png, Data("rain".utf8)])
        hub.take(Snapshot(messages: [Message(id: 1, from: "owner", to: "stoat", "See", clientID: item.id)]))
        #expect(hub.outbox.items.isEmpty && onDisk == 0)
    }

    @Test func aFileAloneIsAMessageButNoComment() async throws {
        takeUploads(fake)
        fake.on("/owner/send") { _ in delivered() }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true], status: 201) }
        let hub = hub(fake, .fast, folder: folder.url)
        for place in [chat, .task(7)] { try await hub.attach(png, name: "a.png", to: place) }
        try hub.send(chat)
        #expect(throws: Hub.SendProblem.needsText) { try hub.send(.task(7)) }
        hub.drafts[.task(7)].text = "Plate"
        try hub.send(.task(7))
        await hub.outbox.finishSending()
        #expect(names() == [["h11.png"]] && names("/tasks/7/comments") == [["h11.png"]])
    }

    @Test func aMessageWithoutFilesIsAsBefore() async throws {
        fake.on("/owner/send") { _ in delivered() }
        let hub = hub(fake, .fast)
        hub.drafts[chat].text = "Hi"
        try hub.send(chat)
        await hub.outbox.finishSending()
        #expect(fake.requests("/owner/send").allSatisfy { $0.json["attachments"] == nil })
    }

    @Test func aLostAnswerRepeatsTheSameFiles() async throws {
        takeUploads(fake)
        let hub = hub(fake, .fast, folder: folder.url)
        try await hub.attach(png, name: "a.png", to: chat)
        try hub.send(chat)
        await eventually("three attempts") { names().count >= 3 }
        #expect(Set(names()) == [["h11.png"]] && Set(fake.requests("/owner/send").compactMap { $0.json["client_id"] as? String }).count == 1)
        #expect(fake.requests("/attachments").count == 1)
    }

    @Test func theTextWaitsForItsFiles() async throws {
        let hub = hub(fake, .fast, folder: folder.url)
        try await hub.attach(png, name: "a.png", to: chat)
        let item = try hub.send(chat)
        await eventually("tries again") { fake.requests("/attachments").count >= 2 }
        #expect(names().isEmpty)
        await eventually("says which file") { hub.outbox.uploads[item.id] == 0 }
        fake.on("/attachments") { _ in .json(["detail": ["error": "file too large"]], status: 413) }
        await eventually("refused") { hub.outbox.items.first?.state == .refused("a.png: file too large") }
        #expect(names().isEmpty && onDisk == 1)
        #expect(hub.outbox.uploads.isEmpty)
    }

    @Test func anUploadThatTheHubDroppedGoesAgainOnce() async throws {
        takeUploads(fake)
        let fake = fake
        fake.on("/owner/send") { _ in
            fake.requests("/attachments").count < 2 ? .json(["detail": ["error": "unknown attachment", "attachments": ["h11.png"]]], status: 400) : delivered()
        }
        let hub = hub(fake, .still, folder: folder.url)
        try await hub.attach(png, name: "a.png", to: chat)
        try hub.send(chat)
        await hub.outbox.finishSending()
        #expect(hub.outbox.items.map(\.state) == [.sent] && names().count == 2 && fake.requests("/attachments").count == 2)
        // A hub that never keeps them ends it.
        fake.on("/owner/send") { _ in .json(["detail": ["error": "unknown attachment"]], status: 400) }
        try await hub.attach(Data("x".utf8), name: "b.txt", to: .agent("otter"))
        try hub.send(.agent("otter"))
        await hub.outbox.finishSending()
        #expect(hub.outbox.items.last?.state == .refused("unknown attachment") && names().count == 4)
    }

    @Test func aRestartKeepsFilesAndForgetsOnlyOldOnes() async throws {
        do {
            let hub = hub(fake, .still, folder: folder.url)
            try await hub.attach(png, name: "a.png", to: chat)
            try hub.send(chat)
            await hub.outbox.finishSending()
            try await hub.attach(Data("rain".utf8), name: "b.csv", to: .agent("otter"))
        }
        let files = FileStore(Storage(folder: folder.url.appending(path: "files")))
        let stray = FileStore.newID(.now - 90_000), young = FileStore.newID()
        for id in [stray, young] { try files.write(png, id) }
        // One that a draft needs is old, too.
        files.clean(keeping: Set(try FileManager.default.contentsOfDirectory(atPath: folder.url.appending(path: "files").path)), olderThan: -1)
        #expect(onDisk == 4)
        takeUploads(fake)
        fake.on("/owner/send") { _ in delivered() }
        let again = hub(fake, .still, folder: folder.url)
        #expect(onDisk == 3 && files.read(stray) == nil && files.read(young) == png && again.drafts[.agent("otter")].attached.map(\.name) == ["b.csv"])
        again.outbox.wake()
        await again.outbox.finishSending()
        #expect(names().last == ["h11.png"])
    }

    @Test func anUnreadableDraftKeepsEveryFile() async throws {
        let drafts = folder.url.appending(path: "drafts"), files = FileStore(Storage(folder: folder.url.appending(path: "files")))
        try FileManager.default.createDirectory(at: drafts, withIntermediateDirectories: true)
        try Data("{".utf8).write(to: drafts.appending(path: "agent-stoat.json"))
        let old = FileStore.newID(.now - 90_000)
        try files.write(png, old)
        _ = hub(fake, .still, folder: folder.url)
        #expect(files.read(old) == png)
    }

    @Test func takenBackOrDropped() async throws {
        fake.on("/attachments") { _ in .json(["detail": ["error": "no"]], status: 415) }
        let hub = hub(fake, .still, folder: folder.url)
        func refused() async throws -> OutgoingItem {
            try await hub.attach(png, name: "a.png", to: chat)
            let item = try hub.send(chat)
            await hub.outbox.finishSending()
            return item
        }
        #expect(await hub.takeBack(try await refused(), intoDraft: true) == .yes)
        #expect(hub.drafts[chat].attached.count == 1 && hub.drafts[chat].text.isEmpty && onDisk == 1)
        hub.detach(hub.drafts[chat].attached[0], from: chat)
        #expect(hub.drafts[chat].isBlank && onDisk == 0)
        #expect(await hub.takeBack(try await refused(), intoDraft: false) == .yes)
        #expect(onDisk == 0)
    }

    /// Else the text goes without its picture, and that one with the next text.
    @Test func sendWaitsForAFileOnItsWay() async throws {
        takeUploads(fake)
        fake.on("/owner/send") { _ in delivered() }
        let hub = hub(fake, .still, folder: folder.url)
        hub.drafts[chat].text = "See"
        let one = hub.drafts.startAdding(to: chat), two = hub.drafts.startAdding(to: chat)
        #expect(throws: Hub.SendProblem.stillAdding) { try hub.send(chat) }
        try await hub.attach(png, name: "a.png", to: chat, mark: one)
        hub.drafts.endAdding(one, to: chat)
        #expect(throws: Hub.SendProblem.stillAdding) { try hub.send(chat) }
        #expect(hub.drafts[chat].text == "See" && hub.outbox.items.isEmpty)
        // Another chat does not wait.
        hub.drafts[.agent("otter")].text = "Hi"
        try hub.send(.agent("otter"))
        hub.drafts.endAdding(two, to: chat)
        try hub.send(chat)
        await hub.outbox.finishSending()
        #expect(names() == [nil, ["h11.png"]] && hub.drafts.adding.isEmpty)
    }

    /// A photo that hangs in iCloud must not keep the text for ever.
    @Test func aFileThatIsGivenUpStaysOut() async throws {
        fake.on("/owner/send") { _ in delivered() }
        let hub = hub(fake, .still, folder: folder.url)
        hub.drafts[chat].text = "See"
        let late = hub.drafts.startAdding(to: chat)
        hub.drafts.giveUpAdding(to: chat)
        try hub.send(chat)
        // It comes after all, while another one is on its way.
        let next = hub.drafts.startAdding(to: chat)
        try await hub.attach(png, name: "late.png", to: chat, mark: late)
        #expect(hub.drafts[chat].isBlank && onDisk == 0 && hub.drafts.isAdding(next, to: chat))
        try await hub.attach(png, name: "next.png", to: chat, mark: next)
        // The app shows a problem only while the mark counts.
        await #expect(throws: AttachProblem.empty("none.txt")) { try await hub.attach(Data(), name: "none.txt", to: chat, mark: next) }
        #expect(hub.drafts.isAdding(next, to: chat))
        hub.drafts.endAdding(next, to: chat)
        #expect(hub.drafts[chat].attached.map(\.name) == ["next.png"] && hub.drafts.adding.isEmpty)
        await hub.outbox.finishSending()
        #expect(names() == [nil])
    }

    @Test func limits() async throws {
        let hub = hub(fake, .still, folder: folder.url)
        await #expect(throws: AttachProblem.empty("a")) { try await hub.attach(Data(), name: "a", to: chat) }
        await #expect(throws: AttachProblem.tooLarge("b")) { try await hub.attach(Data(count: AttachedFile.mostBytes + 1), name: "b", to: chat) }
        for i in 0..<10 { try await hub.attach(png, name: "\(i)", to: chat) }
        await #expect(throws: AttachProblem.tooMany) { try await hub.attach(png, name: "c", to: chat) }
        #expect(onDisk == 10)
    }

    @Test func seeThem() async throws {
        let picture = HubFile("ab.png"), file = HubFile("ab.file.rain.csv")
        #expect(picture.isPicture && picture.fileName == "Image.png" && !file.isPicture && file.label == "rain.csv" && file.fileName == "rain.csv")
        #expect(HubFile("ab.file.page.HTML").fileName == "page.HTML.txt" && HubFile("ab.file.html").fileName == "html.txt" && HubFile("ab.file.a.svg").fileName == "a.svg.txt")
        fake.on("/attachments/") { request in HubReply(status: 200, body: Data(request.path.utf8)) }
        let hub = hub(fake)
        #expect(try await hub.data(of: picture, small: true) == Data("/attachments/ab.png/thumb".utf8))
        #expect(try await hub.data(of: file, small: true) == Data("/attachments/ab.file.rain.csv".utf8))
        fake.on("/attachments/") { _ in .json(["detail": ["error": "unknown attachment"]], status: 404) }
        await #expect(throws: HubError.self) { try await hub.data(of: picture) }
    }
}
