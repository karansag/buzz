import SwiftUI

/// The bee's body uses the dashboard's harness colours. The glyph and
/// adjacent text distinguish harnesses even without colour.
struct Bee: View {
    var harness = ""

    private var style: (color: Color, glyph: String) {
        switch harness.lowercased() {
        case "claude": (Color(red: 0.85, green: 0.56, blue: 0.37), "✳")
        case "codex": (Color(red: 0.34, green: 0.71, blue: 0.91), "◇")
        case "pi": (Color(red: 0.24, green: 0.71, blue: 0.29), "π")
        case "agy": (Color(red: 0.65, green: 0.55, blue: 0.98), "▲")
        case "hermes": (Color(red: 0.9, green: 0.76, blue: 0.31), "☿")
        default: (.orange, "")
        }
    }

    var body: some View {
        ZStack {
            HStack(spacing: 1) {
                Ellipse().rotationEffect(.degrees(32))
                Ellipse().rotationEffect(.degrees(-32))
            }
            .foregroundStyle(.secondary.opacity(0.5))
            .frame(width: 24, height: 13).offset(y: -10)
            Capsule()
                .fill(style.color)
                .overlay {
                    HStack(spacing: 1) {
                        Text(style.glyph).font(.system(size: 15, weight: .bold))
                            .frame(width: 18)
                        Capsule().frame(width: 3, height: 25)
                        Circle().frame(width: 4).padding(.horizontal, 3)
                    }
                    .foregroundStyle(.black)
                    .clipShape(Capsule())
                }
                .frame(width: 36, height: 22)
                .offset(y: 3)
        }
        .frame(width: 40, height: 36)
        .rotationEffect(.degrees(-12))
        .accessibilityHidden(true)
    }
}

struct Composer: View {
    let prompt: String
    @Binding var text: String
    let send: () -> Void
    @FocusState private var focused: Bool

    var body: some View {
        HStack(alignment: .bottom, spacing: 6) {
            TextField(prompt, text: $text, axis: .vertical)
                .focused($focused)
                .lineLimit(1...6)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 18))
            Button {
                send()
                if text.isEmpty { focused = false }
            } label: {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: 33))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("Send")
            .buttonStyle(.borderless)
            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }
}

struct Notice: View {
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
        .background(.orange.opacity(0.12))
    }
}

struct TimeLabel: View {
    let date: Date

    var body: some View {
        Text(date, style: .relative)
            .font(.caption)
            .foregroundStyle(.secondary)
            .accessibilityLabel(Text(date, format: .dateTime.month().day().hour().minute()))
    }
}
