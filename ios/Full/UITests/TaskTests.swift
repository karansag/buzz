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
        team.tap()
        element("task-38", in: app)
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

    @MainActor
    func testNewTaskThroughALostAnswer() {
        let app = launch("exercise-tasks")
        defer { app.terminate() }
        element("task-42", in: app)
        element("new-task", in: app).tap()
        type("Paint the gate", into: element("new-task-title", in: app), in: app)
        if !isPad { picture("new-task") }
        element("send-task", in: app).tap()
        // The second change makes number 60, a task sent twice number 70.
        element("task-panel-60", in: app)
        XCTAssertFalse(app.descendants(matching: .any)["task-70"].exists)
    }
}
