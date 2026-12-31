import SwiftUI

struct AgentRow: View {
    let name: String
    let harness: String
    let status: String
    let preview: String?
    let date: Date?
    let unread: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if !typeSize.isAccessibilitySize {
                Bee(harness: harness).padding(.top, 2)
            }
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline) {
                    if unread {
                        Image(systemName: "circle.fill")
                            .font(.caption2).foregroundStyle(.tint)
                            .accessibilityLabel("Unread")
                    }
                    Text(name).font(.headline)
                    if let date, !typeSize.isAccessibilitySize {
                        Spacer(minLength: 6)
                        TimeLabel(date: date)
                    }
                }
                if let preview, !preview.isEmpty {
                    Text(preview)
                        .lineLimit(2)
                        .font(.subheadline)
                        .foregroundStyle(unread ? .primary : .secondary)
                }
                Text([harness, status].filter { !$0.isEmpty }.joined(separator: " · "))
                    .lineLimit(2)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                if let date, typeSize.isAccessibilitySize { TimeLabel(date: date) }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}
