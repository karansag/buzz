import XCTest

/// The simulator has no microphone: a saved sound takes its place.
final class Dictation: XCTestCase {
    @MainActor
    private func launch(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor
    private func element(_ id: String, in app: XCUIApplication) -> XCUIElement {
        let item = app.descendants(matching: .any).matching(identifier: id).firstMatch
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

    /// The hub is busy, then fails once. The words come all the same, at the
    /// end of what was typed, and nothing is sent.
    @MainActor
    func testWordsComeIntoTheDraft() {
        let app = launch("exercise-voice")
        defer { app.terminate() }
        _ = element("message-34", in: app)
        let field = element("composer", in: app)
        field.tap()
        let lesson = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Speed up your typing")).firstMatch
        if lesson.waitForExistence(timeout: 2) {
            app.buttons["Continue"].tap()
            XCTAssertTrue(lesson.waitForNonExistence(timeout: 5))
        }
        app.typeText("Count")
        element("dictate", in: app).tap()
        XCTAssertTrue(app.buttons["Stop dictation"].waitForExistence(timeout: 5))
        XCTAssertFalse(element("send", in: app).isEnabled)
        picture("dictating")
        element("dictate", in: app).tap()
        wait(for: [expectation(for: NSPredicate(format: "value == %@", "Count the dusk visits"), evaluatedWith: field)], timeout: 20)
        XCTAssertTrue(element("send", in: app).isEnabled)
        XCTAssertFalse(app.descendants(matching: .any)["recording"].exists)
        // The cursor is after the words.
        app.typeText(" today")
        XCTAssertEqual(field.value as? String, "Count the dusk visits today")
        XCTAssertFalse(app.descendants(matching: .any)["message-35"].exists)
        picture("dictated")
    }

    @MainActor
    func testNoToTheMicrophone() {
        let app = launch("exercise-silent")
        defer { app.terminate() }
        element("dictate", in: app).tap()
        _ = element("dictation-problem", in: app)
        XCTAssertTrue(app.buttons["Open Settings"].exists)
        app.buttons["OK"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Open Settings"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(element("dictate", in: app).isEnabled)
    }
}
