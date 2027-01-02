import XCTest

// The supervisor above the agent list, and the queens' rows (#1388).

fileprivate extension XCTestCase {
    @MainActor
    func openSample(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor
    func find(_ id: String, in app: XCUIApplication) -> XCUIElement {
        let item = app.descendants(matching: .any).matching(identifier: id).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 12), "Missing \(id)")
        return item
    }

    @MainActor
    func snap(_ name: String) {
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }
}

final class Supervisor: XCTestCase {
    /// The row stays at the top while the list scrolls, in both orders, and
    /// VoiceOver names it. A queen's row says "queen". A tap opens the chat.
    @MainActor
    func testSupervisorStaysOnTop() {
        for light in [false, true] {
            let app = openSample(light ? "light" : "agents")
            let pin = find("supervisor-pin", in: app)
            XCTAssertTrue(pin.label.contains("Supervisor") && pin.label.contains("Almanac"), pin.label)
            XCTAssertTrue(find("agent-Dewdrop", in: app).label.contains("Team queen"))
            let top = pin.frame.minY
            // The row is only what is seen: it starts under the title bar (on
            // iOS 27 its background once made it start at the top of the screen).
            let title = app.navigationBars.firstMatch
            if title.exists { XCTAssertGreaterThanOrEqual(pin.frame.minY, title.frame.maxY - 1, "row \(pin.frame) under the title \(title.frame)") }
            app.swipeUp()
            app.swipeUp()
            // On iOS 27.3 isHittable says no although a tap works; cause unknown.
            // So check the frame, and tap by place below.
            XCTAssertTrue((44...70).contains(pin.frame.height), "row \(pin.frame)")
            // It may move up (a search field or a large title goes away), never
            // down, and stays under the title bar.
            XCTAssertLessThanOrEqual(pin.frame.minY, top + 1, "the supervisor row moved down: \(pin.frame), top was \(top)")
            if title.exists { XCTAssertGreaterThanOrEqual(pin.frame.minY, title.frame.maxY - 1, "row \(pin.frame) under the title \(title.frame)") }
            snap(light ? "light-supervisor" : "supervisor")
            if !light {
                ready(find("sample-agents", in: app)).tap()
                app.buttons["Recent activity"].firstMatch.tap()
                XCTAssertTrue(pin.waitForExistence(timeout: 5))
                // The middle of the row, as a person taps it: the chat must open.
                pin.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                XCTAssertTrue(pin.waitForNonExistence(timeout: 5))
                XCTAssertTrue(app.staticTexts["Almanac"].firstMatch.waitForExistence(timeout: 5))
            }
            app.terminate()
        }
    }
}

extension Tablet {
    /// Beside the list a tap opens the chat, and the row shows it is chosen.
    @MainActor
    func testSupervisorIsChosen() {
        let app = openSample("agents")
        defer { app.terminate() }
        let pin = find("supervisor-pin", in: app)
        ready(pin).tap()
        XCTAssertTrue(pin.waitForExistence(timeout: 5))
        // The chat beside the list says whether the tap opened it.
        // Its field, not the text "Almanac": the pin holds that text too.
        let field = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == 'composer' AND (label == %@ OR placeholderValue == %@)", "Message Almanac", "Message Almanac")).firstMatch
        let opened = field.waitForExistence(timeout: 20)
        let chosen = NSPredicate(format: "isSelected == true")
        let result = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: chosen, object: pin)], timeout: 20)
        snap("pad-supervisor-chosen")
        XCTAssertTrue(opened, "the supervisor's chat did not open")
        XCTAssertEqual(result, .completed, "the chat opened: \(opened), but the row is not chosen")
    }
}
