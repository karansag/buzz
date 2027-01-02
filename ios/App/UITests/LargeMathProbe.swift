import XCTest

/// Not for the repo. Why is the formula message drawn, and not in the element list?
final class LargeMathProbe: XCTestCase {
    @MainActor private func look(_ app: XCUIApplication, _ step: String, _ seconds: Double) {
        let there = app.descendants(matching: .any)["message-1302"].firstMatch.waitForExistence(timeout: seconds)
        let other = app.descendants(matching: .any)["message-37"].firstMatch.exists
        print("PROBE \(step): message-1302 \(there), message-37 \(other), images with pmatrix \(app.images.matching(NSPredicate(format: "label CONTAINS 'pmatrix'")).count)")
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-probe-\(step.lowercased())"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor private func drag(_ app: XCUIApplication, by points: CGFloat) {
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: points)))
    }

    /// The first look comes when the formulas are drawn since long.
    @MainActor func testLateFirstLook() {
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", "large-math"]
        app.launch()
        RunLoop.current.run(until: .now + 8)
        look(app, "A-late-first-look", 3)
        app.terminate()
    }

    @MainActor func testSteps() {
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", "large-math"]
        app.launch()
        look(app, "B1-start", 8)
        drag(app, by: 60)
        look(app, "B2-moved-a-little", 4)
        drag(app, by: -200)
        look(app, "B3-at-the-end-again", 4)
        // The formulas are known now: the message has its full height at once.
        app.buttons["BackButton"].firstMatch.tap()
        let row = app.staticTexts["Seedling"].firstMatch
        guard row.waitForExistence(timeout: 8) else { print("PROBE no row"); print(app.debugDescription); return }
        row.tap()
        look(app, "B4-opened-again", 8)
        app.terminate()
    }

    /// The same size of text, a long message, no formula.
    @MainActor func testText() {
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", "large-text"]
        app.launch()
        let there = app.descendants(matching: .any)["message-1301"].firstMatch.waitForExistence(timeout: 8)
        print("PROBE C-large-text: message-1301 \(there)")
        app.terminate()
    }
}
