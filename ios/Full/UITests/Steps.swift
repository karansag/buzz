import UIKit
import XCTest

/// What the tests of all parts use. Each part has its own test file.
@MainActor var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

extension XCTestCase {
    /// Start with invented data (Sources/Shell/Sample.swift). `settings`: for this start only.
    @MainActor func launch(_ sample: String, _ settings: String...) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", sample] + settings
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
        let screen = XCUIScreen.main.screenshot()
        var data = screen.pngRepresentation
        // The screen of a turned iPad comes out lying on its side.
        if XCUIDevice.shared.orientation == .landscapeLeft, let image = screen.image.cgImage, image.height > image.width {
            let upright = UIImage(cgImage: image, scale: 1, orientation: .left)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            data = UIGraphicsImageRenderer(size: upright.size, format: format).pngData { _ in upright.draw(at: .zero) }
        }
        let picture = XCTAttachment(data: data, uniformTypeIdentifier: "public.png")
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
        let typed = NSPredicate(format: "value CONTAINS[c] %@", text)
        wait(for: [expectation(for: typed, evaluatedWith: field)], timeout: 12)
    }
}
