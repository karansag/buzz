import XCTest

final class ChatTests: XCTestCase {
    /// Tables, lists, code and links of a message. "#42" opens the task here.
    @MainActor
    func testText() {
        let app = launch("text")
        defer { app.terminate() }
        let message = element("message-90", in: app)
        XCTAssertTrue(message.staticTexts["Rain at dawn"].exists)
        XCTAssertTrue(message.staticTexts["12.5"].exists)
        XCTAssertLessThanOrEqual(message.frame.maxX, app.frame.maxX)
        if isPad { picture("pad-text") } else { picture("phone-text") }
        element("copy-code", in: app).tap()
        let link = message.links["#42"].firstMatch
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        link.tap()
        element("task-panel-42", in: app)
    }
}
