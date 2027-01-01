import UIKit
import XCTest

/// What the tests of all parts use. Each part has its own test file.
extension XCTestCase {
    @MainActor var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    /// Start with invented data (Sources/Shell/Sample.swift).
    @MainActor func launch(_ sample: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", sample]
        app.launch()
        return app
    }

    @MainActor @discardableResult func element(_ id: String, in app: XCUIApplication) -> XCUIElement {
        let item = app.descendants(matching: .any).matching(identifier: id).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 12), "Missing \(id)")
        return item
    }

    /// Only these pictures leave the runner. `pictures.py` reads the names from
    /// the tests, so write the name here as a plain text.
    @MainActor func picture(_ name: String) {
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "full-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor func turn(_ app: XCUIApplication, wide: Bool) async throws {
        XCUIDevice.shared.orientation = wide ? .landscapeLeft : .portrait
        for _ in 0..<50 {
            if (app.frame.width > app.frame.height) == wide { return }
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTFail("The screen did not turn")
    }

    @MainActor func type(_ text: String, into field: XCUIElement, in app: XCUIApplication) {
        field.tap()
        // A new simulator may explain swipe typing over the keys.
        let lesson = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Speed up your typing")).firstMatch
        if lesson.waitForExistence(timeout: 2) {
            app.buttons["Continue"].tap()
            XCTAssertTrue(lesson.waitForNonExistence(timeout: 5))
        }
        app.typeText(text)
    }
}
