import XCTest

/// The iPad's layout.
final class PadTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        try await MainActor.run { try XCTSkipUnless(isPad, "only on the iPad") }
    }

    @MainActor
    func testListBesideChatAndTask() async throws {
        let app = launch("overview")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("alert-Dewdrop", in: app)
        picture("pad-overview")

        let row = element("agent-Seedling", in: app)
        row.tap()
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
        XCTAssertGreaterThan(task.frame.minX, element("alert-Dewdrop", in: app).frame.minX)
        picture("pad-task")
        element("close-task", in: app).tap()
        XCTAssertTrue(task.waitForNonExistence(timeout: 5))
    }

    @MainActor
    func testTurningKeepsThePlace() async throws {
        let app = launch("light-chat")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        element("chat-title-Dewdrop", in: app)
        element("open-terminal", in: app).tap()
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
        let found = element("agent-Rainfall", in: app)
        XCTAssertFalse(app.descendants(matching: .any)["agent-Dewdrop"].exists)
        found.tap()
        element("chat-title-Rainfall", in: app)
        app.typeKey("1", modifierFlags: .command)
        element("alert-Dewdrop", in: app)
    }
}

/// The iPhone's layout.
final class PhoneTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        try await MainActor.run { try XCTSkipIf(isPad, "only on the iPhone") }
    }

    @MainActor
    func testTabsAndTheirPaths() {
        let app = launch("overview")
        defer { app.terminate() }
        element("alert-Dewdrop", in: app)
        picture("phone-overview")
        app.tabBars.buttons["Agents"].tap()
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
        app.buttons["No answer needed"].firstMatch.tap()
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
        XCTAssertTrue(sent.label.contains("Check the totals"), sent.label)
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
    }
}
