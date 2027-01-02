import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct TypingIntoATerminal {
    let fake = Fake()

    init() {
        fake.on("/api/state") { _ in
            state(agents: [agent("stoat").merging(["control_keys": [["key": "C-c", "label": "Ctrl+C", "title": "interrupt"],
                                                                    ["key": "Escape", "label": "Esc", "title": "cancel"]]]) { _, new in new },
                           agent("moss", alive: false)])
        }
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": true, "user_id": "stoat"]) }
    }

    /// A hub in front, with an answer.
    private func live() async -> Hub {
        let hub = hub(fake)
        hub.start()
        await eventually("live") { hub.connection == .live }
        return hub
    }

    private func typed() -> [[String: Any]] { fake.requests("/agents/stoat/terminal").map(\.json) }

    @Test func aLineIsTypedOnceAndCleared() async {
        let hub = await live()
        let input = hub.terminal(of: "stoat")
        input.line = "/model sonnet"
        #expect(await input.sendLine())
        #expect(typed().map { $0["text"] as? String } == ["/model sonnet"])
        #expect(input.line.isEmpty && input.problem == nil)
        #expect(hub.terminal(of: "stoat") === input)
        #expect(hub.drafts[.agent("stoat")].text.isEmpty) // never the chat's draft
        await hub.pause()
    }

    @Test func aLostAnswerIsNeverSentAgain() async throws {
        let hub = await live()
        fake.on("/agents/stoat/terminal") { _ in throw URLError(.timedOut) }
        let input = hub.terminal(of: "stoat")
        input.line = "git status"
        #expect(await input.sendLine() == false)
        #expect(input.problem == "The line may have been typed: not confirmed. Check the screen first.")
        #expect(input.line == "git status") // kept to look at, not sent
        try await Task.sleep(for: .milliseconds(100))
        #expect(typed().count == 1)
        fake.on("/agents/stoat/terminal") { _ in .json(["detail": ["error": "could not type into the pane", "status": "unknown"]], status: 502) }
        #expect(await input.press(TerminalInput.menuKeys[0]) == false)
        #expect(input.problem?.hasSuffix("Check the screen first.") == true)
        fake.on("/agents/stoat/terminal") { _ in .json(["detail": ["error": "unknown key F13"]], status: 422) }
        #expect(await input.press(TerminalInput.menuKeys[0]) == false)
        #expect(input.problem == "Not typed: unknown key F13")
        await hub.pause()
    }

    @Test func nothingGoesOutInTheBack() async {
        let hub = await live()
        await hub.pause()
        let input = hub.terminal(of: "stoat")
        input.line = "yes"
        #expect(await input.sendLine() == false)
        #expect(await input.press(TerminalInput.answerKeys[0]) == false)
        #expect(input.problem == "Buzz is in the back. Nothing is typed.")
        #expect(typed().isEmpty && input.line == "yes")
    }

    @Test func nothingGoesOutWhileTheHubIsAway() async {
        let hub = await live()
        fake.on("/api/state") { _ in throw URLError(.networkConnectionLost) }
        await hub.refresh()
        let input = hub.terminal(of: "stoat")
        input.line = "yes"
        #expect(await input.sendLine() == false)
        #expect(input.problem == "The hub is not connected. Nothing is typed.")
        #expect(typed().isEmpty)
        await hub.pause()
    }

    @Test func nothingForAStoppedAgentOrAnEmptyLine() async {
        let hub = await live()
        let moss = hub.terminal(of: "moss")
        moss.line = "hello"
        #expect(await moss.sendLine() == false && moss.problem == "The agent is not running.")
        let stoat = hub.terminal(of: "stoat")
        stoat.line = "  \n"
        #expect(await stoat.sendLine() == false)
        stoat.line = String(repeating: "x", count: TerminalInput.lineLimit + 1)
        #expect(await stoat.sendLine() == false && stoat.problem?.hasPrefix("The line is too long") == true)
        #expect(fake.requests("/agents").isEmpty)
        await hub.pause()
    }

    @Test func whatIsTypedMeanwhileStays() async throws {
        let hub = await live()
        let input = hub.terminal(of: "stoat")
        fake.on("/agents/stoat/terminal") { _ in
            try await Task.sleep(for: .milliseconds(100))
            return .json(["ok": true, "user_id": "stoat"])
        }
        input.line = "make test"
        async let sent = input.sendLine()
        try await Task.sleep(for: .milliseconds(30))
        input.line += "l"
        #expect(await input.sendLine() == false) // the first is on its way
        #expect(await sent)
        #expect(input.line == "l")
        // The owner changed the front meanwhile: the line stays as it is.
        input.line = "make test"
        async let again = input.sendLine()
        try await Task.sleep(for: .milliseconds(30))
        input.line = "make check"
        #expect(await again)
        #expect(input.line == "make check")
        #expect(typed().map { $0["text"] as? String } == ["make test", "make test"])
        await hub.pause()
    }

    @Test func inLowDataTheScreenIsReadAfterTyping() async throws {
        fake.on("/api/peek/stoat") { _ in .json(["text": "$ ls"]) }
        let hub = await live()
        hub.lowData = true
        let screen = hub.screen(of: "stoat")
        screen.open()
        await eventually("first look") { fake.requests("/api/peek").count == 1 }
        let input = hub.terminal(of: "stoat")
        input.screenDelay = .milliseconds(20)
        func reads() -> Int { fake.requests("/api/peek").count }
        // A line and a key: one more read each, after the answer.
        input.line = "ls"
        #expect(await input.sendLine())
        #expect(!input.isBusy)
        await eventually("after the line") { reads() == 2 }
        #expect(await input.press(TerminalInput.menuKeys[0]))
        await eventually("after the key") { reads() == 3 }
        // An unclear answer: the screen says what went.
        fake.on("/agents/stoat/terminal") { _ in throw URLError(.networkConnectionLost) }
        input.line = "pwd"
        #expect(await input.sendLine() == false)
        await eventually("after an unclear answer") { reads() == 4 }
        // A refusal: nothing went, so no read.
        fake.on("/agents/stoat/terminal") { _ in .json(["detail": "no pane"], status: 400) }
        #expect(await input.sendLine() == false)
        try await Task.sleep(for: .milliseconds(150))
        #expect(reads() == 4)
        // Without low data the screen reads by itself: none extra. The screen
        // stays open, and its own reads are far apart (Timing.still).
        hub.lowData = false
        try await Task.sleep(for: .milliseconds(150))
        let before = reads()
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": true, "user_id": "stoat"]) }
        #expect(await input.sendLine())
        try await Task.sleep(for: .milliseconds(150))
        #expect(reads() == before)
        screen.close()
        #expect(typed().compactMap { $0["text"] as? String } == ["ls", "pwd", "pwd", "pwd"])
        await hub.pause()
    }

    @Test func theLineIsGoneWhenTheLastViewCloses() async {
        let hub = await live()
        let input = hub.terminal(of: "stoat")
        input.open()
        input.open() // a second window on the same agent
        input.line = "hunter2"
        input.close()
        #expect(input.line == "hunter2")
        input.close()
        #expect(input.line.isEmpty && input.problem == nil)
        input.close() // one close too many changes nothing
        input.open()
        input.line = "x"
        input.close()
        #expect(input.line.isEmpty && typed().isEmpty)
        await hub.pause()
    }

    @Test func aPreviewShowsTheFieldInUse() {
        let preview = Hub.preview(Snapshot(agents: [Agent(id: "stoat")]))
        #expect(preview.terminal(of: "stoat").whyNot == nil)
    }

    @Test func theKeysOfTheHarness() async {
        let hub = await live()
        let keys = hub.terminal(of: "stoat").keys
        #expect(keys.prefix(5).map(\.key) == ["Escape", "Up", "Down", "Enter", "Tab"])
        #expect(keys.filter(\.isHarnessKey).map(\.label) == ["Ctrl+C"]) // Escape is a menu key already
        #expect(keys.count == 5 + 12 + 1)
        await hub.pause()
    }

    @Test func ctrlCWaitsBetweenPresses() async throws {
        let hub = await live()
        let input = hub.terminal(of: "stoat")
        input.coolDown = .milliseconds(200)
        let interrupt = try #require(input.keys.first { $0.key == "C-c" })
        #expect(await input.press(interrupt))
        #expect(input.isCoolingDown && input.lastSent == "Ctrl+C")
        #expect(await input.press(interrupt) == false)
        #expect(await input.press(TerminalInput.answerKeys[10])) // other keys go
        await eventually("the lock ends") { !input.isCoolingDown }
        #expect(await input.press(interrupt))
        #expect(typed().map { $0["key"] as? String } == ["C-c", "y", "C-c"])
        await hub.pause()
    }

    @Test func oneAtATime() async throws {
        let hub = await live()
        fake.on("/agents/stoat/terminal") { _ in
            try await Task.sleep(for: .milliseconds(100))
            return .json(["ok": true])
        }
        let input = hub.terminal(of: "stoat")
        input.line = "first"
        async let first = input.sendLine()
        try await Task.sleep(for: .milliseconds(20))
        #expect(input.isBusy)
        #expect(await input.press(TerminalInput.menuKeys[3]) == false)
        #expect(await first)
        #expect(typed().count == 1)
        await hub.pause()
    }
}
