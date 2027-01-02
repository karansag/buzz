import BuzzKit
import SwiftUI

// MessageText is a view, so its helper belongs to the main actor.
@MainActor extension ChatSummary {
    /// The last message in one line, or else the status line.
    var previewLine: String? {
        latest.map { ($0.isFromOwner ? "You: " : "") + MessageText.line($0.text) } ?? agent?.statusLine?.text
    }

    var needsOwner: Bool { agent?.status == .needsAttention || questions > 0 }
}

/// The swarm supervisor above the list, in the web page's green. It stays in
/// view while the list scrolls. Without a supervisor there is no row.
struct SupervisorPin: View {
    let hub: Hub
    let search: String
    @Environment(\.buzz) private var palette
    @Environment(\.sidebarSelection) private var selection
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if let name = hub.snapshot?.supervisor, search.isEmpty || name.localizedCaseInsensitiveContains(search) {
            let row = hub.chats.first { $0.name == name }
            let selected = selection?.wrappedValue == .chat(name)
            SidebarLink(value: .chat(name)) { content(name, row) }
                .buttonStyle(.plain)
                // Only the row itself: a plain background reaches up behind the title
                // bar, and iOS 27 then counts the whole height as the row.
                .background(palette.ok.opacity(selected ? 0.22 : 0.11), ignoresSafeAreaEdges: [])
                .overlay(alignment: .leading) { palette.ok.frame(width: 3) }
                .overlay(alignment: .bottom) { palette.line.frame(height: 1) }
                .background(palette.bg, ignoresSafeAreaEdges: [])
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityIdentifier("supervisor-pin")
        }
    }

    private func content(_ name: String, _ row: ChatSummary?) -> some View {
        let agent = row?.agent
        let line = row?.previewLine ?? (agent == nil ? "Not registered" : nil)
        return HStack(spacing: 10) {
            if let agent, !typeSize.isAccessibilitySize {
                Bee(harness: agent.harness, machine: agent.machine, working: agent.status == .working)
            }
            VStack(alignment: .leading, spacing: 3) {
                // The badge beside the name, or above it when the name would
                // have to break (large text, a long name).
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) {
                        badge
                        title(name, row)
                        state(row)
                        Spacer(minLength: 0)
                        chevron
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            badge
                            Spacer(minLength: 0)
                            chevron
                        }
                        HStack(spacing: 6) {
                            title(name, row)
                            state(row)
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
        .accessibilityHint("Opens the supervisor's chat")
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

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.caption).foregroundStyle(palette.textDim)
            .accessibilityHidden(true)
    }

    private func title(_ name: String, _ row: ChatSummary?) -> some View {
        Text(name)
            .font(.system(.subheadline, design: .monospaced, weight: .semibold))
            .foregroundStyle((row?.unread ?? 0) > 0 ? palette.accent : palette.text)
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            .truncationMode(.middle)
            .accessibilityLabel((row?.unread ?? 0) > 0 ? "\(name), unread" : name)
    }

    @ViewBuilder private func state(_ row: ChatSummary?) -> some View {
        if row?.needsOwner == true {
            Text("Needs you")
                .font(.system(.caption2, design: .monospaced).bold())
                .foregroundStyle(palette.onAccent)
                .padding(.vertical, 2).padding(.horizontal, 5)
                .background(palette.accent, in: RoundedRectangle(cornerRadius: 4))
                .fixedSize()
        } else if let status = row?.agent?.status ?? (row == nil ? .stopped : nil) {
            Circle().fill(status == .working ? palette.dotWorking : status == .stopped ? palette.dotStopped : palette.dotIdle)
                .frame(width: 7, height: 7)
                .accessibilityLabel(status.label)
        }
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
