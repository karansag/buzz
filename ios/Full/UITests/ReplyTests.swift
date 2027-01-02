import XCTest

/// Reply to or quote a message of the chat (#1392).
final class ReplyTests: XCTestCase {
    @MainActor
    func testReplyAndQuote() {
        let app = launch("chat")
        defer { app.terminate() }
        let asked = element("message-32", in: app)
        // The sample's message 33 answers 32: a tap on its quote shows it.
        ready(element("quote-32", in: app)).tap()
        XCTAssertTrue(asked.isHittable)

        asked.press(forDuration: 1)
        let reply = app.buttons["Reply"].firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 5))
        reply.tap()
        let bar = element("reply-bar", in: app)
        XCTAssertTrue(bar.label.contains("Replying to Dewdrop"), bar.label)
        if isPad { picture("pad-reply") } else { picture("phone-reply") }
        element("reply-drop", in: app).tap()
        XCTAssertTrue(bar.waitForNonExistence(timeout: 5))

        asked.press(forDuration: 1)
        let quote = app.buttons["Quote"].firstMatch
        XCTAssertTrue(quote.waitForExistence(timeout: 5))
        quote.tap()
        let text = element("composer", in: app).value as? String ?? ""
        XCTAssertTrue(text.hasPrefix("> We recorded 124 visits"), text)
        XCTAssertTrue(element("reply-bar", in: app).exists)
    }
}
