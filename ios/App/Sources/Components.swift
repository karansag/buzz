import BuzzKit
import SwiftUI

extension EnvironmentValues {
    @Entry var composerFocus: Binding<Bool>?
    /// Where the button in front of a text field puts files.
    @Entry var attachPlace: AttachPlace? = nil
}

extension View {
    func inputSurface(_ palette: BuzzTheme, radius: CGFloat) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius)
        return foregroundStyle(palette.typed).background(palette.well, in: shape)
            .overlay { shape.strokeBorder(palette.accentDim, lineWidth: 1) }
    }
}

struct Composer: View {
    @Environment(\.buzz) private var palette
    let prompt: String
    @Binding var text: String
    /// For the microphone, and where its words go.
    var dictation: Dictation?
    var destination: Destination?
    var readers: CommentReaders?
    /// Files go without words, too.
    var hasFiles = false
    let send: () -> Void
    @Environment(\.composerFocus) private var focusChanged
    @Environment(\.attachPlace) private var attachPlace
    @FocusState private var focused: Bool
    @State private var editor = TabletField.Handle()
    @State private var selection: TextSelection?

    var body: some View {
        let empty = !hasFiles && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        // Send takes along what the owner says, also without a typed text.
        let speaks = destination.map { dictation?.isBusy(for: $0) == true } ?? false
        let opens = destination.map { dictation?.isOpening(for: $0) == true } ?? false
        let adds = destination.map { attachPlace?.hub.drafts.adding[$0] != nil } ?? false
        let waits = opens || adds || (empty && !speaks)
        HStack(alignment: .bottom, spacing: 6) {
            if let attachPlace { AttachButton(place: attachPlace) }
            Group {
                if UIDevice.current.userInterfaceIdiom == .pad {
                    TabletField(text: $text, prompt: prompt, palette: palette, handle: editor,
                                dictation: dictation, destination: destination, hasFiles: hasFiles, send: send)
                } else {
                    TextField(
                        prompt, text: $text, selection: $selection, prompt: Text(prompt).foregroundColor(palette.textDim), axis: .vertical
                    )
                    .focused($focused)
                    .onChange(of: focused) { _, active in focusChanged?.wrappedValue = active }
                    .lineLimit(1...6)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .inputSurface(palette, radius: 12)
            .accessibilityIdentifier("composer")
            .onChange(of: selection) { _, next in
                // Without the focus there is no cursor: the last one stays.
                guard let destination, case .selection(let range)? = next?.indices, range.upperBound <= text.endIndex else { return }
                dictation?.cursors[destination] = range.upperBound.utf16Offset(in: text)
            }
            .onChange(of: dictation?.placed) { _, words in
                guard focused, let words, words.destination == destination, words.cursor <= text.utf16.count else { return }
                selection = TextSelection(insertionPoint: String.Index(utf16Offset: words.cursor, in: text))
            }
            if let dictation, let destination, dictation.isOffered { MicButton(dictation: dictation, destination: destination, readers: readers) }
            Button {
                // A cursor may not point into a text that is gone.
                selection = nil
                if let view = editor.view { view.submit() } else { send() }
                if text.isEmpty {
                    focused = false
                    if let destination { dictation?.cursors[destination] = nil }
                }
            } label: {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: 33))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel(speaks ? "Stop dictation and send" : "Send")
            .accessibilityIdentifier("send")
            .buttonStyle(.borderless)
            .disabled(waits)
            .opacity(waits ? 0.45 : 1)
        }
    }
}

struct Notice: View {
    @Environment(\.buzz) private var palette
    let message: String
    var retry: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(message, systemImage: "exclamationmark.triangle")
                .font(.callout)
                .fixedSize(horizontal: false, vertical: true)
            if let retry {
                Button("Try again", action: retry)
                    .buttonStyle(.bordered)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(palette.alert.opacity(0.12))
    }
}

struct TimeLabel: View {
    @Environment(\.buzz) private var palette
    let date: Date

    var body: some View {
        TimelineView(.everyMinute) { tick in
            let minutes = max(0, Int(tick.date.timeIntervalSince(date) / 60))
            let label =
                minutes < 1
                ? "now"
                : minutes < 60
                    ? "\(minutes) min"
                    : minutes < 1440 ? "\(minutes / 60) hr" : "\(minutes / 1440) d"
            Text(label).font(.system(.caption, design: .monospaced))
        }
        .foregroundStyle(palette.textDim)
        .accessibilityLabel(Text(date, format: .dateTime.month().day().hour().minute()))
    }
}

extension View {
    /// Sets this now and at each new minute while the page is on the screen. Nothing else
    /// makes a page anew when the hub has no news, and "5 minutes ago" would stay.
    func everyMinute(_ minute: Binding<Date>) -> some View {
        task {
            while !Task.isCancelled {
                minute.wrappedValue = .now
                try? await Task.sleep(for: .seconds(60 - Date.now.timeIntervalSince1970.truncatingRemainder(dividingBy: 60)))
            }
        }
    }

    func filterBar(_ label: String, text: Binding<String>, active: Binding<Bool>) -> some View {
        modifier(FilterBar(label: label, text: text, active: active))
    }
}

private struct FilterBar: ViewModifier {
    let label: String
    @Binding var text: String
    @Binding var active: Bool
    @Environment(\.buzz) private var palette
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .top, spacing: 0) {
                if active {
                    TextField(label, text: $text)
                        .focused($focused)
                        .onAppear { focused = true }
                        .autocorrectionDisabled()
                        .padding(10)
                        .inputSurface(palette, radius: 10)
                        .padding(.horizontal, 14).padding(.vertical, 5)
                        .background(palette.bg2)
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(
                        active ? "End search" : "Search", systemImage: active ? "xmark" : "magnifyingglass"
                    ) {
                        if active { text = "" }
                        active.toggle()
                    }
                }
            }
    }
}
