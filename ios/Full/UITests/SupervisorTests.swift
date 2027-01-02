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
        // A queen keeps her crown, for VoiceOver too.
        XCTAssertTrue(element("agent-Dewdrop", in: app).label.contains("Team queen"))
        if pad { picture("pad-supervisor") } else { picture("phone-supervisor") }

        // It stays above the list while the list scrolls.
        let top = bar.frame.minY
        app.swipeUp()
        XCTAssertEqual(bar.frame.minY, top, accuracy: 1)
        XCTAssertTrue(bar.isHittable)

        // A tap opens its chat; beside the list it is chosen.
        bar.tap()
        element("chat-title-Daybreak", in: app)
        if pad { XCTAssertTrue(bar.isSelected, "The supervisor is not marked as chosen") }
    }

    /// The search hides the row when the supervisor does not match.
    @MainActor
    func testSearchHidesTheSupervisor() {
        let app = launch("agents")
        defer { app.terminate() }
        let bar = element("supervisor", in: app)
        let field = app.searchFields.firstMatch
        if !field.exists { app.swipeDown() }
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("Seedling")
        XCTAssertTrue(bar.waitForNonExistence(timeout: 5))
        field.typeText(XCUIKeyboardKey.delete.rawValue + String(repeating: XCUIKeyboardKey.delete.rawValue, count: 7) + "Dayb")
        XCTAssertTrue(bar.waitForExistence(timeout: 5))
    }
}
