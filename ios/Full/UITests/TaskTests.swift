import XCTest

/// Tasks, on both.
final class TaskTests: XCTestCase {
    @MainActor
    func testListSearchAndFilter() {
        let app = launch("tasks")
        defer { app.terminate() }
        let team = element("task-team-101", in: app)
        element("task-42", in: app)
        // The app remembers the open teams of the last start.
        if team.value as? String == "Open" {
            team.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            wait(for: [expectation(for: NSPredicate(format: "value == 'Closed'"), evaluatedWith: team)], timeout: 12)
        }
        if isPad { picture("tasks-pad") } else { picture("tasks-phone") }
        // A closed team shows only what is in progress.
        XCTAssertFalse(app.descendants(matching: .any)["task-38"].exists)
        // A finger touches a place, whatever XCTest says about it.
        let places = "team \(team.frame), hittable \(team.isHittable); search \(pageSearch(app).frame); "
            + "bar \(app.navigationBars.firstMatch.frame); first task \(app.descendants(matching: .any)["task-42"].firstMatch.frame)"
        print("places:", places)
        team.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.descendants(matching: .any)["task-38"].firstMatch.waitForExistence(timeout: 12), "The team did not open. " + places)
        // The side list has a search field of its own.
        type("nest", into: pageSearch(app), in: app)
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
        checkNoGap(from: "comment-70", to: "comment-71", in: app)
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
        checkNoGap(from: "comment-71", to: "comment-72", in: app)
    }

    /// iPadOS keeps the columns of the last start. The page must be free all the
    /// same. A row behind a dimmed page can count as hittable, so tap it.
    @MainActor
    func testNewStartAfterATask() throws {
        try XCTSkipUnless(isPad, "a phone has no columns")
        let app = launch("tasks")
        defer { app.terminate() }
        ready(element("task-42", in: app)).tap()
        element("task-panel-42", in: app)
        app.terminate()
        app.launch()
        let team = ready(element("task-team-101", in: app), "the team row")
        picture("pad-new-start")
        XCTAssertFalse(app.descendants(matching: .any)["task-panel-42"].exists)
        XCTAssertLessThanOrEqual(sideSearch(app).frame.maxX, pageSearch(app).frame.minX, "the list covers the page")
        // The app remembers which teams are open, so look at the change.
        let before = try XCTUnwrap(team.value as? String), after = before == "Open" ? "Closed" : "Open"
        for value in [after, before] {
            team.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            wait(for: [expectation(for: NSPredicate(format: "value == %@", value), evaluatedWith: team)], timeout: 12)
        }
    }

    /// Every second start was covered, so one start does not show it.
    @MainActor
    func testEachStartIsFree() throws {
        try XCTSkipUnless(isPad, "a phone has no columns")
        defer { XCUIDevice.shared.orientation = .portrait }
        for orientation in [UIDeviceOrientation.portrait, .landscapeLeft] {
            XCUIDevice.shared.orientation = orientation
            for number in 1...2 {
                let app = launch("terminal")
                let field = element("terminal-field", in: app), list = sideSearch(app)
                XCTAssertTrue(list.waitForExistence(timeout: 12), "no list")
                let places = "start \(number), \(orientation == .portrait ? "upright" : "on its side"): list \(list.frame), field \(field.frame)"
                print("places: \(places)")
                XCTAssertLessThanOrEqual(list.frame.maxX, field.frame.minX, "the list covers the page, \(places)")
                app.terminate()
            }
        }
    }

    /// Upright there is no room for the list, the page and a task. The list goes,
    /// and it comes back with the end of the task. On its side all three fit.
    @MainActor
    func testListAndTaskShareTheWindow() async throws {
        try XCTSkipUnless(isPad, "a phone has no columns")
        let app = launch("tasks")
        defer { XCUIDevice.shared.orientation = .portrait; app.terminate() }
        ready(element("task-42", in: app)).tap()
        let panel = element("task-panel-42", in: app)
        XCTAssertTrue(sideSearch(app).waitForNonExistence(timeout: 12) || !sideSearch(app).isHittable, "the list stays")
        XCTAssertLessThanOrEqual(pageSearch(app).frame.maxX, panel.frame.minX, "the task covers the page")
        picture("pad-task-upright")
        try await turn(app, wide: true)
        XCTAssertTrue(sideSearch(app).waitForExistence(timeout: 12), "no list beside page and task")
        XCTAssertLessThanOrEqual(sideSearch(app).frame.maxX, pageSearch(app).frame.minX)
        XCTAssertLessThanOrEqual(pageSearch(app).frame.maxX, panel.frame.minX)
        picture("pad-task-wide")
        try await turn(app, wide: false)
        ready(element("close-task", in: app)).tap()
        XCTAssertTrue(sideSearch(app).waitForExistence(timeout: 12), "the list did not come back")
        XCTAssertLessThanOrEqual(sideSearch(app).frame.maxX, pageSearch(app).frame.minX, "the list covers the page")
    }

    /// A list the owner has put away does not come back with the end of a task.
    @MainActor
    func testAHiddenListStaysHidden() throws {
        try XCTSkipUnless(isPad, "a phone has no columns")
        let app = launch("tasks")
        defer { app.terminate() }
        XCTAssertTrue(sideSearch(app).waitForExistence(timeout: 12), "no list")
        // The system's own button.
        let toggle = app.buttons.matching(NSPredicate(format: "identifier CONTAINS[c] 'sidebar' OR label CONTAINS[c] 'sidebar'")).firstMatch
        ready(toggle, "the button for the list").tap()
        for _ in 0..<12 where pageSearch(app).frame.width <= 700 { sleep(1) }
        XCTAssertGreaterThan(pageSearch(app).frame.width, 700, "the list did not go")
        ready(element("task-42", in: app)).tap()
        element("task-panel-42", in: app)
        ready(element("close-task", in: app)).tap()
        XCTAssertTrue(app.descendants(matching: .any)["task-panel-42"].firstMatch.waitForNonExistence(timeout: 12))
        sleep(2)
        XCTAssertGreaterThan(pageSearch(app).frame.width, 700, "the list came back")
        XCTAssertFalse(sideSearch(app).exists && sideSearch(app).isHittable, "the list came back")
    }

    @MainActor private func sideSearch(_ app: XCUIApplication) -> XCUIElement {
        app.searchFields.matching(NSPredicate(format: "placeholderValue == 'Agent or team'")).firstMatch
    }

    @MainActor private func pageSearch(_ app: XCUIApplication) -> XCUIElement {
        app.searchFields.matching(NSPredicate(format: "placeholderValue CONTAINS 'number'")).firstMatch
    }
}
