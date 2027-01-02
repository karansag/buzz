import XCTest

/// The iPad's layout.
final class PadTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        let pad = await isPad
        try XCTSkipUnless(pad, "only on the iPad")
    }

    @MainActor
    func testListBesideChatAndTask() async throws {
        let app = launch("overview")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("alert-Dewdrop", in: app)
        picture("pad-overview")

        let row = element("agent-Seedling", in: app)
        ready(row).tap()
        let title = element("chat-title-Seedling", in: app)
        XCTAssertLessThanOrEqual(row.frame.maxX, title.frame.minX)
        element("agent-Dewdrop", in: app).tap()
        let message = element("message-34", in: app)
        XCTAssertLessThanOrEqual(row.frame.maxX, message.frame.minX)
        picture("pad-chat")

        // A task opens beside the page, and the page stays.
        element("page-overview", in: app).tap()
        element("open-task-42", in: app).tap()
        let task = element("task-panel-42", in: app)
        XCTAssertTrue(element("alert-Dewdrop", in: app).isHittable)
        XCTAssertGreaterThan(task.frame.minX, element("question-34", in: app).frame.minX)
        picture("pad-task")
        element("close-task", in: app).tap()
        XCTAssertTrue(task.waitForNonExistence(timeout: 5))
    }

    /// Without the terminal on top: this tells which of the two is slow after a turn.
    @MainActor
    func testTurningTheChat() async throws {
        let app = launch("light-chat")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("message-34", in: app)
        try await turn(app, wide: false)
        element("message-34", in: app)
    }

    @MainActor
    func testTurningKeepsThePlace() async throws {
        let app = launch("light-chat")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("chat-title-Dewdrop", in: app)
        ready(element("open-terminal", in: app)).tap()
        element("sample-screen", in: app)
        try await turn(app, wide: false)
        element("sample-screen", in: app)
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        element("message-34", in: app)
        picture("pad-portrait")
    }

    @MainActor
    func testKeys() async throws {
        let app = launch("overview")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("alert-Dewdrop", in: app)
        app.typeKey("k", modifierFlags: .command)
        app.typeText("rain")
        XCTAssertTrue(app.descendants(matching: .any)["agent-Dewdrop"].waitForNonExistence(timeout: 12))
        let found = element("agent-Rainfall", in: app)
        ready(found).tap()
        element("chat-title-Rainfall", in: app)
        app.typeKey("1", modifierFlags: .command)
        element("alert-Dewdrop", in: app)
    }
}

/// The iPhone's layout.
final class PhoneTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        let pad = await isPad
        try XCTSkipIf(pad, "only on the iPhone")
    }

    @MainActor
    func testLargestText() {
        let agents = launch("agents", "-largest-text")
        element("agent-Dewdrop", in: agents)
        picture("phone-large-agents")
        agents.terminate()

        let chats = launch("chats", "-largest-text")
        // At the largest size the pins and earlier chats can fill the screen.
        element("pin-90", in: chats)
        let dewdrop = chats.descendants(matching: .any).matching(identifier: "chat-Dewdrop").firstMatch
        for _ in 0..<10 {
            if dewdrop.exists && dewdrop.isHittable { break }
            let start = chats.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72))
            let end = start.withOffset(CGVector(dx: 0, dy: -250))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        ready(dewdrop, "Dewdrop chat at the largest text size")
        picture("phone-large-chats")
        chats.terminate()

        let terminal = launch("terminal", "-largest-text")
        defer { terminal.terminate() }
        let key = element("key-C-c", in: terminal)
        XCTAssertGreaterThanOrEqual(key.frame.height, 44)
        XCTAssertGreaterThanOrEqual(key.frame.width, 44)
        element("terminal-field", in: terminal)
        picture("phone-large-terminal")
    }

    /// The bar of tabs floats over the list. The last row must come out from under it.
    @MainActor
    func testLastRowAboveTheTabs() {
        let app = launch("overview")
        defer { app.terminate() }
        element("alert-Dewdrop", in: app)
        for _ in 0..<5 { app.swipeUp() }
        let bar = app.tabBars.firstMatch
        guard let row = app.cells.allElementsBoundByIndex.last else { return XCTFail("No rows") }
        XCTAssertGreaterThan(row.frame.maxY, app.frame.midY, "The list is too short to tell")
        XCTAssertLessThanOrEqual(row.frame.maxY, bar.frame.minY, "places: row \(row.frame), bar \(bar.frame)")
        picture("phone-overview-end")
    }

    @MainActor
    func testTabsAndTheirPaths() {
        let app = launch("overview")
        defer { app.terminate() }
        element("alert-Dewdrop", in: app)
        picture("phone-overview")
        ready(app.tabBars.buttons["Agents"]).tap()
        let row = element("agent-Dewdrop", in: app)
        picture("phone-agents")
        row.tap()
        element("message-34", in: app)
        picture("phone-chat")
        // Each tab keeps its own path.
        app.tabBars.buttons["Overview"].tap()
        element("open-task-42", in: app).tap()
        element("task-panel-42", in: app)
        element("close-task", in: app).tap()
        app.tabBars.buttons["Agents"].tap()
        element("chat-title-Dewdrop", in: app).tap()
        element("close-details", in: app)
        picture("phone-details")
    }
}

