import BuzzKit
import SwiftUI

// One look for the supervisor's row and the queens' rows, in both apps. Each
// app adds only its link: the simple app's SupervisorPin, the full app's
// SupervisorBar.

// MessageText is a view, so its helper belongs to the main actor.
@MainActor extension ChatSummary {
    /// The last message in one line, or else the status line.
    var previewLine: String? {
        latest.map { ($0.isFromOwner ? "You: " : "") + MessageText.line($0.text) } ?? agent?.statusLine?.text
    }

    var needsOwner: Bool { agent?.status == .needsAttention || questions > 0 }
}

/// The supervisor's row, in the web page's green, for the top of an agent
/// list: its name, state and last line. The app wraps it in its own link.
struct SupervisorRow: View {
    let hub: Hub
    let name: String
    /// The simple app's list shows where a row leads; the iPad's side list does not.
    var chevron = false
    @Environment(\.buzz) private var palette
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let chat = hub.chats.first { $0.name == name }
        let agent = hub.agent(name) ?? chat?.agent
        let line = chat?.previewLine ?? (agent == nil ? "Not registered" : agent?.statusLine?.text)
        HStack(spacing: 10) {
            if let agent, !typeSize.isAccessibilitySize {
                Bee(harness: agent.harness, machine: agent.machine, working: agent.status == .working)
            }
            VStack(alignment: .leading, spacing: 3) {
                // The badge beside the name, or above it when the name would
                // have to break (large text, a long name).
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) {
                        badge
                        title(chat)
                        state(agent, chat)
                        Spacer(minLength: 0)
                        if chevron { arrow }
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            badge
                            Spacer(minLength: 0)
                            if chevron { arrow }
                        }
                        HStack(spacing: 6) {
                            title(chat)
                            state(agent, chat)
                        }
                    }
                }
                if let line, !line.isEmpty {
                    Text(line)
                        .font(.system(.footnote))
                        .foregroundStyle(palette.textDim)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var badge: some View {
        Text("✪ SUPERVISOR")
            .font(.system(.caption2, design: .monospaced).bold())
            .foregroundStyle(palette.ok)
            .padding(.vertical, 1).padding(.horizontal, 6)
            .overlay(Capsule().stroke(palette.ok, lineWidth: 1))
            .fixedSize()
            .accessibilityLabel("Supervisor")
    }

    private var arrow: some View {
        Image(systemName: "chevron.right").font(.caption).foregroundStyle(palette.textDim)
            .accessibilityHidden(true)
    }

    private func title(_ chat: ChatSummary?) -> some View {
        let unread = (chat?.unread ?? 0) > 0
        return Text(name)
            .font(.system(.subheadline, design: .monospaced, weight: .semibold))
            .foregroundStyle(unread ? palette.accent : palette.text)
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            .truncationMode(.middle)
            .accessibilityLabel(unread ? "\(name), unread" : name)
    }

    @ViewBuilder private func state(_ agent: Agent?, _ chat: ChatSummary?) -> some View {
        if agent?.status == .needsAttention || (chat?.questions ?? 0) > 0 {
            Text("Needs you")
                .font(.system(.caption2, design: .monospaced).bold())
                .foregroundStyle(palette.onAccent)
                .padding(.vertical, 2).padding(.horizontal, 5)
                .background(palette.accent, in: RoundedRectangle(cornerRadius: 4))
                .fixedSize()
        } else {
            let status = agent?.status ?? .stopped
            Circle().fill(status == .working ? palette.dotWorking : status == .stopped ? palette.dotStopped : palette.dotIdle)
                .frame(width: 7, height: 7)
                .accessibilityLabel(status.label)
        }
    }
}

extension View {
    /// The supervisor row's own colour: green over `base`, a green edge at the
    /// left, a line below. Only the row itself: a background that reaches up
    /// behind the title bar makes iOS 27 count the whole height as the row.
    func supervisorStyle(selected: Bool, base: Color, palette: BuzzTheme) -> some View {
        background(palette.ok.opacity(selected ? 0.22 : 0.11), ignoresSafeAreaEdges: [])
            .overlay(alignment: .leading) { palette.ok.frame(width: 3) }
            .overlay(alignment: .bottom) { palette.line.frame(height: 1) }
            .background(base, ignoresSafeAreaEdges: [])
            .accessibilityAddTraits(selected ? .isSelected : [])
            .accessibilityHint("Opens the supervisor's chat")
    }

    /// Behind the row and up behind the title and the search, the plain page
    /// colour, so no row of the list shows through there. It stands around the
    /// row, not in it, so the row's frame stays the row.
    func supervisorBackdrop(_ base: Color) -> some View {
        VStack(spacing: 0) { self }
            .background { base.ignoresSafeArea(edges: .top).accessibilityHidden(true) }
    }
}

/// A queen's row, as on the web page: 14 % of the queen colour over `bg2`,
/// a 4 pt edge at the left, a frame of 45 % queen over `line`. Selected: 14 %
/// of the accent on top, and the frame in the accent.
struct QueenMark: View {
    let selected: Bool
    @Environment(\.buzz) private var palette

    var body: some View {
        ZStack {
            palette.bg2
            palette.queen.opacity(0.14)
            if selected { palette.accent.opacity(0.14) }
        }
        .overlay {
            ZStack {
                Rectangle().strokeBorder(selected ? palette.accent : palette.line, lineWidth: 1)
                if !selected { Rectangle().strokeBorder(palette.queen.opacity(0.45), lineWidth: 1) }
            }
        }
        .overlay(alignment: .leading) { palette.queen.frame(width: 4) }
        .accessibilityHidden(true)
    }
}
