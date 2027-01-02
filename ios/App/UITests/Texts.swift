import XCTest

/// Markdown in chats, threads and questions.
final class Texts: XCTestCase {
    @MainActor
    private func launch(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor
    private func find(_ item: XCUIElement) -> XCUIElement {
        XCTAssertTrue(item.waitForExistence(timeout: 12), "Missing \(item)")
        return item
    }

    @MainActor
    private func picture(_ name: String) {
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor
    func testEveryForm() {
        let app = launch("text")
        continueAfterFailure = true // One run shows all faults.
        defer { app.terminate() }
        let words = find(app.descendants(matching: .any)["message-1300"].firstMatch)
        let data = find(app.descendants(matching: .any)["message-1301"].firstMatch)
        picture("text")
        XCTAssertFalse(words.staticTexts.containing(NSPredicate(format: "label CONTAINS '**' OR label CONTAINS '##'")).firstMatch.exists)
        XCTAssertLessThanOrEqual(data.frame.maxX, app.frame.maxX)

        // The table moves sideways, and the page does not.
        let note = find(data.staticTexts["Note"].firstMatch), before = note.frame.minX, edge = data.frame.minX
        // Else the table fits, and has no reason to move.
        let long = data.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Dry since noon'")).firstMatch
        XCTAssertGreaterThan(long.frame.maxX, data.frame.maxX + 20, "The table is not wide enough: \(long.frame), the message \(data.frame)")
        // A swipe on such a small cell is very short, so drag as far as a finger does.
        let cell = data.staticTexts["12.5"].firstMatch
        XCTAssertTrue(cell.isHittable, "Something covers the table: \(cell.frame) in \(app.frame)")
        let start = cell.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: -130, dy: 0)))
        XCTAssertLessThan(note.frame.minX, before - 20, "The table stays: \(note.frame), the message \(data.frame)")
        XCTAssertEqual(data.frame.minX, edge, accuracy: 1)

        ready(find(data.buttons["Copy this code"].firstMatch)).tap()
        _ = find(data.buttons["Copied"].firstMatch)

        // "#41" opens the task here, not in a browser.
        find(words.links["#41"].firstMatch).tap()
        _ = find(app.staticTexts["Draw the wildflower index"].firstMatch)
    }

    @MainActor
    func testTextPictures() {
        for (scene, id) in [("light-text", "message-1301"), ("large-text", "message-1301"), ("text-thread", "comment-72"), ("text-waiting", "sample-waiting")] {
            let app = launch(scene)
            _ = find(app.descendants(matching: .any)[id].firstMatch)
            switch scene {
            case "light-text": picture("light-text")
            case "large-text": picture("large-text")
            case "text-thread":
                app.swipeDown()
                picture("text-thread")
            default: picture("text-waiting")
            }
            app.terminate()
        }
    }

    @MainActor
    func testFormulas() {
        for scene in ["math", "light-math", "large-math"] {
            let app = launch(scene)
            continueAfterFailure = true
            let message = find(app.descendants(matching: .any)["message-1302"].firstMatch)
            // A drawn formula is a picture. Its label is how it was written.
            _ = find(message.images.matching(NSPredicate(format: "label CONTAINS 'pmatrix'")).firstMatch)
            XCTAssertTrue(message.images.matching(NSPredicate(format: "label CONTAINS 'int_0'")).firstMatch.exists)
            XCTAssertTrue(message.images.matching(NSPredicate(format: "label CONTAINS 'a_{11}'")).firstMatch.exists)
            XCTAssertFalse(message.staticTexts.matching(NSPredicate(format: "label CONTAINS 'pmatrix'")).firstMatch.exists)
            XCTAssertLessThanOrEqual(message.frame.maxX, app.frame.maxX)
            switch scene {
            case "math": picture("math")
            case "light-math": picture("light-math")
            default: picture("large-math")
            }
            app.terminate()
        }
    }

    /// Formulas that could end the app. Those over a limit show as written.
    @MainActor
    func testFormulaLimits() {
        let app = launch("math-limits")
        continueAfterFailure = true
        defer { app.terminate() }
        let message = find(app.descendants(matching: .any)["message-1302"].firstMatch)
        func item(_ kind: XCUIElementQuery, _ part: String) -> XCUIElement { kind.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch }
        for part in ["\\hat\\hat", "\\sqrt{\\sqrt{", "a=\u{338}b"] { _ = find(item(message.images, part)) }
        for part in ["\\rule", "\\qquad", "yyyy", "雨", " + k"] {
            XCTAssertTrue(item(message.staticTexts, part).exists, "\(part) does not show as written")
            XCTAssertFalse(item(message.images, part).exists, "\(part) is drawn")
        }
        picture("math-limits")
        XCTAssertEqual(app.state, .runningForeground)
    }

    /// Up through a long chat with a very long message in it.
    @MainActor
    func testLongChat() {
        let app = launch("text")
        defer { app.terminate() }
        _ = find(app.descendants(matching: .any)["message-1301"].firstMatch)
        let long = app.descendants(matching: .any)["message-1280"].firstMatch
        for _ in 0..<12 where !long.exists { app.swipeDown(velocity: .fast) }
        XCTAssertTrue(long.exists)
        // It is made before it is in view.
        for _ in 0..<4 where long.frame.maxY < app.frame.midY { app.swipeDown(velocity: .slow) }
        XCTAssertGreaterThan(long.frame.maxY, app.frame.midY)
        picture("long-text")
    }
}
