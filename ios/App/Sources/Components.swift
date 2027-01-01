import SwiftUI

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
    let send: () -> Void
    @FocusState private var focused: Bool
    @State private var editor = TabletField.Handle()

    var body: some View {
        let empty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        HStack(alignment: .bottom, spacing: 6) {
            Group {
                if UIDevice.current.userInterfaceIdiom == .pad {
                    TabletField(text: $text, prompt: prompt, palette: palette, handle: editor, send: send)
                } else {
                    TextField(
                        prompt, text: $text, prompt: Text(prompt).foregroundColor(palette.textDim), axis: .vertical
                    )
                    .focused($focused)
                    .lineLimit(1...6)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .inputSurface(palette, radius: 12)
            .accessibilityIdentifier("composer")
            Button {
                if let view = editor.view { view.submit() } else { send() }
                if text.isEmpty { focused = false }
            } label: {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: 33))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("Send")
            .accessibilityIdentifier("send")
            .buttonStyle(.borderless)
            .disabled(empty)
            .opacity(empty ? 0.45 : 1)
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