/// The same on both.
final class SharedTests: XCTestCase {
    /// The arrow beside a team's name folds its agents away, and brings them back.
    @MainActor
    func testFoldATeam() async throws {
        let app = launch("overview")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        if isPad { try await turn(app, wide: true) } else { app.tabBars.buttons["Agents"].tap() }
        // On the iPad the overview beside the list names the team, too.
        func found() -> XCUIElement? {
            app.staticTexts.matching(identifier: "Illustrations").allElementsBoundByIndex.first { $0.frame.minX < 100 }
        }
        func team() throws -> XCUIElement { try XCTUnwrap(found(), "No team in the list") }
        // Wait for the name in the list, not the one in the iPad's overview.
        // No XCTUnwrap here: it is red at the first early look.
        for _ in 0..<12 where found() == nil { try await Task.sleep(for: .seconds(1)) }
        // The team comes first: it can stand low, and its agents below the
        // part of the list that is drawn, so they are not in the tree yet.
        for _ in 0..<4 where try team().frame.maxY > app.frame.maxY - 120 {
            let start = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 150, dy: app.frame.height * 0.7))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -250)))
        }
        let agent = app.descendants(matching: .any).matching(identifier: "agent-Wisp").firstMatch
        // Missing with its team in view is a real fault; stop before any tap,
        // as the arrow's place comes from the agent's frame.
        guard agent.waitForExistence(timeout: 12) else {
            let place = try team().frame
            return XCTFail("Missing agent-Wisp under its team \(place), screen \(app.frame)")
        }
        let edge = agent.frame.maxX
        XCTAssertGreaterThan(agent.frame.minY, try team().frame.minY, "agent-Wisp \(agent.frame) is not under its team")
        // The list may move when it gets shorter.
        func tapArrow() throws -> String {
            let name = try team(), frame = name.frame
            name.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: edge - 22 - frame.minX, dy: frame.height / 2)).tap()
            return "team \(frame), the list ends at \(edge), screen \(app.frame)"
        }
        let places = try tapArrow()
        XCTAssertTrue(agent.waitForNonExistence(timeout: 12), "The team stays open. \(places)")
        _ = try tapArrow()
        element("agent-Wisp", in: app)
    }

    @MainActor
    func testAnswer() {
        let app = launch("exercise")
        defer { app.terminate() }
        element("question-34", in: app)
        type("Include dusk", into: element("composer", in: app), in: app)
        element("send", in: app).tap()
        element("overview-empty", in: app)
    }

    @MainActor
    func testCloseWithoutAnswer() {
        let app = launch("exercise")
        defer { app.terminate() }
        element("question-34", in: app)
        ready(app.buttons["No answer needed"].firstMatch).tap()
        element("overview-empty", in: app)
    }

    /// The first answer of the hub gets lost. Only a second try with the same
    /// id and text brings message 35.
    @MainActor
    func testSendThroughALostAnswer() {
        let app = launch("exercise-chat")
        defer { app.terminate() }
        element("message-34", in: app)
        type("Check the totals", into: element("composer", in: app), in: app)
        element("send", in: app).tap()
        let sent = element("message-35", in: app)
        XCTAssertTrue(sent.staticTexts["Check the totals"].exists)
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
        checkNoGap(from: "message-34", to: "message-35", in: app)
    }
}
