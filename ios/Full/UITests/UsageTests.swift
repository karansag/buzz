import XCTest

final class UsageTests: XCTestCase {
    @MainActor func testAudioCompletes() throws {
        try XCTSkipIf(isPad, "one playback check on the phone")
        let app = launch("audio")
        defer { app.terminate() }
        ready(app.tabBars.buttons["More"]).tap()
        XCTAssertTrue(app.staticTexts["Both parts finished"].waitForExistence(timeout: 15))
    }

    @MainActor func testUsageAndSettings() throws {
        try XCTSkipIf(isPad, "the phone's More tab")
        let app = launch("website-settings")
        defer { app.terminate() }
        ready(app.tabBars.buttons["More"]).tap()
        XCTAssertTrue(app.staticTexts["Weekly usage"].waitForExistence(timeout: 8))
        pickUsage(in: app)
        picture("phone-more")
        checkWebsite(in: app)
        try checkLowData(in: app)
        app.buttons["Done"].tap()
        let page = app.staticTexts["sample-connect"]
        XCTAssertTrue(page.waitForNonExistence(timeout: 8))
        element("settings", in: app).tap()
        XCTAssertTrue(page.waitForExistence(timeout: 12))
        element("low-data", in: app)
    }

    @MainActor func testSidebarUsageAndSettings() async throws {
        try XCTSkipUnless(isPad, "the iPad's side list")
        let app = launch("overview")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        try await turn(app, wide: true)
        let overview = element("question-34", in: app)
        let garden = element("web-garden", in: app)
        // On iPadOS 27 the alert link can report the whole window width.
        // Measure Dewdrop’s question text inside the detail column after rotation.
        let deadline = ContinuousClock.now.advanced(by: .seconds(30))
        while true {
            let left = garden.frame, right = overview.frame
            if !left.isEmpty, !right.isEmpty, left.maxX <= right.minX, overview.isHittable { break }
            guard ContinuousClock.now < deadline else {
                XCTFail("Sidebar and overview did not settle side by side. Garden \(left), question \(right)")
                return
            }
            try await Task.sleep(for: .milliseconds(250))
        }
        checkWebsite(in: app)
        XCTAssertTrue(overview.waitForExistence(timeout: 8))

        // Weekly usage is below the agent teams in the sidebar.
        let weekly = app.staticTexts["Weekly usage"]
        let x = (garden.frame.midX - app.frame.minX) / app.frame.width
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.8))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.3))
        for _ in 0..<10 {
            if weekly.exists && weekly.isHittable { break }
            start.press(forDuration: 0.05, thenDragTo: end)
        }
        XCTAssertTrue(weekly.exists)
        XCTAssertTrue(weekly.isHittable)
        XCTAssertLessThanOrEqual(weekly.frame.maxX, overview.frame.minX)
        pickUsage(in: app)
        picture("pad-usage")
        element("settings", in: app).tap()
        try checkLowData(in: app)
    }

    @MainActor private func pickUsage(in app: XCUIApplication) {
        let account = element("usage-openai", in: app)
        if !account.isHittable {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: isPad ? 0.14 : 0.5, dy: 0.75))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -180)))
        }
        ready(account).tap()
        _ = element("limits-openai", in: app)
    }

    @MainActor private func checkWebsite(in app: XCUIApplication) {
        element("web-garden", in: app).tap()
        let close = element("close-website", in: app)
        let failed = app.staticTexts["The tab could not open"]
        let garden = app.webViews.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", "Garden")
        ).firstMatch
        XCTAssertTrue(garden.waitForExistence(timeout: 30),
                      "Garden did not load. The tab could not open shown = \(failed.exists)")
        XCTAssertTrue(app.webViews.staticTexts["Timer complete"].waitForExistence(timeout: 10),
                      "Garden timer did not finish. The tab could not open shown = \(failed.exists)")
        let count = element("sample-links", in: app)
        XCTAssertEqual(count.label, "External links opened: 0")
        app.webViews.links["Open field guide"].tap()
        XCTAssertTrue(count.wait(for: \.label, toEqual: "External links opened: 1", timeout: 5))
        if isPad {
            let plant = app.webViews.textFields.firstMatch
            XCTAssertTrue(plant.waitForExistence(timeout: 5))
            type("mint", into: plant, in: app)
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
            XCTAssertEqual(plant.value as? String, "mint")
            picture("pad-website")
        }
        app.webViews.buttons["Leave garden"].tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
    }

    @MainActor private func checkLowData(in app: XCUIApplication) throws {
        let page = app.staticTexts["sample-connect"]
        let low = app.descendants(matching: .any).matching(identifier: "low-data").firstMatch
        let opened = page.waitForExistence(timeout: 12)
        let appeared = low.waitForExistence(timeout: 12)
        if !isPad { picture("phone-settings") }
        XCTAssertTrue(opened, "Settings missing after 12 s. Hub address now visible = \(page.exists), switch = \(appeared)")
        XCTAssertTrue(appeared, "Settings opened without the low data switch")
        let connect = app.buttons["Connect"]
        if isPad {
            ready(connect)
            XCTAssertLessThanOrEqual(connect.frame.maxY, low.frame.minY)
        }
        ready(low)
        let old = try XCTUnwrap(low.value as? String)
        XCTAssertTrue(["0", "1"].contains(old))
        // The accessibility frame can include the label and the gap before the switch.
        for expected in [old == "0" ? "1" : "0", old] {
            low.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
                .withOffset(CGVector(dx: -24, dy: 0)).tap()
            let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", expected), object: low)
            wait(for: [changed], timeout: 8)
        }
        guard isPad else { return }
        picture("pad-settings")

        // With the keyboard up, scroll the form just enough to reach both controls.
        ready(app.textFields["hub-address"]).tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        // The shortcut strip sits above the keyboard frame reported by XCTest.
        // On the landscape A16, drag in the left gutter so the address field cannot take the gesture.
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.29, dy: 0.42))
        let end = start.withOffset(CGVector(dx: 0, dy: -125))
        for (name, control) in [("Connect", connect), ("Low data", low)] {
            for _ in 0..<4 where !control.isHittable {
                start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.3)
            }
            XCTAssertTrue(keyboard.exists, "The keyboard closed while scrolling Settings")
            XCTAssertTrue(control.isHittable, "\(name) unreachable with the keyboard up, frame \(control.frame)")
            XCTAssertLessThanOrEqual(connect.frame.maxY, low.frame.minY, "Low data covers Connect")
        }
        picture("pad-settings-keyboard")
    }
}
