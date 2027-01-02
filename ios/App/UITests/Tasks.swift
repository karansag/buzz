import XCTest

/// Make a task and change one, on both. The hub does what it is asked, but
/// each first answer gets lost: the app looks, and sends nothing twice.
final class Tasks: XCTestCase {
    @MainActor
    private func launch() -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", "exercise-tasks"]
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
        guard UIDevice.current.userInterfaceIdiom == .phone else { return }
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor
    private func type(_ text: String, into field: XCUIElement, in app: XCUIApplication) {
        field.tap()
        let lesson = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Speed up your typing")).firstMatch
        if lesson.waitForExistence(timeout: 2) {
            app.buttons["Continue"].tap()
            XCTAssertTrue(lesson.waitForNonExistence(timeout: 5))
        }
        app.typeText(text)
        let typed = NSPredicate(format: "value CONTAINS[c] %@", text)
        wait(for: [expectation(for: typed, evaluatedWith: field)], timeout: 12)
    }

    @MainActor
    func testNewTask() {
        let app = launch()
        defer { app.terminate() }
        find("task-42", in: app)
        find("new-task", in: app).tap()
        type("Paint the gate", into: find("new-task-title", in: app), in: app)
        find("attach", in: app)
        picture("new-task")
        find("send-task", in: app).tap()
        // The first change makes number 60, a task sent twice number 70.
        XCTAssertEqual(find("sample-thread", in: app).label, "Paint the gate")
        XCTAssertFalse(app.descendants(matching: .any)["task-70"].exists)
    }

    @MainActor
    func testCompleteAndReopen() {
        let app = launch()
        defer { app.terminate() }
        func state(_ words: String) {
            let label = find("task-state", in: app)
            wait(for: [expectation(for: NSPredicate(format: "label BEGINSWITH %@", words), evaluatedWith: label)], timeout: 12)
        }
        find("task-42", in: app).tap()
        find("task-menu", in: app).tap()
        app.buttons["Complete…"].firstMatch.tap()
        type("The totals match.", into: find("task-note", in: app), in: app)
        find("send-task", in: app).tap()
        state("Done")
        picture("task-done")
        find("task-menu", in: app).tap()
        app.buttons["Reopen"].firstMatch.tap()
        state("In progress")
    }
}
