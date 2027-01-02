import XCTest

final class TeamTests: XCTestCase {
    @MainActor func testTeamMenuChangesTheChat() {
        let app = launch("chat")
        defer { app.terminate() }
        element("team-members", in: app).tap()
        element("teammate-Seedling", in: app).tap()
        element("chat-title-Seedling", in: app)
        element("team-members", in: app).tap()
        element("teammate-Dewdrop", in: app).tap()
        element("message-34", in: app)
    }

    @MainActor func testNewQuestionsDoNotDisplaceTheActiveAnswer() {
        let app = launch("more-questions")
        defer { app.terminate() }
        let field = element("composer", in: app)
        type("first", into: field, in: app)
        // Typing replaces the original question with twelve newer ones.
        element("earlier-answer", in: app)
        app.typeText(" second")
        wait(for: [expectation(for: NSPredicate(format: "value == %@", "first second"), evaluatedWith: field)], timeout: 12)
        XCTAssertTrue(element("question-34", in: app).isHittable)
        XCTAssertEqual(field.value as? String, "first second")
        element("send", in: app).tap()
        XCTAssertTrue(app.descendants(matching: .any)["earlier-answer"].waitForNonExistence(timeout: 10))
        element("question-40", in: app)
    }
}
