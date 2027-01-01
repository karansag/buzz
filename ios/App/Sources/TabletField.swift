import SwiftUI
import UIKit

/// A software Return still inserts a newline. Only physical keyboard
/// commands send. Keep the same binding and send action as the arrow.
struct TabletField: UIViewRepresentable {
    @Binding var text: String
    let prompt: String
    let palette: BuzzTheme
    @MainActor final class Handle {
        weak var view: Editor?
    }
    let handle: Handle
    let send: () -> Void

    func makeUIView(context: Context) -> Editor {
        let view = Editor()
        handle.view = view
        view.delegate = view
        view.backgroundColor = .clear
        view.font = .preferredFont(forTextStyle: .body)
        view.adjustsFontForContentSizeCategory = true
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.addSubview(view.placeholder)
        return view
    }

    func updateUIView(_ view: Editor, context: Context) {
        view.draft = $text
        view.send = send
        view.accessibilityLabel = prompt
        view.textColor = UIColor(palette.typed)
        view.placeholder.text = prompt
        view.placeholder.textColor = UIColor(palette.textDim)
        view.placeholder.isHidden = !text.isEmpty
        if view.text != text && (text.isEmpty || view.markedTextRange == nil) {
            view.text = text
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: Editor, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0, let font = uiView.font else { return nil }
        let measured = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: min(ceil(font.lineHeight * 6), max(24, measured.height)))
    }

    final class Editor: UITextView, UITextViewDelegate {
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
                guard markedTextRange == nil, let key = press.key else { continue }
                let modifiers = key.modifierFlags.intersection([.shift, .control, .alternate, .command])
                switch key.keyCode {
                case .keyboardReturnOrEnter, .keypadEnter:
                    if modifiers.isEmpty { submit() }
                    else if modifiers == .shift { insertText("\n") }
                    else { continue }
                case .keyboardEscape where modifiers.isEmpty:
                    resignFirstResponder()
                default:
                    continue
                }
                remaining.remove(press)
            }
            if !remaining.isEmpty { super.pressesBegan(remaining, with: event) }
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
}
