import SwiftUI
import UIKit
import XCTest

// The simulator's software keyboard does not reliably generate UIPress
// events. Exercise the same editor and HID handler used by pressesBegan.
private final class ProbeEditor: TabletEditor {
    var leftField = false
    var composing = false

    override func resignFirstResponder() -> Bool {
        leftField = true
        return true
    }

    override func unmarkText() {
        composing = false
        textViewDidChange(self)
    }

    override var markedTextRange: UITextRange? {
        composing ? textRange(from: beginningOfDocument, to: endOfDocument) : nil
    }
}

@MainActor private final class TestDraft {
    var draft = "Dawn"
    var focused = false
    var sent: [String] = []
}

extension Tablet {
    @MainActor
    func testAnswerFocus() {
        let editor = ProbeEditor()
        let state = TestDraft()
        editor.composerFocus = Binding(get: { state.focused }, set: { state.focused = $0 })
        editor.textViewDidBeginEditing(editor)
        XCTAssertTrue(state.focused)
        editor.textViewDidEndEditing(editor)
        XCTAssertFalse(state.focused)
    }

    @MainActor
    func testDictationDuringComposition() {
        let editor = ProbeEditor()
        editor.delegate = editor
        let state = TestDraft()
        editor.draft = Binding(get: { state.draft }, set: { state.draft = $0 })
        editor.text = state.draft
        editor.composing = true
        state.draft = "Dawn chorus"
        editor.applyDraft(state.draft, cursor: state.draft.utf16.count)
        XCTAssertNil(editor.markedTextRange)
        XCTAssertEqual(state.draft, "Dawn chorus")
        editor.insertText("!")
        XCTAssertEqual(state.draft, "Dawn chorus!")
    }

    @MainActor
    func testEditorKeys() {
        let editor = ProbeEditor()
        editor.delegate = editor
        let state = TestDraft()
        editor.draft = Binding(get: { state.draft }, set: { state.draft = $0 })
        editor.send = {
            state.sent.append(state.draft)
            state.draft = ""
        }
        editor.text = state.draft
        editor.selectedRange = NSRange(location: 4, length: 0)
        editor.composing = true
        XCTAssertNotNil(editor.markedTextRange)
        // UIKit may call resignFirstResponder during setup. Count only the keys.
        editor.leftField = false
        XCTAssertFalse(editor.handleKey(.keyboardReturnOrEnter, flags: []))
        XCTAssertFalse(editor.handleKey(.keyboardEscape, flags: []))
        XCTAssertFalse(editor.leftField)
        editor.composing = false
        XCTAssertFalse(editor.handleKey(.keyboardReturnOrEnter, flags: .command))
        XCTAssertTrue(editor.handleKey(.keyboardReturnOrEnter, flags: .shift))
        XCTAssertEqual(editor.text, "Dawn\n")
        XCTAssertEqual(state.draft, "Dawn\n")
        editor.leftField = false
        XCTAssertTrue(editor.handleKey(.keyboardEscape, flags: []))
        XCTAssertTrue(editor.leftField)
        XCTAssertEqual(state.draft, "Dawn\n")
        XCTAssertTrue(state.sent.isEmpty)
        XCTAssertTrue(editor.handleKey(.keyboardReturnOrEnter, flags: []))
        XCTAssertTrue(editor.text.isEmpty && state.draft.isEmpty)
        XCTAssertTrue(editor.handleKey(.keyboardReturnOrEnter, flags: []))
        XCTAssertEqual(state.sent, ["Dawn\n"])
    }
}
