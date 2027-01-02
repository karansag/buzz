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
        let bar: XCUIElement
        if pad {
            // The iPad's list is the sidebar. Its search field is there, but in
            // some starts it is scrolled away; Cmd-K, as the owner uses it,
            // opens it always.
            try await turn(app, wide: true)
            bar = element("supervisor", in: app)
            app.typeKey("k", modifierFlags: .command)
            // A slow iPad loses letters typed before the field is ready.
            XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5), "Cmd-K opened no search field")
        } else {
            bar = element("supervisor", in: app)
            let field = app.searchFields.firstMatch
            if !field.exists { app.swipeDown() }
            XCTAssertTrue(field.waitForExistence(timeout: 5))
            field.tap()
        }
        app.typeText("Seedling")
        XCTAssertTrue(bar.waitForNonExistence(timeout: 5))
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 8) + "Dayb")
        XCTAssertTrue(bar.waitForExistence(timeout: 5))
    }
}
