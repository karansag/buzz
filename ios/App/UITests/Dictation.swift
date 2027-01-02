import XCTest

/// The simulator has no microphone: a saved sound takes its place.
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
    func picture(_ name: String) {
        let picture = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        picture.name = "buzz-\(name)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    @MainActor
    func type(_ text: String, into field: XCUIElement, in app: XCUIApplication) {
        ready(field, "the field").tap()
        let lesson = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Speed up your typing")).firstMatch
        if lesson.waitForExistence(timeout: 2) {
            app.buttons["Continue"].tap()
            XCTAssertTrue(lesson.waitForNonExistence(timeout: 5))
        }
        app.typeText(text)
        let typed = NSPredicate(format: "value CONTAINS[c] %@", text)
        wait(for: [expectation(for: typed, evaluatedWith: field)], timeout: 12)
    }

    /// Start, and wait until the microphone is open.
    @MainActor
    func speak(in app: XCUIApplication) {
        element("dictate", in: app).tap()
        XCTAssertTrue(app.buttons["Stop dictation"].waitForExistence(timeout: 5))
    }

    @MainActor
    func checkReadStopAndDictate(takePicture: Bool) {
        let app = launch("exercise-listen")
        defer { app.terminate() }
        let row = element("message-34", in: app)
        XCTAssertTrue(app.buttons["Dictate"].waitForExistence(timeout: 10))
        for manual in [true, false] {
            row.press(forDuration: 1)
            let read = app.buttons["Read aloud"]
            XCTAssertTrue(read.waitForExistence(timeout: 8))
            read.tap()
            let stop = element("stop-reading", in: app)
            if manual && takePicture { picture("reading") }
            if manual { stop.tap() } else { speak(in: app) }
            XCTAssertTrue(stop.waitForNonExistence(timeout: 5))
            XCTAssertFalse(app.staticTexts["Could not read the message. Try again."].exists)
        }
        element("dictate", in: app).tap()
        let play = app.buttons["Play recording"]
        XCTAssertTrue(play.waitForExistence(timeout: 12))
        play.tap()
        let stop = app.buttons["Stop recording playback"]
        XCTAssertTrue(stop.waitForExistence(timeout: 5))
        stop.tap()
        XCTAssertTrue(play.waitForExistence(timeout: 12))
        XCTAssertFalse(app.staticTexts["Could not play this recording."].exists)
    }
}

extension Tablet {
    @MainActor func testReadStopAndDictate() { checkReadStopAndDictate(takePicture: false) }
}

final class Dictation: XCTestCase {
    @MainActor func testReadStopAndDictate() { checkReadStopAndDictate(takePicture: true) }

    /// The hub is busy, then fails once. The words come all the same, at the
    /// end of what was typed, and nothing is sent.
    @MainActor
    func testWordsComeIntoTheDraft() {
        let app = launch("exercise-voice")
        defer { app.terminate() }
        _ = element("message-34", in: app)
        let field = element("composer", in: app)
        type("Count", into: field, in: app)
        speak(in: app)
        picture("dictating")
        element("dictate", in: app).tap()
        wait(for: [expectation(for: NSPredicate(format: "value == %@", "Count the dusk visits"), evaluatedWith: field)], timeout: 20)
        XCTAssertTrue(element("send", in: app).isEnabled)
        XCTAssertFalse(app.descendants(matching: .any)["recording"].exists)
        // The cursor is after the words.
        app.typeText(" today")
        wait(for: [expectation(for: NSPredicate(format: "value == %@", "Count the dusk visits today"), evaluatedWith: field)], timeout: 12)
        XCTAssertEqual(field.value as? String, "Count the dusk visits today")
        XCTAssertFalse(app.descendants(matching: .any)["message-35"].exists)
        picture("dictated")
    }

