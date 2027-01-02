import XCTest

/// For every test file of the simple app.
extension XCTestCase {
    /// A slow iPad can show an element before a tap can reach it (hit point
    /// {-1, -1}). Wait for that, and say so if it never comes.
    @MainActor @discardableResult func ready(_ item: XCUIElement, _ what: String = "") -> XCUIElement {
        let hittable = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: item)
        if XCTWaiter().wait(for: [hittable], timeout: 30) != .completed {
            XCTFail("\(what.isEmpty ? item.debugDescription.prefix(80).description : what) never hittable in 30 s")
        }
        return item
    }
}

private extension XCTestCase {
    @MainActor
    func launch(_ name: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-buzz-sample", name]
        app.launch()
        return app
    }

    @MainActor
    func element(_ id: String, in app: XCUIApplication) -> XCUIElement {
        let item = app.descendants(matching: .any).matching(identifier: id).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 12), "Missing \(id)")
        return item
    }

    @MainActor
    func checkUsage(sample: String, capture: () -> Void) {
        let app = launch(sample)
        defer { app.terminate() }
        if sample == "usage" {
            let settings = app.buttons["Settings"].firstMatch
            ready(settings).tap()
            let low = ready(element("low-data", in: app))
            let connect = ready(app.buttons["Connect"])
            XCTAssertLessThanOrEqual(connect.frame.maxY, low.frame.minY)
            let old = low.value as? String
            XCTAssertTrue(old == "0" || old == "1")
            for expected in [old == "0" ? "1" : "0", old ?? ""] {
                low.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
                    .withOffset(CGVector(dx: -24, dy: 0)).tap()
                let changed = expectation(for: NSPredicate(format: "value == %@", expected), evaluatedWith: low)
                wait(for: [changed], timeout: 8)
            }
            ready(app.buttons["Done"]).tap()
            XCTAssertTrue(low.waitForNonExistence(timeout: 10))
        }
        ready(element("tab-Usage", in: app)).tap()
        _ = element("limits-anthropic", in: app)
        let codex = element("usage-openai", in: app)
        ready(codex).tap()
        _ = element("limits-openai", in: app)
        let session = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "5-hour", "94%")
        ).firstMatch
        XCTAssertTrue(session.waitForExistence(timeout: 8))
        capture()
        ready(element("usage-google", in: app)).tap()
        _ = element("limits-google", in: app)
        let expired = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "Unknown", "Reset since last update")
        ).firstMatch
        XCTAssertTrue(expired.waitForExistence(timeout: 8))
    }

    // The stand-in publishes 35 only after the same send is retried.
    // On timeout record what the phone still shows, without logging the draft.
    @MainActor
    func confirmedMessage(in app: XCUIApplication) -> XCUIElement? {
        let items = app.descendants(matching: .any)
        let sent = items.matching(identifier: "message-35").firstMatch
        if sent.waitForExistence(timeout: 30) { return sent }
        picture("missing-confirmation")
        let field = items.matching(identifier: "composer").firstMatch
        let hasDraft = field.exists && !(field.value as? String ?? "").isEmpty
        let statuses = ["Queued", "Sending…", "Delivery unconfirmed", "Not sent", "Received by the hub"]
        let bubble = items.matching(NSPredicate(format: "label CONTAINS %@ OR label CONTAINS %@",
                                               "Check the totals", "Dawn")).firstMatch
        let label = bubble.exists ? bubble.label : ""
        let state = statuses.first { label.contains($0) } ?? (label.isEmpty ? "no bubble" : "bubble without status")
        XCTFail("Missing message-35. Draft present: \(hasDraft). Outbox: \(state).")
        return nil
    }

    @MainActor
    func picture(_ name: String) {
        let picture = XCTAttachment(
            data: XCUIScreen.main.screenshot().pngRepresentation,
            uniformTypeIdentifier: "public.png"
        )
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor
    func type(_ text: String, into field: XCUIElement, in app: XCUIApplication) {
        ready(field, "the field").tap()
        // A new simulator may present the swipe-typing lesson over the keys.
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

final class Screens: XCTestCase {
    @MainActor
    func testUsage() {
        checkUsage(sample: "usage") { picture("usage") }
        checkUsage(sample: "light") { picture("light-usage") }
        checkUsage(sample: "large") { picture("large-usage") }
    }

    @MainActor
    func testSampleScreens() {
        let connect = launch("connect")
        _ = element("sample-connect", in: connect)
        picture("connect")
        connect.terminate()

        for light in [false, true] {
            let app = launch(light ? "light" : "agents")
            _ = element("agent-Dewdrop", in: app)
            picture(light ? "light-agents" : "agents")
            app.terminate()
        }
    }

    @MainActor
    func testChatPictures() {
        for light in [false, true] {
            let app = launch(light ? "light-chat" : "chat")
            let live = element("sample-chat", in: app)
            let last = element("message-34", in: app)
            let box = element("composer", in: app)
            XCTAssertLessThan(box.frame.minY - last.frame.maxY, 54)
            picture(light ? "light-chat" : "chat")
            if !light {
                ready(live).tap()
                _ = element("sample-screen", in: app)
                picture("screen")
            }
            app.terminate()
        }

    }

    @MainActor
    func testWaitingAndTasks() {
        let app = launch("waiting")
        _ = element("sample-waiting", in: app)
        picture("waiting")
        ready(element("tab-Tasks", in: app)).tap()
        let task = element("task-42", in: app)
        picture("tasks")
        task.tap()
        _ = element("sample-thread", in: app)
        picture("thread")
        app.terminate()
    }

    @MainActor
    func testScreenAlert() {
        let app = launch("waiting")
        defer { app.terminate() }
        ready(element("screen-alert-Dewdrop", in: app)).tap()
        _ = element("sample-screen", in: app)
    }

    @MainActor
    func testReadingSizes() async throws {
        let app = launch("large")
        _ = element("agent-Dewdrop", in: app)
        picture("large")
        app.terminate()

        let chat = launch("chat")
        defer {
            XCUIDevice.shared.orientation = .portrait
            chat.terminate()
        }
        _ = element("message-34", in: chat)
        XCUIDevice.shared.orientation = .landscapeLeft
        for _ in 0..<50 {
            if chat.frame.width > chat.frame.height { break }
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTAssertGreaterThan(chat.frame.width, chat.frame.height)
        XCTAssertTrue(element("composer", in: chat).isHittable)
        picture("landscape")
    }

    @MainActor
    func testFirstAgentOpens() {
        let app = launch("agents")
        defer { app.terminate() }
        ready(element("agent-Dewdrop", in: app)).tap()
        _ = element("message-34", in: app)
        _ = element("chat-title-Dewdrop", in: app)
    }

    @MainActor
    func testLastAgentOpensAfterScrolling() {
        let app = launch("agents")
        defer { app.terminate() }
        _ = element("agent-Dewdrop", in: app)
        let last = app.descendants(matching: .any).matching(identifier: "agent-Press").firstMatch
        for _ in 0..<10 {
            if last.exists && last.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(last.exists && last.isHittable)
        ready(last).tap()
        _ = element("sample-chat", in: app)
        _ = element("chat-title-Press", in: app)
    }

    @MainActor
    func testCloseWithoutReply() {
        let app = launch("exercise")
        defer { app.terminate() }
        _ = element("sample-waiting", in: app)
        ready(app.buttons["No answer needed"]).tap()
        app.buttons["Close question"].tap()
        _ = element("waiting-empty", in: app)
    }

    @MainActor
    func testWriteThroughLostResponse() {
        let app = launch("exercise-chat")
        defer { app.terminate() }
        let last = element("message-34", in: app)
        let field = element("composer", in: app)
        type("Check the totals", into: field, in: app)
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        XCTAssertTrue(last.isHittable && field.isHittable)
        XCTAssertLessThanOrEqual(last.frame.maxY, field.frame.minY + 1)
        XCTAssertLessThanOrEqual(field.frame.maxY, keyboard.frame.minY + 1)
        picture("keyboard")
        element("send", in: app).tap()

        // Only a retry with the original client ID and text can return
        // message 35. A pending bubble never has a server identifier.
        guard let sent = confirmedMessage(in: app) else { return }
        XCTAssertTrue(sent.label.contains("Check the totals"), sent.label)
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
        checkNoGap(from: "message-34", to: "message-35", in: app)
    }

    @MainActor
    func testAnswer() {
        let app = launch("exercise")
        defer { app.terminate() }
        _ = element("sample-waiting", in: app)
        let answer = element("composer", in: app)
        type("Include dusk", into: answer, in: app)
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["tab-Tasks"].exists)
        element("send", in: app).tap()
        _ = element("waiting-empty", in: app)
        element("tab-Agents", in: app).tap()
        let row = element("agent-Dewdrop", in: app)
        XCTAssertTrue(row.label.contains("Include dusk"), row.label)
    }

    @MainActor
    func testWriteComment() {
        let app = launch("exercise-thread")
        defer { app.terminate() }
        let comment = element("composer", in: app)
        type("Ready for review", into: comment, in: app)
        element("send", in: app).tap()
        let posted = element("comment-71", in: app)
        XCTAssertTrue(posted.label.contains("Ready for review"), posted.label)
    }
}

final class Tablet: XCTestCase {
    @MainActor
    func testUsage() {
        checkUsage(sample: "usage") { picture("pad-usage") }
    }

    @MainActor
    private func rotate(_ app: XCUIApplication, wide: Bool) async throws {
        XCUIDevice.shared.orientation = wide ? .landscapeLeft : .portrait
        for _ in 0..<50 {
            if (app.frame.width > app.frame.height) == wide { return }
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTFail("Rotation did not complete")
    }

    @MainActor
    func testColumns() async throws {
        let app = launch("agents")
        defer {
            XCUIDevice.shared.orientation = .portrait
            app.terminate()
        }
        // XCTest can record a launch timeout, then skip every tap without
        // stopping the test, even if the app eventually reaches the foreground.
        guard testRun?.failureCount == 0, app.state == .runningForeground else {
            XCTFail("iPad app did not complete launch in the foreground")
            return
        }
        try await rotate(app, wide: false)
        let agent = element("agent-Dewdrop", in: app)
        ready(agent).tap()
        let message = element("message-34", in: app)
        XCTAssertLessThanOrEqual(agent.frame.maxX, message.frame.minX)
        picture("pad-agents")
        try await rotate(app, wide: true)
        element("tab-Tasks", in: app).tap()
        let task = element("task-42", in: app)
        task.tap()
        let comment = element("comment-71", in: app)
        XCTAssertLessThanOrEqual(task.frame.maxX, comment.frame.minX)
        picture("pad-tasks")
        element("tab-Waiting", in: app).tap()
        let alert = element("screen-alert-Dewdrop", in: app)
        alert.tap()
        let live = element("sample-screen", in: app)
        XCTAssertLessThanOrEqual(alert.frame.maxX, live.frame.minX)
        picture("pad-waiting")
    }

    /// The marked message is about in the middle, and so is the column.
    @MainActor
    private func checkMark(_ app: XCUIApplication, wide: Bool) async throws {
        let marked = element("passage-1290", in: app)
        var height = CGFloat.nan
        for _ in 0..<12 {
            height = marked.frame.midY / app.frame.height
            if 0.3...0.7 ~= height { break }
            try await Task.sleep(for: .seconds(1))
        }
        print("MARK wide \(wide): \(height), middle \(marked.frame.midX) of \(app.frame.width)")
        XCTAssertTrue(0.3...0.7 ~= height, "Wide \(wide): at \(height) of the height, \(marked.frame)")
        XCTAssertLessThanOrEqual(marked.frame.width, 860)
        XCTAssertEqual(marked.frame.midX, app.frame.midX, accuracy: 5, "Wide \(wide): beside the middle")
    }

    /// Without any turn: opened upright and opened wide.
    @MainActor
    func testPassageOpensAtItsMessage() async throws {
        defer { XCUIDevice.shared.orientation = .portrait }
        for wide in [false, true] {
            XCUIDevice.shared.orientation = wide ? .landscapeLeft : .portrait
            let app = launch("passage")
            try await rotate(app, wide: wide)
            try await checkMark(app, wide: wide)
            app.terminate()
        }
    }

    /// Earlier ones come in above, later ones below: what is in sight stays there.
    @MainActor
    func testPassageLoadsMore() async throws {
        let app = launch("passage-pages")
        defer { app.terminate() }
        let all = app.descendants(matching: .any)
        _ = element("passage-80", in: app)
        try await Task.sleep(for: .seconds(3))
        for (name, edge, next) in [("Earlier messages", 61, 60), ("Later messages", 100, 101)] {
            let button = app.buttons[name].firstMatch, row = all["message-\(edge)"].firstMatch
            for _ in 0..<20 where !button.exists || !button.isHittable {
                if edge == 61 { app.swipeDown() } else { app.swipeUp() }
            }
            try await Task.sleep(for: .seconds(2))
            let before = row.frame.minY
            button.tap()
            XCTAssertTrue(all["message-\(next)"].firstMatch.waitForExistence(timeout: 12), "Nothing came")
            try await Task.sleep(for: .seconds(2))
            print("EDGE \(name): \(before) to \(row.frame.minY)")
            XCTAssertEqual(row.frame.minY, before, accuracy: 5, name)
        }
    }

    /// The newest message cannot stand in the middle. It is in sight, and a finger wins at once.
    @MainActor
    func testPassageAtTheEnd() async throws {
        let app = launch("passage-end")
        defer { app.terminate() }
        let marked = element("passage-200", in: app)
        app.swipeDown()
        try await Task.sleep(for: .seconds(3))
        let moved = marked.exists ? marked.frame.minY : .infinity
        print("END after the swipe: \(moved) of \(app.frame.height)")
        XCTAssertGreaterThan(moved, app.frame.height, "It came back to the message")
    }

    /// The chat around an older message: its lines are not as wide as the screen.
    @MainActor
    func testPassageOnAWideScreen() async throws {
        let app = launch("passage")
        defer {
            XCUIDevice.shared.orientation = .portrait
            app.terminate()
        }
        // At once, while it may still move to its place. Then back.
        for wide in [true, false] {
            try await rotate(app, wide: wide)
            try await checkMark(app, wide: wide)
            if wide { picture("pad-passage") }
        }

        // The owner goes on: now what they read stays in sight, not the marked one.
        // First short messages, then a part of one that is longer than the screen.
        let all = app.descendants(matching: .any)
        for long in [false, true] {
            try await rotate(app, wide: false)
            if !long { app.swipeUp(velocity: .slow) }
            try await Task.sleep(for: .seconds(2))
            let rows = long ? [all.matching(NSPredicate(format: "label BEGINSWITH 'Gauge 20 gave'")).firstMatch]
                : (1282...1299).filter { $0 % 3 != 1 }.map { all["message-\($0)"].firstMatch }
            func height(_ row: XCUIElement) -> CGFloat { row.frame.midY / app.frame.height }
            let row = try XCTUnwrap(rows.filter(\.exists).min { abs(height($0) - 0.5) < abs(height($1) - 0.5) }, "Long \(long): nothing to read")
            // Pull it to the middle, without a throw at the end.
            for _ in 0..<12 where !(0.35...0.65 ~= height(row)) {
                let way = min(0.35, max(-0.35, 0.5 - height(row)))
                let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5 - way / 2))
                start.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5 + way / 2)),
                            withVelocity: .slow, thenHoldForDuration: 0.3)
            }
            print("ROW long \(long) \(row.label.prefix(20)) before: \(height(row))")
            XCTAssertTrue(0.2...0.8 ~= height(row), "Long \(long): no row near the middle")
            try await rotate(app, wide: true)
            try await Task.sleep(for: .seconds(2))
            print("ROW long \(long) after: \(height(row)), left \(row.frame.minX)")
            XCTAssertTrue(0.05...0.95 ~= height(row), "Long \(long): at \(height(row)) of the height")
            if !long { XCTAssertEqual(row.frame.minX, (app.frame.width - 860) / 2, accuracy: 5) }
        }
    }

    @MainActor
    private func checkRow(_ row: XCUIElement, after step: String, line: UInt = #line) {
        let start = ProcessInfo.processInfo.systemUptime
        let visible = row.wait(for: \.isHittable, toEqual: true, timeout: 15)
        let end = ProcessInfo.processInfo.systemUptime
        print("Row after \(step) hittable=\(visible) lookup seconds=\(end - start)")
        if !visible {
            let frame = row.frame
            print("Frame lookup seconds=\(ProcessInfo.processInfo.systemUptime - end)")
            XCTFail("Row after \(step) at \(frame)", line: line)
        }
    }

    @MainActor
    func testListSurvivesDetailAndResize() async throws {
        let app = launch("resize")
        continueAfterFailure = true
        defer {
            XCUIDevice.shared.orientation = .portrait
            app.terminate()
        }
        try await rotate(app, wide: false)
        _ = element("agent-Dewdrop", in: app)
        ready(app.buttons["Search"]).tap()
        let search = app.textFields.firstMatch
        type("e", into: search, in: app)
        let last = app.descendants(matching: .any).matching(identifier: "agent-Press").firstMatch
        for _ in 0..<10 {
            if last.exists && last.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(last.exists && last.isHittable)
        last.tap()
        _ = element("chat-title-Press", in: app)
        try await rotate(app, wide: true)
        checkRow(last, after: "rotation")
        try await rotate(app, wide: false)
        element("back-to-list", in: app).tap()
        XCTAssertEqual((search.value as? String)?.lowercased(), "e")
        checkRow(last, after: "Back")
    }

    @MainActor
    func testResizeAndSend() async throws {
        let app = launch("exercise-resize")
        continueAfterFailure = true
        defer {
            XCUIDevice.shared.orientation = .portrait
            app.terminate()
        }
        try await rotate(app, wide: true)
        ready(element("agent-Dewdrop", in: app)).tap()
        let field = element("composer", in: app)
        type("Dawn\nDusk", into: field, in: app)
        XCTAssertEqual(field.value as? String, "Dawn\nDusk")
        try await rotate(app, wide: false)
        let back = element("back-to-list", in: app)
        XCTAssertEqual(field.value as? String, "Dawn\nDusk")
        XCTAssertLessThan(field.frame.width, 390)
        picture("pad-narrow")
        back.tap()
        element("agent-Dewdrop", in: app).tap()
        try await rotate(app, wide: true)
        XCTAssertTrue(element("agent-Dewdrop", in: app).isHittable)
        XCTAssertEqual(field.value as? String, "Dawn\nDusk")
        element("send", in: app).tap()
        XCTAssertTrue((field.value as? String ?? "").isEmpty, "Sent draft still in the field")
        // ExerciseHub drops the first response. It publishes the message
        // only after seeing the identical client ID and content on retry.
        try await rotate(app, wide: false)
        guard let sent = confirmedMessage(in: app) else { return }
        XCTAssertTrue(sent.label.contains("Dawn") && sent.label.contains("Dusk"))
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
    }
}
