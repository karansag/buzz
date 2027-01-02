import XCTest

/// The supervisor above the agent list, and the queens' rows in their colour.
final class SupervisorTests: XCTestCase {
    @MainActor
    func testSupervisorStaysOnTop() async throws {
        let pad = isPad
        let app = launch(pad ? "overview" : "agents")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        if pad { try await turn(app, wide: true) }
        let bar = element("supervisor", in: app)
        XCTAssertTrue(bar.label.contains("Supervisor") && bar.label.contains("Daybreak"), bar.label)
        // The row is only what is seen, not the room behind the title bar.
        let title = app.navigationBars.firstMatch
        if title.exists { XCTAssertGreaterThanOrEqual(bar.frame.minY, title.frame.maxY - 1, "row \(bar.frame) under the title \(title.frame)") }
        // A queen keeps her crown, for VoiceOver too.
        XCTAssertTrue(element("agent-Dewdrop", in: app).label.contains("Team queen"))

        // It stays above the list while the list scrolls. The picture comes after
        // the scroll: no row may show through behind the title.
        let top = bar.frame.minY
        // On the iPad the middle of the window is the page: swipe the side list itself.
        if pad { element("agent-Dewdrop", in: app).swipeUp() } else { app.swipeUp() }
        // It may move up (the search field goes away when the list scrolls),
        // never down, and stays under the title bar.
        XCTAssertLessThanOrEqual(bar.frame.minY, top + 1, "the supervisor row moved down: \(bar.frame), top was \(top)")
        if title.exists { XCTAssertGreaterThanOrEqual(bar.frame.minY, title.frame.maxY - 1, "row \(bar.frame) under the title \(title.frame)") }
        ready(bar, "the supervisor row after scrolling")
        if pad { picture("pad-supervisor") } else { picture("phone-supervisor") }

        // A tap opens its chat; beside the list it is chosen.
        bar.tap()
        element("chat-title-Daybreak", in: app)
        if pad { XCTAssertTrue(bar.isSelected, "The supervisor is not marked as chosen") }
    }

    /// The search hides the row when the supervisor does not match.
    @MainActor
    func testSearchHidesTheSupervisor() async throws {
        let pad = isPad
        let app = launch(pad ? "overview" : "agents")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        if pad { try await turn(app, wide: true) }
        let bar = element("supervisor", in: app)
        // The owner uses no keyboard with the iPad: a tap into the list's own
        // field is the way in, on both. In some starts the list has scrolled
        // it away; pulling the list down shows it.
        let field = app.searchFields.matching(NSPredicate(format: "placeholderValue == 'Agent or team'")).firstMatch
        if !(field.exists && field.isHittable) {
            if pad { element("agent-Dewdrop", in: app).swipeDown() } else { app.swipeDown() }
        }
        XCTAssertTrue(field.waitForExistence(timeout: 5), "no 'Agent or team' field")
        type("Seedling", into: field, in: app)
        // type() taps and types; the cursor must be in this field.
        let cursor = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
        XCTAssertEqual(XCTWaiter().wait(for: [cursor], timeout: 5), .completed, "the tap gave the field no cursor")
        XCTAssertTrue(bar.waitForNonExistence(timeout: 5))
        if pad { picture("pad-side-search") }
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 8) + "Dayb")
        XCTAssertTrue(bar.waitForExistence(timeout: 5))
    }
}