    /// Send while speaking: the field is free at once, and the message goes out
    /// by itself when it has its words. The next text does not mix with it.
    @MainActor
    func testSendWhileSpeaking() {
        let app = launch("exercise-voice")
        defer { app.terminate() }
        _ = element("message-34", in: app)
        let field = element("composer", in: app)
        type("Count", into: field, in: app)
        speak(in: app)
        element("send", in: app).tap()
        XCTAssertTrue(app.buttons["Stop dictation"].waitForNonExistence(timeout: 5))
        wait(for: [expectation(for: NSPredicate(format: "value != %@", "Count"), evaluatedWith: field)], timeout: 5)
        type("Next one", into: field, in: app)
        // The sample hub takes the message only with the text of the first try.
        let sent = app.descendants(matching: .any).matching(identifier: "message-35").firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 40))
        XCTAssertTrue(sent.label.contains("Count the dusk visits"), sent.label)
        XCTAssertEqual(field.value as? String, "Next one")
        XCTAssertFalse(app.descendants(matching: .any)["message-36"].exists)
    }

    /// Stop first, then Send with an empty field, while the hub is busy for long.
    @MainActor
    func testSendWhileTheWordsAreWrittenDown() {
        let app = launch("exercise-voice-slow")
        defer { app.terminate() }
        _ = element("message-34", in: app)
        XCTAssertFalse(element("send", in: app).isEnabled)
        speak(in: app)
        ready(element("dictate", in: app)).tap()
        XCTAssertTrue(app.buttons["Writing down what you said"].waitForExistence(timeout: 5))
        XCTAssertTrue(element("send", in: app).isEnabled)
        element("send", in: app).tap()
        XCTAssertTrue(app.staticTexts["Writing down, then sending…"].waitForExistence(timeout: 5))
        XCTAssertFalse(element("send", in: app).isEnabled)
        XCTAssertTrue(element("dictate", in: app).isEnabled)
        picture("speaking-sent")
        let sent = app.descendants(matching: .any).matching(identifier: "message-35").firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 90))
        XCTAssertTrue(sent.label.contains("the dusk visits"), sent.label)
    }

    @MainActor
    func testAnswerBySpeaking() {
        let app = launch("exercise")
        defer { app.terminate() }
        _ = element("sample-waiting", in: app)
        speak(in: app)
        ready(element("send", in: app)).tap()
        XCTAssertTrue(app.descendants(matching: .any)["waiting-empty"].waitForExistence(timeout: 40))
        element("tab-Agents", in: app).tap()
        let row = element("agent-Dewdrop", in: app)
        XCTAssertTrue(row.label.contains("the dusk visits"), row.label)
    }

    @MainActor
    func testCommentBySpeaking() {
        let app = launch("exercise-thread")
        defer { app.terminate() }
        _ = element("sample-thread", in: app)
        speak(in: app)
        ready(element("send", in: app)).tap()
        let posted = app.descendants(matching: .any).matching(identifier: "comment-71").firstMatch
        XCTAssertTrue(posted.waitForExistence(timeout: 40))
        XCTAssertTrue(posted.label.contains("the dusk visits"), posted.label)
    }

    /// A reply is sent, and its spoken words come late. The field says again
    /// for whom they are, and there they go. The sample hub refuses others.
    @MainActor
    func testLateWordsSayWhoGetsThem() {
        checkLateWords("before") { app in
            picture("late-words")
            element("send", in: app).tap()
            // The words take more than 20 seconds. Each look costs the app time,
            // and on a slow machine one of many can hang for good.
            RunLoop.current.run(until: .now + 22)
        }
    }

    /// The same, and the words are in the field already.
    @MainActor
    func testSendAfterTheLateWords() {
        checkLateWords("after") { app in
            let words = NSPredicate(format: "value == %@", "the dusk visits")
            wait(for: [expectation(for: words, evaluatedWith: element("composer", in: app))], timeout: 90)
            RunLoop.current.run(until: .now + 5)
            element("send", in: app).tap()
        }
    }

    /// The same, and the words come while the finger is on Send: the sample hub
    /// is busy for about 24 seconds.
    @MainActor
    func testSendWhileTheLateWordsCome() {
        checkLateWords("while") { app in
            RunLoop.current.run(until: .now + 15)
            let field = element("composer", in: app), send = element("send", in: app)
            print("late: before the finger is down:", field.value ?? "-", "|", send.label)
            send.press(forDuration: 15)
        }
    }

    /// Speaks a reply whose words do not come, sends its text, and asks for
    /// the words again. Then `tapSend`, and the words must be on the thread.
    @MainActor
    private func checkLateWords(_ order: String, tapSend: (XCUIApplication) -> Void) {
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
        _ = element("comment-71", in: app)
        checkNoGap(from: "comment-70", to: "comment-71", in: app)
        wait("Dewdrop") // an empty field: the usual one
        XCTAssertFalse(app.descendants(matching: .any)["reply-bar"].exists)
        again.tap()
        wait("Almanac")
        _ = element("reply-bar", in: app)
        XCTAssertFalse(app.buttons["reply-drop"].exists)
        tapSend(app)
        let posted = app.descendants(matching: .any).matching(identifier: "comment-72").firstMatch
        let came = posted.waitForExistence(timeout: 60)
        // How it ended, whatever happened.
        switch order { // literal names: the exporter reads them here
        case "before": picture("late-end-before")
        case "after": picture("late-end-after")
        default: picture("late-end-while")
        }
        let field = app.descendants(matching: .any)["composer"].firstMatch, send = app.descendants(matching: .any)["send"].firstMatch
        let state = "field '\(field.exists ? String(describing: field.value ?? "-") : "missing")', \(readers.exists ? readers.label : "no name"), "
            + "button '\(send.exists ? send.label : "missing")' \(send.exists && send.isEnabled ? "on" : "off"), "
            + "notes \(app.staticTexts.allElementsBoundByIndex.map(\.label).filter { $0.contains("sent") || $0.contains("Sending") || $0.contains("Writing") || $0.contains("written") })"
        print("late: \(order):", came ? "came" : "did not come", state)
        XCTAssertTrue(came, state)
        XCTAssertTrue(posted.label.contains("the dusk visits"), posted.label)
        checkNoGap(from: "comment-71", to: "comment-72", in: app)
    }

    @MainActor
    func testNoToTheMicrophone() {
        let app = launch("exercise-silent")
        defer { app.terminate() }
        ready(element("dictate", in: app)).tap()
        _ = element("dictation-problem", in: app)
        XCTAssertTrue(app.buttons["Open Settings"].exists)
        app.buttons["OK"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Open Settings"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(element("dictate", in: app).isEnabled)
    }
}
