import BuzzKit
import SwiftUI
import UIKit

/// A software Return still inserts a newline. Only physical keyboard
/// commands send. Keep the same binding and send action as the arrow.
struct TabletField: UIViewRepresentable {
    @Environment(\.composerFocus) private var focusChanged
    @Binding var text: String
    let prompt: String
    let palette: BuzzTheme
    @MainActor final class Handle {
        weak var view: TabletEditor?
        var lastPlacement: String?
    }
    let handle: Handle
    let dictation: Dictation?
    let destination: Destination?
    var hasFiles = false
    let send: () -> Void

    func makeUIView(context: Context) -> TabletEditor {
        let view = TabletEditor()
        handle.view = view
        handle.lastPlacement = dictation?.placed?.id
        view.delegate = view
        view.backgroundColor = .clear
        view.font = UIFontMetrics(forTextStyle: .body).scaledFont(for: .monospacedSystemFont(ofSize: 17, weight: .regular))
        view.adjustsFontForContentSizeCategory = true
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.addSubview(view.placeholder)
        return view
    }

    func updateUIView(_ view: TabletEditor, context: Context) {
        view.focusChanged = { active in focusChanged?.wrappedValue = active }
        view.draft = $text
        view.sendsWithoutText = hasFiles
        view.send = {
            send()
            // Only an overview answer has this binding. Release it after
            // a successful send, including a physical Return.
            if text.isEmpty, focusChanged != nil { handle.view?.resignFirstResponder() }
            if text.isEmpty, let destination { dictation?.cursors[destination] = nil }
        }
        view.speaks = { destination.map { dictation?.isBusy(for: $0) == true } ?? false }
        view.cursorChanged = { cursor in
            if let destination { dictation?.cursors[destination] = cursor }
        }
        view.accessibilityLabel = prompt
        view.textColor = UIColor(palette.typed)
        view.placeholder.text = prompt
        view.placeholder.textColor = UIColor(palette.textDim)
        var cursor: Int?
        if let words = dictation?.placed, words.destination == destination,
            words.id != handle.lastPlacement {
            handle.lastPlacement = words.id
            if view.isFirstResponder { cursor = words.cursor }
        }
        view.applyDraft(text, cursor: cursor)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: TabletEditor, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0, let font = uiView.font else { return nil }
        let measured = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: min(ceil(font.lineHeight * 6), max(24, measured.height)))
    }
}
