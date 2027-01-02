import BuzzKit
import SwiftUI

/// The swarm supervisor above the agent list, in the web page's green, as in
/// the iPhone app. It stays in view while the list scrolls. Without a
/// supervisor, or when the search does not find it, there is no row.
struct SupervisorBar: View {
    let hub: Hub
    let search: String
    let selected: Bool
    let open: (String) -> Void
    @Environment(\.buzz) private var palette
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if let name = hub.snapshot?.supervisor, search.isEmpty || name.localizedCaseInsensitiveContains(search) {
            let agent = hub.agent(name), chat = hub.chats.first { $0.name == name }
            Button { open(name) } label: { content(name, agent, chat) }
                .buttonStyle(.plain)
                // Only the row itself: a plain background reaches up behind the title
                // bar, and iOS 27 then counts the whole height as the row.
                .background(palette.ok.opacity(selected ? 0.22 : 0.11), ignoresSafeAreaEdges: [])
                .overlay(alignment: .leading) { palette.ok.frame(width: 3) }
                .overlay(alignment: .bottom) { palette.line.frame(height: 1) }
                .background(palette.bg2, ignoresSafeAreaEdges: [])
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityHint("Opens the supervisor's chat")
                .accessibilityIdentifier("supervisor")
        }
    }

    private func content(_ name: String, _ agent: Agent?, _ chat: ChatSummary?) -> some View {
        let line = chat?.latest.map { ($0.isFromOwner ? "You: " : "") + MessageText.line($0.text) }
            ?? agent?.statusLine?.text ?? (agent == nil ? "Not registered" : nil)
        return HStack(spacing: 8) {
            if let agent, !typeSize.isAccessibilitySize {
                Bee(harness: agent.harness, machine: agent.machine, working: agent.status == .working)
            }
            VStack(alignment: .leading, spacing: 2) {
                // The badge beside the name, or above it when the name would break.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) { badge; title(name, chat); state(agent, chat) }
                    VStack(alignment: .leading, spacing: 2) { badge; HStack(spacing: 6) { title(name, chat); state(agent, chat) } }
                }
                if let line, !line.isEmpty {
                    Text(line).font(.caption).foregroundStyle(palette.textDim)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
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

    private func title(_ name: String, _ chat: ChatSummary?) -> some View {
        let unread = (chat?.unread ?? 0) > 0
        return Text(name)
            .font(.system(.subheadline, design: .monospaced, weight: .semibold))
            .foregroundStyle(unread ? palette.accent : palette.text)
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1).truncationMode(.middle)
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

/// A queen's row, as on the web page and in the iPhone app: 14 % of the queen
/// colour over `bg2`, a 4 pt edge at the left, a frame of 45 % queen over
/// `line`. Selected: 14 % of the accent on top, and the frame in the accent.
struct QueenBackdrop: View {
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
