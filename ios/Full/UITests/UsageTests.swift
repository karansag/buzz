import XCTest

final class UsageTests: XCTestCase {
    @MainActor func testAudioCompletes() throws {
        try XCTSkipIf(isPad, "one playback check on the phone")
        let app = launch("audio")
        defer { app.terminate() }
        app.tabBars.buttons["More"].tap()
        XCTAssertTrue(app.staticTexts["Both parts finished"].waitForExistence(timeout: 15))
    }

    @MainActor func testUsageAndSettings() throws {
        try XCTSkipIf(isPad, "the phone's More tab")
        let app = launch("overview")
        defer { app.terminate() }
        app.tabBars.buttons["More"].tap()
        XCTAssertTrue(app.staticTexts["Weekly usage"].waitForExistence(timeout: 8))
        picture("phone-more")
        element("web-garden", in: app).tap()
        let close = element("close-website", in: app)
        XCTAssertTrue(app.webViews.staticTexts["Timer complete"].waitForExistence(timeout: 10))
        let count = element("sample-links", in: app)
        XCTAssertEqual(count.label, "External links opened: 0")
        app.webViews.links["Open field guide"].tap()
        XCTAssertTrue(count.wait(for: \.label, toEqual: "External links opened: 1", timeout: 5))
        app.webViews.buttons["Leave garden"].tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
        element("settings", in: app).tap()
        let low = element("low-data", in: app)
        let old = low.value as? String
        low.tap()
        XCTAssertNotEqual(low.value as? String, old)
        low.tap()
    }
}
