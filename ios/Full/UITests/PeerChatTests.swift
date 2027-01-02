import XCTest

final class PeerChatTests: XCTestCase {
    @MainActor func testSwitchingConversations() throws {
        try XCTSkipIf(isPad, "one check on the phone")
        let app = launch("chat")
        defer { app.terminate() }
        let composer = element("composer", in: app)
        let ownerRow = element("message-34", in: app)
        element("agent-menu", in: app).tap()
        element("peer-messages", in: app).tap()
        let peerRow = element("message-91", in: app)
        XCTAssertFalse(composer.exists)
        XCTAssertFalse(ownerRow.exists)
        XCTAssertTrue(app.staticTexts["Other agents · Read only"].exists)

        element("agent-menu", in: app).tap()
        element("peer-messages", in: app).tap()
        XCTAssertTrue(composer.waitForExistence(timeout: 8))
        XCTAssertTrue(ownerRow.waitForExistence(timeout: 8))
        XCTAssertFalse(peerRow.exists)
    }
}
