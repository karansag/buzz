import XCTest

/// Pictures and files of a message. The sample puts two invented ones into the draft.
final class Files: XCTestCase {
    @MainActor
    private func launch(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor @discardableResult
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

    /// No words: the files alone are a message. Its first answer gets lost, so it goes twice.
    @MainActor
    func testSendAndOpen() {
        let app = launch("files")
        defer { app.terminate() }
        find("remove-Photo.png", in: app)
        find("remove-rain.csv", in: app)
        picture("files")
        ready(find("attach", in: app)).tap()
        XCTAssertTrue(app.buttons["Photos"].firstMatch.waitForExistence(timeout: 12))
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Files'")).firstMatch.exists)
        XCTAssertTrue(app.buttons["Paste picture"].firstMatch.exists)
        // Beside the menu: it closes.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15)).tap()
        XCTAssertTrue(app.buttons["Photos"].firstMatch.waitForNonExistence(timeout: 12))

        find("send", in: app).tap()
        XCTAssertTrue(app.descendants(matching: .any)["remove-rain.csv"].firstMatch.waitForNonExistence(timeout: 12))
        find("file-rain.csv", in: app)
        find("picture-shown", in: app)
        picture("files-sent")
        find("file-Image", in: app).tap()
        // Quick Look is Apple's: the name of its button differs between versions.
        let quickLook = NSPredicate(format: "identifier BEGINSWITH 'QL' OR (elementType == %d AND label IN {'Done', 'Close'})", XCUIElement.ElementType.button.rawValue)
        let opened = app.descendants(matching: .any).matching(quickLook).firstMatch.waitForExistence(timeout: 20)
        picture("file-open")
        if !opened { print(app.debugDescription) } // all of it is invented
        XCTAssertTrue(opened, "Quick Look did not open")
    }

    /// A third file never arrives. Send waits for it until the owner gives it up.
    @MainActor
    func testGiveUp() {
        let app = launch("stuck-files")
        defer { app.terminate() }
        find("remove-rain.csv", in: app)
        let stop = find("stop-adding", in: app), send = find("send", in: app)
        XCTAssertFalse(send.isEnabled)
        picture("stuck-files")
        ready(stop).tap()
        XCTAssertTrue(stop.waitForNonExistence(timeout: 12))
        XCTAssertTrue(send.wait(for: \.isEnabled, toEqual: true, timeout: 12))
        send.tap()
        find("file-rain.csv", in: app)
    }

    @MainActor
    func testTakeOneOut() {
        let app = launch("light-files")
        defer { app.terminate() }
        find("remove-rain.csv", in: app)
        picture("light-files")
        ready(find("remove-Photo.png", in: app)).tap()
        XCTAssertTrue(app.descendants(matching: .any)["waiting-Photo.png"].firstMatch.waitForNonExistence(timeout: 12))
        find("waiting-rain.csv", in: app)
    }
}
