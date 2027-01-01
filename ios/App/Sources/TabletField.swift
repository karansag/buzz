import SwiftUI
import UIKit

/// A software Return still inserts a newline. Only physical keyboard
/// commands send. Keep the same binding and send action as the arrow.
struct TabletField: UIViewRepresentable {
    @Binding var text: String
    let prompt: String
    let palette: BuzzTheme
    @MainActor final class Handle {
        weak var view: TabletEditor?
    }
    let handle: Handle
    let send: () -> Void

    func makeUIView(context: Context) -> TabletEditor {
        let view = TabletEditor()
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

    func updateUIView(_ view: TabletEditor, context: Context) {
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

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: TabletEditor, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0, let font = uiView.font else { return nil }
        let measured = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: min(ceil(font.lineHeight * 6), max(24, measured.height)))
    }
}
