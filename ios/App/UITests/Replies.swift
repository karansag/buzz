import XCTest

/// Reply to or quote one message, in a chat and in a task's thread.
final class Replies: XCTestCase {
    @MainActor
    private func launch(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor
    private func find(_ id: String, in app: XCUIApplication) -> XCUIElement {
        let item = app.descendants(matching: .any)[id].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 12), "Missing \(id)")
        return item
    }

    @MainActor
    private func picture(_ name: String) {
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// Long press, then one entry of the menu.
    @MainActor
    private func menu(_ row: XCUIElement, _ entry: String, in app: XCUIApplication) {
        row.press(forDuration: 1)
        let button = app.buttons[entry].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 5), "No \(entry) in the menu")
        button.tap()
    }

    @MainActor
    func testReplyAndQuoteInAChat() {
        for light in [false, true] {
            let app = launch(light ? "light-chat" : "chat")
            let asked = find("message-32", in: app)
            // A sample message answers 32: its quote line says so, and a tap shows it.
            let quote = find("quote-32", in: app)
            XCTAssertTrue(quote.label.contains("Dewdrop"), quote.label)
            ready(quote).tap()
            XCTAssertTrue(asked.isHittable)

            menu(asked, "Reply", in: app)
            let bar = find("reply-bar", in: app)
            XCTAssertTrue(bar.label.contains("Replying to Dewdrop"), bar.label)
            picture(light ? "light-reply" : "reply")
            if light { app.terminate(); continue }

            // The cross takes it back; the field keeps its words.
            find("reply-drop", in: app).tap()
            XCTAssertTrue(bar.waitForNonExistence(timeout: 5))

            // A swipe to the right answers too.
            let last = find("message-34", in: app)
            let start = last.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 140, dy: 0)))
            XCTAssertTrue(find("reply-bar", in: app).label.contains("Dewdrop"))

            // A quote puts the words into the field.
            menu(asked, "Quote", in: app)
            let field = find("composer", in: app)
            let text = field.value as? String ?? ""
            XCTAssertTrue(text.hasPrefix("> We recorded 124 visits"), text)
            app.terminate()
        }
    }

    /// The chat around an older message opens at that message.
    @MainActor
    func testPassage() {
        let app = launch("passage")
        defer { app.terminate() }
        let marked = find("passage-1290", in: app)
        for _ in 0..<12 where !app.frame.contains(marked.frame) { RunLoop.current.run(until: .now + 1) }
        XCTAssertTrue(app.frame.contains(marked.frame), "Not in sight: \(marked.frame)")
        XCTAssertEqual(marked.label, "The message you looked for")
        picture("passage")
    }

    /// Pulling a wide table back to its start is no reply.
    @MainActor
    func testATableIsNoSwipe() {
        let app = launch("text")
        let data = find("message-1301", in: app)
        let cell = data.staticTexts["12.5"].firstMatch
        XCTAssertTrue(cell.waitForExistence(timeout: 12))
        let before = cell.frame.minX
        let start = cell.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: -130, dy: 0)))
        // The drag arrived: the table moved.
        XCTAssertLessThan(cell.frame.minX, before - 20, "The table did not move")
        let back = cell.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        back.press(forDuration: 0.05, thenDragTo: back.withOffset(CGVector(dx: 160, dy: 0)))
        XCTAssertFalse(app.descendants(matching: .any)["reply-bar"].firstMatch.waitForExistence(timeout: 2))
        app.terminate()
    }

    @MainActor
    func testReplyInAThread() {
        let app = launch("thread")
        _ = find("sample-thread", in: app)
        let quote = find("quote-71", in: app)
        ready(quote).tap()
        let first = find("comment-71", in: app)
        XCTAssertTrue(first.isHittable)
        menu(first, "Reply", in: app)
        XCTAssertTrue(find("reply-bar", in: app).label.contains("Replying to you"))
        picture("reply-thread")
        app.terminate()
    }
}
