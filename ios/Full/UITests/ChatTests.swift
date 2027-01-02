import XCTest

final class ChatTests: XCTestCase {
    /// Send ends the recording, and the message goes out with its words.
    @MainActor
    func testSendWhileSpeaking() {
        let app = launch("exercise-voice")
        defer { app.terminate() }
        element("message-34", in: app)
        let field = element("composer", in: app)
        type("Count", into: field, in: app)
        element("dictate", in: app).tap()
        XCTAssertTrue(app.buttons["Stop dictation"].waitForExistence(timeout: 5))
        element("send", in: app).tap()
        type("Next one", into: field, in: app)
        let sent = app.descendants(matching: .any).matching(identifier: "message-35").firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 40))
        XCTAssertTrue(sent.staticTexts["Count the dusk visits"].exists)
        XCTAssertEqual(field.value as? String, "Next one")
    }

    /// Tables, lists, code and links of a message. "#42" opens the task here.
    @MainActor
    func testText() {
        let app = launch("text")
        defer { app.terminate() }
        let message = element("message-90", in: app)
        XCTAssertTrue(message.staticTexts["Rain at dawn"].exists)
        XCTAssertTrue(message.staticTexts["12.5"].exists)
        XCTAssertLessThanOrEqual(message.frame.maxX, app.frame.maxX)
        if isPad { picture("pad-text") } else { picture("phone-text") }
        ready(element("copy-code", in: app)).tap()
        let link = message.links["#42"].firstMatch
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        link.tap()
        element("task-panel-42", in: app)
    }

    /// A picture and a file wait over the field, go with the words, and open from the chat.
    @MainActor
    func testFiles() {
        let app = launch("exercise-files")
        defer { app.terminate() }
        element("remove-Photo.png", in: app)
        element("waiting-rain.csv", in: app)
        element("attach", in: app)
        type("The meadow at noon", into: element("composer", in: app), in: app)
        if isPad { picture("pad-files") } else { picture("phone-files") }
        element("send", in: app).tap()
        XCTAssertTrue(app.descendants(matching: .any)["remove-rain.csv"].waitForNonExistence(timeout: 12))
        element("file-rain.csv", in: app)
        element("picture-shown", in: app)
        if isPad { picture("pad-files-sent") } else { picture("phone-files-sent") }
        element("file-Image", in: app).tap()
        // Quick Look is Apple's: the name of its button differs between versions.
        let quickLook = NSPredicate(format: "identifier BEGINSWITH 'QL' OR (elementType == %d AND label IN {'Done', 'Close'})", XCUIElement.ElementType.button.rawValue)
        let opened = app.descendants(matching: .any).matching(quickLook).firstMatch.waitForExistence(timeout: 20)
        if isPad { picture("pad-file-open") } else { picture("phone-file-open") }
        if !opened { print(app.debugDescription) } // all of it is invented
        XCTAssertTrue(opened, "Quick Look did not open")
    }
}
