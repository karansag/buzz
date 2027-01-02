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
        element("copy-code", in: app).tap()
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

    /// Low data: a picture is not asked for before the tap.
    @MainActor
    func testPictureWaitsForATap() throws {
        try XCTSkipIf(isPad, "one check on the phone")
        let app = launch("exercise-files", "-lowData", "YES")
        defer { app.terminate() }
        element("remove-Photo.png", in: app)
        element("send", in: app).tap()
        let load = app.buttons["Load picture"].firstMatch
        XCTAssertTrue(load.waitForExistence(timeout: 12))
        XCTAssertFalse(app.descendants(matching: .any)["picture-shown"].exists)
        load.tap()
        element("picture-shown", in: app)
    }

    /// The pins above a chat and on the page of all chats, and its search.
    @MainActor
    func testChatsAndPins() {
        let app = launch("chats")
        defer { app.terminate() }
        element("pin-90", in: app)
        element("chat-Dewdrop", in: app)
        if isPad { picture("pad-chats") } else { picture("phone-chats") }

        let field = app.searchFields["Search all your chats"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 12))
        type("GAUGE", into: field, in: app)
        let found = element("chat-Seedling", in: app)
        XCTAssertTrue(app.descendants(matching: .any)["chat-Dewdrop"].waitForNonExistence(timeout: 12))
        if isPad { picture("pad-chats-search") } else { picture("phone-chats-search") }
        // The chat around the message that was found.
        found.tap()
        element("passage-90", in: app)
        if isPad { picture("pad-passage") } else { picture("phone-passage") }
        app.buttons["Open chat"].firstMatch.tap()
        element("pinned-90", in: app).tap()
        XCTAssertTrue(app.navigationBars["Pinned"].waitForExistence(timeout: 12))
        XCTAssertTrue(app.buttons["Unpin"].exists)
        if isPad { picture("pad-pin") } else { picture("phone-pin") }
        app.buttons["Done"].firstMatch.tap()

        element("find-in-chat", in: app).tap()
        let words = app.searchFields["Search the chat with Seedling"].firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 12))
        type("empty it", into: words, in: app)
        element("match-90", in: app)
        if isPad { picture("pad-find") } else { picture("phone-find") }
        app.descendants(matching: .any)["match-90"].firstMatch.tap()
        element("passage-90", in: app)
    }
}
