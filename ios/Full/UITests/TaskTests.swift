import XCTest

/// Tasks, on both.
final class TaskTests: XCTestCase {
    @MainActor
    func testListSearchAndFilter() {
        let app = launch("tasks")
        defer { app.terminate() }
        let team = element("task-team-101", in: app)
        element("task-42", in: app)
        if isPad { picture("tasks-pad") } else { picture("tasks-phone") }
        // A closed team shows only what is in progress.
        XCTAssertFalse(app.descendants(matching: .any)["task-38"].exists)
        // A finger touches a place, whatever XCTest says about it.
        let places = "team \(team.frame), hittable \(team.isHittable); search \(app.searchFields.firstMatch.frame); "
            + "bar \(app.navigationBars.firstMatch.frame); first task \(app.descendants(matching: .any)["task-42"].firstMatch.frame)"
        print("places:", places)
        team.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.descendants(matching: .any)["task-38"].firstMatch.waitForExistence(timeout: 12), "The team did not open. " + places)
        type("nest", into: app.searchFields.firstMatch, in: app)
        XCTAssertTrue(app.descendants(matching: .any)["task-42"].firstMatch.waitForNonExistence(timeout: 5))
        element("task-38", in: app)
    }

    @MainActor
    func testTaskWithItsThread() {
        let app = launch("tasks")
        defer { app.terminate() }
        element("task-42", in: app).tap()
        element("task-panel-42", in: app)
        element("comment-71", in: app)
        element("comment-readers", in: app)
        if isPad { picture("task-thread-pad") } else { picture("task-thread-phone") }
    }

    /// The hub does what it is asked, but its answer gets lost: the app reads
    /// the task again and does not send a second time.
    @MainActor
    func testCompleteThroughALostAnswer() {
        let app = launch("exercise-tasks")
        defer { app.terminate() }
        element("task-42", in: app).tap()
        element("complete-task", in: app).tap()
        type("The totals match.", into: element("task-note", in: app), in: app)
        if !isPad { picture("task-note") }
        element("send-task", in: app).tap()
        let state = element("task-state", in: app)
        wait(for: [expectation(for: NSPredicate(format: "label BEGINSWITH 'Done'"), evaluatedWith: state)], timeout: 10)
    }

    /// A change between the wide and the narrow layout closes a sheet. Turning
    /// does not do that on these two devices, so the test also closes it.
    @MainActor
    func testTurningKeepsTheWords() async throws {
        let app = launch("exercise-tasks")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        func note() -> XCUIElement {
            let field = app.descendants(matching: .any).matching(identifier: "task-note").firstMatch
            if !field.waitForExistence(timeout: 3) {
                element("task-42", in: app).swipeLeft()
                app.buttons["Complete"].firstMatch.tap()
            }
            return element("task-note", in: app)
        }
        type("Count them again", into: note(), in: app)
        try await turn(app, wide: true)
        XCTAssertEqual(note().value as? String, "Count them again")
        // Closed and opened again.
        app.buttons["Close"].firstMatch.tap()
        XCTAssertEqual(note().value as? String, "Count them again")
    }

    @MainActor
    func testNewTaskThroughALostAnswer() {
        let app = launch("exercise-tasks")
        defer { app.terminate() }
        element("task-42", in: app)
        element("new-task", in: app).tap()
        type("Paint the gate", into: element("new-task-title", in: app), in: app)
        element("remove-rain.csv", in: app)
        element("attach", in: app)
        if !isPad { picture("new-task") }
        element("send-task", in: app).tap()
        // The second change makes number 60, a task sent twice number 70.
        element("task-panel-60", in: app)
        XCTAssertFalse(app.descendants(matching: .any)["task-70"].exists)
        element("file-rain.csv", in: app)
    }

    /// A reply is sent, and its spoken words come late. The field says again
    /// for whom they are, and there they go. The sample hub refuses others.
    @MainActor
    func testLateWordsSayWhoGetsThem() {
        let app = launch("exercise-late")
        defer { app.terminate() }
        let readers = element("comment-readers", in: app)
        func wait(_ label: String) {
            self.wait(for: [expectation(for: NSPredicate(format: "label CONTAINS %@", label), evaluatedWith: readers)], timeout: 12)
        }
        wait("Almanac")
        ready(element("dictate", in: app)).tap()
        XCTAssertTrue(app.buttons["Stop dictation"].waitForExistence(timeout: 5))
        element("dictate", in: app).tap()
        let again = app.buttons["Try again"].firstMatch
        XCTAssertTrue(again.waitForExistence(timeout: 12))
        element("send", in: app).tap()
        element("comment-71", in: app)
        wait("Dewdrop") // an empty field: the usual one
        XCTAssertFalse(app.descendants(matching: .any)["reply-bar"].exists)
        again.tap()
        wait("Almanac")
        element("reply-bar", in: app)
        XCTAssertFalse(app.buttons["reply-drop"].exists)
        if isPad { picture("late-words-pad") } else { picture("late-words-phone") }
        element("send", in: app).tap()
        let posted = app.descendants(matching: .any).matching(identifier: "comment-72").firstMatch
        XCTAssertTrue(posted.waitForExistence(timeout: 60))
        XCTAssertTrue(posted.staticTexts["the dusk visits"].exists)
    }
}
