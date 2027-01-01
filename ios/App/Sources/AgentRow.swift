import BuzzKit
import SwiftUI

struct AgentRow: View {
    let row: ChatSummary
    let queen: Bool
    @Environment(\.buzz) private var palette
    @Environment(\.dynamicTypeSize) private var typeSize

    private var preview: String? {
        row.latest.map { ($0.isFromOwner ? "You: " : "") + MessageText.line($0.text) } ?? row.agent?.statusLine?.text
    }

    private var needsOwner: Bool { row.agent?.status == .needsAttention || row.questions > 0 }

    var body: some View {
        HStack(spacing: 10) {
            if !typeSize.isAccessibilitySize {
                Bee(
                    harness: row.agent?.harness ?? "", machine: row.agent?.machine ?? "",
                    working: row.agent?.status == .working)
            }
            VStack(alignment: .leading, spacing: 2) {
                if typeSize.isAccessibilitySize {
                    titledName
                    HStack {
                        state
                        age
                    }
                } else {
                    HStack(spacing: 6) {
                        titledName.lineLimit(1).truncationMode(.middle)
                        state.layoutPriority(1)
                        Spacer(minLength: 0)
                        age.layoutPriority(1)
                    }
                }
                if let preview, !preview.isEmpty {
                    Text(preview)
                        .font(.system(.footnote))
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                        .foregroundStyle(row.unread > 0 ? palette.text : palette.textDim)
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 45, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var titledName: some View {
        HStack(spacing: 4) {
            name
            if queen {
                Image(systemName: "crown.fill").font(.caption)
                    .foregroundStyle(palette.accent)
                    .accessibilityLabel("Team queen")
            }
        }
    }

    private var name: some View {
        Text(row.name)
            .font(.system(.subheadline, design: .monospaced, weight: row.unread > 0 ? .bold : .regular))
            .foregroundStyle(row.unread > 0 ? palette.accent : palette.text)
            .accessibilityLabel(row.unread > 0 ? "\(row.name), unread" : row.name)
    }

    @ViewBuilder private var state: some View {
        if needsOwner {
            Text("Needs you")
                .font(.system(.caption2, design: .monospaced).bold())
                .foregroundStyle(palette.onAccent)
                .padding(.vertical, 2).padding(.horizontal, 5)
                .background(palette.accent, in: RoundedRectangle(cornerRadius: 4))
        } else if let status = row.agent?.status, status == .working || status == .stopped {
            Circle().fill(status == .working ? palette.dotWorking : palette.dotStopped)
                .frame(width: 7, height: 7)
                .accessibilityLabel(status.label)
        }
    }

    @ViewBuilder private var age: some View {
        if let date = row.latest?.date ?? row.agent?.statusLine?.date { TimeLabel(date: date) }
    }
}
