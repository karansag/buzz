import BuzzKit
import SwiftUI

struct Terminal: View {
    let hub: Hub
    let agent: String

    var body: some View {
        let screen = hub.screen(of: agent)
        ScreenView(
            agent: agent, text: screen.text ?? ScreenText(""),
            updated: screen.date, error: screen.problem
        )
        .onAppear { screen.open() }
        .onDisappear { screen.close() }
    }
}

/// A fixed grid preserves the spacing of prompts and tables. VoiceOver
/// reads the same plain text as the visible screen.
struct ScreenView: View {
    let agent: String
    let text: ScreenText
    let updated: Date?
    let error: String?
    @State private var zoom = 1.0
    @ScaledMetric(relativeTo: .caption) private var baseSize: CGFloat = 13

    var body: some View {
        VStack(spacing: 0) {
            if let error { Notice(message: error) }
            if let updated {
                HStack {
                    Text("Read only").accessibilityIdentifier("sample-screen")
                    Spacer()
                    Text("Updated \(updated, style: .relative) ago")
                }
                .font(.caption)
                .padding(.horizontal)
                .padding(.vertical, 8)
            }
            if !text.lines.isEmpty {
                ScrollView([.horizontal, .vertical]) {
                    Text(text.display)
                        .font(.system(size: baseSize * zoom, design: .monospaced))
                        .foregroundStyle(.white)
                        .fixedSize()
                        .textSelection(.enabled)
                        .padding(12)
                }
                .environment(\.layoutDirection, .leftToRight)
                .defaultScrollAnchor(.bottomLeading)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(white: 0.08))
            } else if updated != nil || error != nil {
                ContentUnavailableView("No screen text", systemImage: "terminal")
            } else {
                ProgressView("Reading screen…").frame(maxHeight: .infinity)
            }
        }
        .navigationTitle(agent)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .bottomBar) {
                Button("Smaller text", systemImage: "minus.magnifyingglass") { zoom -= 0.25 }
                    .disabled(zoom <= 0.5)
                Spacer()
                Button(zoom.formatted(.percent)) { zoom = 1 }
                    .accessibilityHint("Reset text size")
                Spacer()
                Button("Larger text", systemImage: "plus.magnifyingglass") { zoom += 0.25 }
                    .disabled(zoom >= 3)
            }
        }
    }
}

extension ScreenText {
    fileprivate var display: AttributedString {
        var result = AttributedString()
        for (i, line) in lines.enumerated() {
            if i > 0 { result.append(AttributedString("\n")) }
            for run in line {
                var part = AttributedString(run.text)
                let style = run.style
                let ink = style.foreground?.display ?? .white
                let paper = style.background?.display ?? SwiftUI.Color(white: 0.08)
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
