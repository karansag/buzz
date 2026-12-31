import XCTest

final class Screens: XCTestCase {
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
        let picture = XCTAttachment(
            data: XCUIScreen.main.screenshot().pngRepresentation,
            uniformTypeIdentifier: "public.png"
        )
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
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
                live.tap()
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
        element("tab-Tasks", in: app).tap()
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
        element("screen-alert-Dewdrop", in: app).tap()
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
        element("agent-Dewdrop", in: app).tap()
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
        last.tap()
        _ = element("sample-chat", in: app)
        _ = element("chat-title-Press", in: app)
    }

    @MainActor
    func testCloseWithoutReply() {
        let app = launch("exercise")
        defer { app.terminate() }
        _ = element("sample-waiting", in: app)
        app.buttons["No answer needed"].tap()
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
        let sent = element("message-35", in: app)
        XCTAssertTrue(sent.label.contains("Check the totals"), sent.label)
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
    }

    @MainActor
    private func type(_ text: String, into field: XCUIElement, in app: XCUIApplication) {
        field.tap()
        // A new simulator may present the swipe-typing lesson over the keys.
        let lesson = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Speed up your typing")).firstMatch
        if lesson.waitForExistence(timeout: 2) {
            app.buttons["Continue"].tap()
            XCTAssertTrue(lesson.waitForNonExistence(timeout: 5))
        }
        app.typeText(text)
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
