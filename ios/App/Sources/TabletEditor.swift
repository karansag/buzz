import SwiftUI
import UIKit

class TabletEditor: UITextView, UITextViewDelegate {
    var draft: Binding<String>?
    var send: (() -> Void)?
    let placeholder = UILabel()

    override func layoutSubviews() {
        super.layoutSubviews()
        placeholder.font = font
        placeholder.frame = CGRect(x: 0, y: 0, width: bounds.width, height: ceil(font?.lineHeight ?? 24))
        placeholder.isAccessibilityElement = false
    }

    func textViewDidChange(_ textView: UITextView) {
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
        if markedTextRange != nil {
            unmarkText()
            draft.wrappedValue = text
        }
        guard !draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        send?()
        // Don't wait for a redraw to clear UIKit's copy. A repeated
        // Return must never restore the text we just queued.
        if draft.wrappedValue.isEmpty {
            text = ""
            placeholder.isHidden = false
        }
    }
}
