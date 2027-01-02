import XCTest

/// Part C: the agent controls, the terminal's field, teams and the rest of the overview.
final class AgentTests: XCTestCase {
    /// Stop asks first, with the hub's words, and Cancel sends nothing.
    @MainActor
    func testStopAsksFirst() {
        let app = launch("chat")
        defer { app.terminate() }
        // A slow iPad simulator shows the menu before it can be hit: wait for that.
        let menu = element("agent-menu", in: app)
        let hittable = expectation(for: NSPredicate(format: "isHittable == true"), evaluatedWith: menu)
        XCTAssertEqual(XCTWaiter.wait(for: [hittable], timeout: 30), .completed, "agent-menu never became hittable")
        menu.tap()
        let stop = app.buttons["Stop…"].firstMatch
        XCTAssertTrue(stop.waitForExistence(timeout: 5))
        stop.tap()
        let question = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Stop Dewdrop on meadow-box?")).firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        if isPad { picture("pad-stop-asks") } else { picture("phone-stop-asks") }
        // iOS 26 shows the dialog as a popover without Cancel: a tap beside it closes it.
        let cancel = app.buttons["Cancel"].firstMatch
        if cancel.exists { cancel.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).tap() }
        XCTAssertTrue(question.waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.alerts.firstMatch.exists)
    }

    /// The field types exactly what was typed: no capitals, no smart quotes.
    @MainActor
    func testTerminalField() {
        let app = launch("terminal")
        defer { app.terminate() }
        element("key-C-c", in: app)
        element("key-Escape", in: app)
        let field = element("terminal-field", in: app)
        type("echo \"it's\" -- ok", into: field, in: app)
        XCTAssertEqual(field.value as? String, "echo \"it's\" -- ok")
        if isPad { picture("pad-terminal") } else { picture("phone-terminal") }
    }

    /// What finished since the last visit, and "Seen" clears it. An error goes with "I know".
    @MainActor
    func testOverviewRest() {
        let app = launch("overview")
        defer { app.terminate() }
        let error = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "error-")).firstMatch
        XCTAssertTrue(error.waitForExistence(timeout: 12))
        error.swipeLeft()
        // No full swipe: the swipe only shows the button.
        let know = app.buttons["I know"].firstMatch
        XCTAssertTrue(know.waitForExistence(timeout: 5), "the swipe did not show I know")
        know.tap()
        XCTAssertTrue(error.waitForNonExistence(timeout: 5))
        let seen = app.buttons["finished-seen"].firstMatch
        for _ in 0..<6 where !seen.isHittable { app.swipeUp() }
        XCTAssertTrue(app.staticTexts["Machines"].exists)
        if isPad { picture("pad-overview-rest") } else { picture("phone-overview-rest") }
        seen.tap()
        XCTAssertTrue(seen.waitForNonExistence(timeout: 5))
    }
}
