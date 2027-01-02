import BuzzKit
import SwiftUI

struct Terminal: View {
    let hub: Hub
    let agent: String
    @State private var refreshing = false

    var body: some View {
        let screen = hub.screen(of: agent)
        ScreenView(
            agent: agent, text: screen.text ?? ScreenText(""),
            updated: screen.date, error: screen.problem
        )
        .onAppear { screen.open() }
        .onDisappear { screen.close() }
        .toolbar {
            // In low data the screen is read on opening and then only on
            // this button; it is there always.
            ToolbarItem(placement: .topBarTrailing) {
                Button("Refresh screen", systemImage: "arrow.clockwise") {
                    refreshing = true
                    Task {
                        await screen.refresh()
                        refreshing = false
                    }
                }
                .disabled(refreshing)
                .accessibilityIdentifier("screen-refresh")
            }
        }
    }
}

/// A fixed grid preserves the spacing of prompts and tables. VoiceOver
/// reads the same plain text as the visible screen.
struct ScreenView: View {
    let agent: String
    let text: ScreenText
    let updated: Date?
    let error: String?
    @State private var zoom: CGFloat = 1
    @GestureState private var pinch: CGFloat = 1
    @Environment(\.buzz) private var palette
    @ScaledMetric(relativeTo: .caption) private var baseSize: CGFloat = 13

    var body: some View {
        VStack(spacing: 0) {
            if let error { Notice(message: error) }
            if let updated {
                Text("Updated \(updated, style: .relative) ago")
                    .font(.caption).foregroundStyle(palette.textDim)
                    .accessibilityIdentifier("sample-screen")
            }
            if !text.lines.isEmpty {
                ScrollView([.horizontal, .vertical]) {
                    Text(text.display(in: palette))
                        .font(.system(size: baseSize * min(3, max(0.5, zoom * pinch)), design: .monospaced))
                        .foregroundStyle(.white)
                        .fixedSize()
                        .textSelection(.enabled)
                        .padding(12)
                }
                .environment(\.layoutDirection, .leftToRight)
                .defaultScrollAnchor(.bottomLeading)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("screen-text")
                .background(palette.termBg)
                .simultaneousGesture(
                    MagnifyGesture()
                        .updating($pinch) { value, scale, _ in scale = value.magnification }
                        .onEnded { zoom = min(3, max(0.5, zoom * $0.magnification)) })
            } else if updated != nil || error != nil {
                ContentUnavailableView("No screen text", systemImage: "terminal")
            } else {
                ProgressView("Reading screen…").frame(maxHeight: .infinity)
            }
        }
        .buzzTitle(agent)
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Zoom", systemImage: "magnifyingglass") {
                    Button("Larger text") { zoom = min(3, zoom + 0.25) }.disabled(zoom >= 3)
                    Button("Reset to 100%") { zoom = 1 }
                    Button("Smaller text") { zoom = max(0.5, zoom - 0.25) }.disabled(zoom <= 0.5)
                }
            }
        }
    }
}

extension ScreenText {
    fileprivate func display(in palette: BuzzTheme) -> AttributedString {
        var result = AttributedString()
        for (i, line) in lines.enumerated() {
            if i > 0 { result.append(AttributedString("\n")) }
            for run in line {
                var part = AttributedString(run.text)
                let style = run.style
                // A terminal can ask for black ink on its default paper.
                // Keep literal black on a light background and in reverse video.
                let liftBlack =
                    style.foreground?.isBlack == true && !style.reverse
                    && (style.background == nil || style.background?.isBlack == true)
                let ink =
                    liftBlack ? SwiftUI.Color(white: 0.75) : (style.foreground?.display ?? palette.termFg)
                let paper = style.background?.display ?? palette.termBg
                part.foregroundColor = (style.reverse ? paper : ink).opacity(style.dim ? 0.7 : 1)
                part.backgroundColor = style.reverse ? ink : paper
                if style.bold { part.inlinePresentationIntent = .stronglyEmphasized }
                if style.italic {
                    part.inlinePresentationIntent = (part.inlinePresentationIntent ?? []).union(.emphasized)
                }
                if style.underline { part.underlineStyle = .single }
                if style.strikethrough { part.strikethroughStyle = .single }
                result.append(part)
            }
        }
        return result
    }
}

extension ScreenText.Color {
    fileprivate var isBlack: Bool {
        self == .named(0) || self == .rgb(0, 0, 0)
    }

    fileprivate var display: SwiftUI.Color {
        switch self {
        case .rgb(let red, let green, let blue):
            return SwiftUI.Color(red: Double(red) / 255, green: Double(green) / 255, blue: Double(blue) / 255)
        case .named(let index):
            let palette: [SwiftUI.Color] = [.black, .red, .green, .yellow, .blue, .purple, .cyan, .white]
            let color = palette[index & 7]
            return index < 8 ? color : (index == 8 ? .gray : color.opacity(0.9))
        }
    }
}
