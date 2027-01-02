import BuzzKit
import SwiftUI
import UIKit

/// An agent's terminal: the screen, and below it a field and keys that type
/// into it.
struct TerminalPage: View {
    let hub: Hub
    let name: String
    @State private var refreshing = false

    var body: some View {
        Terminal(hub: hub, agent: name)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if hub.agent(name) != nil {
                    // A new bar for another agent: the line of the first one
                    // (it can be a password) does not stay behind.
                    TerminalBar(hub: hub, agent: name).id(name)
                }
            }
            .toolbar {
                // In low data the screen is read on opening and then only on
                // this button; it is there always.
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Refresh screen", systemImage: "arrow.clockwise") {
                        refreshing = true
                        Task {
                            await hub.screen(of: name).refresh()
                            refreshing = false
                        }
                    }
                    .disabled(refreshing)
                    .accessibilityIdentifier("screen-refresh")
                }
            }
    }
}

/// Types into the agent's terminal, as at its keyboard. It must not look like
/// the chat's field: its own colour, the agent's name, and no help from the
/// keyboard (a line can be a command or a password). What is typed is gone
/// when the last view of it closes.
struct TerminalBar: View {
    let hub: Hub
    let agent: String
    @Environment(\.buzz) private var palette

    var body: some View {
        let input = hub.terminal(of: agent)
        @Bindable var field = input
        VStack(alignment: .leading, spacing: 6) {
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(input.keys) { key in
                        Button(key.label) { Task { await input.press(key) } }
                            .buttonStyle(.bordered)
                            .tint(key.isHarnessKey ? palette.danger : palette.termFg)
                            .font(.system(.footnote, design: .monospaced))
                            .disabled(input.isBusy || (key.key == "C-c" && input.isCoolingDown))
                            .accessibilityLabel("\(key.title) in \(agent)'s terminal")
                            .accessibilityIdentifier("key-\(key.key)")
                    }
                }
                .padding(.horizontal, 10)
            }
            .scrollIndicators(.hidden)
            HStack(spacing: 8) {
                Text("$ \(agent)")
                    .font(.system(.footnote, design: .monospaced).bold())
                    .foregroundStyle(palette.typed)
                    .lineLimit(1)
                    .fixedSize()
                // It stays on while a line goes, so the keyboard stays up; a second send is refused.
                TerminalField(text: $field.line, placeholder: "Type into \(agent)'s terminal", color: UIColor(palette.termFg)) { send(input) }
                    .frame(minHeight: 36)
                let off = input.isBusy || input.line.trimmingCharacters(in: .whitespaces).isEmpty
                Button { send(input) } label: {
                    // Dark on the light green of the dark themes, white on the dark green of the
                    // light one; dim on the grey of a button that is off.
                    Text("Enter").foregroundStyle(off ? palette.textDim : palette.onAccent)
                }
                    .buttonStyle(.borderedProminent)
                    .tint(palette.typed)
                    .disabled(off)
                    .accessibilityIdentifier("terminal-enter")
            }
            .padding(.horizontal, 10)
            if let problem = input.problem {
                Text(problem).font(.footnote).foregroundStyle(palette.danger).padding(.horizontal, 10)
                    .accessibilityIdentifier("terminal-problem")
            } else if let sent = input.lastSent {
                Text("\(sent) sent.").font(.footnote).foregroundStyle(palette.textDim).padding(.horizontal, 10)
            }
        }
        .padding(.vertical, 8)
        .background(palette.termBg)
        .overlay(alignment: .top) { Rectangle().fill(palette.typed).frame(height: 2) }
        .onAppear { input.open() }
        .onDisappear { input.close() }
    }

    private func send(_ input: TerminalInput) {
        Task { await input.sendLine() }
    }
}

/// A plain field: no correction, capitals, suggestions, smart quotes or
/// dashes, so what is typed is what the terminal gets. SwiftUI's field cannot
/// turn off smart quotes.
private struct TerminalField: UIViewRepresentable {
    @Binding var text: String
    let placeholder: String
    let color: UIColor
    let submit: () -> Void

    func makeUIView(context: Context) -> UITextField {
        let field = UITextField()
        field.autocorrectionType = .no
        field.autocapitalizationType = .none
        field.spellCheckingType = .no
        field.smartQuotesType = .no
        field.smartDashesType = .no
        field.smartInsertDeleteType = .no
        field.inlinePredictionType = .no
        field.textContentType = .none
        field.returnKeyType = .send
        field.adjustsFontForContentSizeCategory = true
        field.font = UIFontMetrics(forTextStyle: .body).scaledFont(for: .monospacedSystemFont(ofSize: 16, weight: .regular))
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.setContentHuggingPriority(.required, for: .vertical)
        field.accessibilityIdentifier = "terminal-field"
        field.delegate = context.coordinator
        field.addTarget(context.coordinator, action: #selector(Coordinator.changed(_:)), for: .editingChanged)
        return field
    }

    func updateUIView(_ field: UITextField, context: Context) {
        context.coordinator.parent = self
        if field.text != text { field.text = text }
        field.placeholder = placeholder
        field.accessibilityLabel = placeholder
        field.textColor = color
    }

    /// One line high: offered the whole page, a UITextField takes it all and
    /// covers the screen above the bar.
    func sizeThatFits(_ proposal: ProposedViewSize, uiView field: UITextField, context: Context) -> CGSize? {
        CGSize(width: proposal.width ?? field.intrinsicContentSize.width, height: max(36, field.intrinsicContentSize.height))
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor final class Coordinator: NSObject, UITextFieldDelegate {
        var parent: TerminalField
        init(_ parent: TerminalField) { self.parent = parent }

        @objc func changed(_ field: UITextField) { parent.text = field.text ?? "" }

        func textFieldShouldReturn(_ field: UITextField) -> Bool {
            parent.submit()
            return false
        }
    }
}
