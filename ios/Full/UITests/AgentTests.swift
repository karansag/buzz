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
        // The screen's last line stays above the bar, not covered by the field.
        // Its text, not the scroll view: that one may go on behind the bar.
        let screen = element("screen-text", in: app)
        let lines = screen.staticTexts.firstMatch
        let keys = element("key-Escape", in: app)
        func screenIsSeen(_ when: String) {
            XCTAssertTrue(lines.waitForExistence(timeout: 5), "no screen text \(when)")
            // Right after the start the iPad may still lay out the page: wait, do not look once.
            let hittable = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: lines)
            XCTAssertEqual(XCTWaiter().wait(for: [hittable], timeout: 10), .completed,
                           "screen text not hittable in 10 s \(when): text \(lines.frame), keys \(keys.frame)")
            XCTAssertLessThanOrEqual(lines.frame.maxY, keys.frame.minY, "last line under the bar \(when)")
            XCTAssertGreaterThan(screen.frame.height, 80, "screen only \(screen.frame.height) high \(when)")
            XCTAssertLessThan(field.frame.height, 80, "field \(field.frame.height) high \(when)")
        }
        screenIsSeen("without the keyboard")
        type("echo \"it's\" -- ok", into: field, in: app)
        XCTAssertEqual(field.value as? String, "echo \"it's\" -- ok")
        XCTAssertTrue(app.keyboards.firstMatch.exists)
        screenIsSeen("with the keyboard")
        if isPad { picture("pad-terminal") } else { picture("phone-terminal") }
    }

    /// What finished since the last visit, and "Seen" clears it. An error goes with "I know".
    @MainActor
    func testOverviewRest() {
        let app = launch("overview")
        defer { app.terminate() }
        let error = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "error-")).firstMatch
        XCTAssertTrue(error.waitForExistence(timeout: 12))
        // As the owner would: scroll the row free of the floating tab bar first,
        // or the swipe starts on the bar. The list has room for it at its end.
        let bar = app.tabBars.firstMatch
        func free() -> Bool { error.isHittable && (!bar.exists || error.frame.maxY <= bar.frame.minY) }
        for _ in 0..<6 where !free() { app.swipeUp() }
        XCTAssertTrue(free(), "the error row \(error.frame) stays under the tab bar \(bar.frame)")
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
