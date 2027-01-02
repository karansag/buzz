import SwiftUI
import UIKit

class TabletEditor: UITextView, UITextViewDelegate {
    var draft: Binding<String>?
    var send: (() -> Void)?
    /// What the owner says goes along, so the text may be empty.
    var speaks: () -> Bool = { false }
    var sendsWithoutText = false
    var cursorChanged: ((Int) -> Void)?
    let placeholder = UILabel()
    final var composerFocus: Binding<Bool>?

    func textViewDidBeginEditing(_ textView: UITextView) { composerFocus?.wrappedValue = true }
    func textViewDidEndEditing(_ textView: UITextView) { composerFocus?.wrappedValue = false }

    override func layoutSubviews() {
        super.layoutSubviews()
        placeholder.font = font
        placeholder.frame = CGRect(x: 0, y: 0, width: bounds.width, height: ceil(font?.lineHeight ?? 24))
        placeholder.isAccessibilityElement = false
    }

    // Marked characters already went into the draft on each edit. When
    // dictation changes it, unmarking must not write the old text back.
    private var applyingDraft = false

    func applyDraft(_ value: String, cursor: Int? = nil) {
        applyingDraft = true
        defer { applyingDraft = false }
        if text != value || cursor != nil {
            if markedTextRange != nil { unmarkText() }
            if text != value { text = value }
            if let cursor, (0...value.utf16.count).contains(cursor) {
                selectedRange = NSRange(location: cursor, length: 0)
            }
        }
        placeholder.isHidden = !value.isEmpty
    }

    func textViewDidChangeSelection(_ textView: UITextView) {
        if !applyingDraft, isFirstResponder, selectedRange.location != NSNotFound {
            cursorChanged?(selectedRange.upperBound)
        }
    }

    func textViewDidChange(_ textView: UITextView) {
        guard !applyingDraft else { return }
        draft?.wrappedValue = text
        placeholder.isHidden = !text.isEmpty
        invalidateIntrinsicContentSize()
    }

    // Handle physical presses before UITextView consumes Return as text.
    // Leave marked text, shortcuts and the software keyboard to UIKit.
    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var remaining = presses
        for press in presses {
            if let key = press.key, handleKey(key.keyCode, flags: key.modifierFlags) {
                remaining.remove(press)
            }
        }
        if !remaining.isEmpty { super.pressesBegan(remaining, with: event) }
    }

    func handleKey(_ code: UIKeyboardHIDUsage, flags: UIKeyModifierFlags) -> Bool {
        guard markedTextRange == nil else { return false }
        let modifiers = flags.intersection([.shift, .control, .alternate, .command])
        switch code {
        case .keyboardReturnOrEnter, .keypadEnter:
            if modifiers.isEmpty { submit() }
            else if modifiers == .shift { insertText("\n") }
            else { return false }
        case .keyboardEscape where modifiers.isEmpty:
            resignFirstResponder()
        default:
            return false
        }
        return true
    }

    func submit() {
        guard let draft else { return }
        applyDraft(draft.wrappedValue)
        if markedTextRange != nil {
            unmarkText()
            draft.wrappedValue = text
        }
        guard speaks() || sendsWithoutText || !draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        send?()
        // Don't wait for a redraw to clear UIKit's copy. A repeated
        // Return must never restore the text we just queued.
        if draft.wrappedValue.isEmpty {
            text = ""
            placeholder.isHidden = false
        }
    }
}
