import BuzzKit
import SwiftUI

extension Hub {
    /// Nothing below the cards either.
    func overviewIsQuiet(at now: Date) -> Bool {
        visits.finished(at: now).tasks.isEmpty && closedByBrief.isEmpty && restingChats.isEmpty && machineLines(at: now).isEmpty
    }
}

/// The sections below the cards.
struct OverviewRest: View {
    let hub: Hub
    /// From the page's clock: the texts below say how long ago something was.
    let minute: Date
    @Environment(\.buzz) private var palette
    @Binding var result: ControlResult?
    @State private var reopening: String?

    var body: some View {
        let now = max(minute, .now), finished = hub.visits.finished(at: now)
        if !finished.tasks.isEmpty {
            Section {
                ForEach(finished.tasks) { task in
                    VStack(alignment: .leading, spacing: 2) {
                        Text("#\(task.id) \(task.title)").font(.callout.bold())
                        if let note = task.note { Text(note).font(.callout).foregroundStyle(palette.textDim).lineLimit(3) }
                        Text([task.assignee, task.updated.formatted(.relative(presentation: .named))].compactMap(\.self).joined(separator: " · "))
                            .font(.caption).foregroundStyle(palette.textDim)
                    }
                    .accessibilityElement(children: .combine)
                    .readingWidth()
                    .buzzRow(palette)
                }
                Button("Seen") { hub.visits.clear() }
                    .accessibilityIdentifier("finished-seen")
                    .buzzRow(palette)
            } header: {
                header(finished.sinceVisit ? "Finished since your last visit" : "Finished in the last day")
            }
        }
        if !hub.closedByBrief.isEmpty {
            Section {
                ForEach(hub.closedByBrief) { question in
                    NavigationLink(value: Navigator.Route.chat(question.agent)) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(question.agent).font(.system(.subheadline, design: .monospaced).bold()).foregroundStyle(palette.accent)
                            Text(question.text).font(.callout).lineLimit(3)
                            if let settled = question.settledBy {
                                Text("Settled by \(settled.sender ?? "a message that is gone")")
                                    .font(.caption).foregroundStyle(palette.textDim)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                    .swipeActions(allowsFullSwipe: false) { putBack(question) }
                    .readingWidth()
                    .buzzRow(palette)
                }
            } header: {
                header("Closed by the brief")
            }
        }
        if !hub.restingChats.isEmpty {
            Section {
                ForEach(hub.restingChats) { question in
                    NavigationLink(value: Navigator.Route.chat(question.agent)) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(question.agent).font(.system(.subheadline, design: .monospaced).bold()).foregroundStyle(palette.accent)
                            Text(question.text).font(.callout).lineLimit(2).foregroundStyle(palette.textDim)
                        }
                        .accessibilityElement(children: .combine)
                    }
                    .swipeActions(allowsFullSwipe: false) { if question.isClosed { putBack(question) } }
                    .readingWidth()
                    .buzzRow(palette)
                }
            } header: {
                header("Resting chats")
            }
        }
        let machines = hub.machineLines(at: now)
        if !machines.isEmpty {
            Section {
                ForEach(machines) { line in
                    VStack(alignment: .leading, spacing: 2) {
                        Label(line.text, systemImage: "desktopcomputer").font(.callout)
                        if let help = line.help { Text(help).font(.caption).foregroundStyle(palette.textDim).textSelection(.enabled) }
                    }
                    .accessibilityElement(children: .combine)
                    .readingWidth()
                    .buzzRow(palette)
                }
            } header: {
                header("Machines")
            }
        }
    }

    /// Back on the hub's list, for every device.
    @ViewBuilder private func putBack(_ question: Question) -> some View {
        Button("Put back", systemImage: "arrow.uturn.backward") {
            guard reopening == nil else { return }
            reopening = question.id
            Task {
                result = await hub.reopen(question)
                reopening = nil
            }
        }
        .tint(palette.accent)
    }

    private func header(_ text: String) -> some View {
        Text(text).font(.footnote.bold()).foregroundStyle(palette.textDim).textCase(nil)
    }
}
