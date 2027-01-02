import BuzzKit
import SwiftUI

/// The owner's chats with a search over their whole history, and all pins.
struct ChatsPage: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    @State private var search = ""
    @State private var queensOnly = false
    @State private var attempt = 0

    private struct Load: Hashable {
        let request: ChatList.Request
        let attempt: Int
    }

    var body: some View {
        let list = hub.chatList
        let load = Load(request: list.request(search, queensOnly: queensOnly), attempt: attempt)
        let words = Message.searchWords(search)
        List {
            Group {
                if let pins = hub.snapshot?.pins, !pins.isEmpty, words.isEmpty {
                    Section("Pinned") {
                        ForEach(pins) { PinRow(hub: hub, message: $0) }
                    }
                }
                Section {
                    Picker("Which chats", selection: $queensOnly) {
                        Text("All").tag(false)
                        Text("Queens").tag(true)
                    }
                    .pickerStyle(.segmented)
                    if let problem = list.problem {
                        Notice(message: problem.localizedDescription) { attempt += 1 }
                    }
                    ForEach(list.rows ?? []) { row in
                        NavigationLink(value: row.matches == nil ? Navigator.Route.chat(row.name) : .passage(row.name, row.message.id)) { ChatListRow(hub: hub, row: row, words: words) }
                            .accessibilityIdentifier("chat-\(row.name)")
                    }
                    if list.rows == nil, list.problem == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if list.rows?.isEmpty == true {
                        Text(words.isEmpty ? "No chats yet" : "No chat mentions “\(search)”").foregroundStyle(palette.textDim)
                            .accessibilityIdentifier("chats-empty")
                    }
                } header: {
                    if let count = list.rows?.count { Text("Chats · \(count)") } else { Text("Chats") }
                }
            }
            .readingWidth()
            .buzzRow(palette)
        }
        .listStyle(.plain)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search all your chats")
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .refreshable {
            await hub.refresh()
            attempt += 1
        }
        .task(id: load) { await list.load(load.request) }
        .buzzTitle("Chats")
        .buzzPage(palette)
    }
}

private struct ChatListRow: View {
    let hub: Hub
    let row: ChatList.Row
    let words: [String]
    @Environment(\.buzz) private var palette

    var body: some View {
        let agent = hub.agent(row.name)
        let unread = hub.chats.first { $0.name == row.name }?.unread ?? 0
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                if let agent { Bee(harness: agent.harness, machine: agent.machine, working: agent.status == .working) }
                // A retired agent's chat has the name of its archive.
                Text(hub.snapshot?.retired.first { $0.id == row.name }?.name ?? row.name)
                    .font(.system(.subheadline, design: .monospaced, weight: unread > 0 ? .bold : .medium)).lineLimit(1)
                if hub.team(agent?.teamID)?.queen == row.name {
                    Image(systemName: "crown.fill").font(.caption2).foregroundStyle(palette.accent).accessibilityLabel("Team queen")
                }
                if !hub.canMessage(row.name) { Text("read only").font(.caption2).foregroundStyle(palette.textDim) }
                Spacer(minLength: 4)
                if unread > 0 {
                    Image(systemName: "circle.fill").font(.system(size: 8)).foregroundStyle(palette.accent).accessibilityLabel("\(unread) unread")
                }
                TimeLabel(date: row.message.date)
            }
            Text(line).font(.system(.callout)).foregroundStyle(palette.textDim).lineLimit(words.isEmpty ? 2 : 3)
            Text(row.matches.map { $0 == 1 ? "1 match" : "\($0) matches" } ?? (row.count == 1 ? "1 message" : "\(row.count) messages"))
                .font(.caption2).foregroundStyle(palette.textDim)
        }
        .padding(.vertical, 5)
        .accessibilityElement(children: .combine)
    }

    private var line: AttributedString {
        // A search finds words in the text as it is written, so it shows that.
        let text = words.isEmpty ? MessageText.line(row.message.text) : row.message.text
        return AttributedString(row.message.isFromOwner ? "You: " : "") + palette.marked(Message.excerpt(text, around: words), words)
    }
}

extension BuzzTheme {
    /// A text with the words of a search marked.
    func marked(_ cut: String, _ words: [String]) -> AttributedString {
        var all = AttributedString()
        var at = cut.startIndex
        for range in Message.ranges(of: words, in: cut) {
            all.append(AttributedString(String(cut[at..<range.lowerBound])))
            var hit = AttributedString(String(cut[range]))
            hit.backgroundColor = accent.opacity(0.3)
            hit.foregroundColor = text
            all.append(hit)
            at = range.upperBound
        }
        all.append(AttributedString(String(cut[at...])))
        return all
    }
}

private struct PinRow: View {
    let hub: Hub
    let message: Message
    @Environment(\.buzz) private var palette
    @State private var problem: String?

    var body: some View {
        Group {
            // A pin between two agents is not in the owner's chat with either.
            if message.isFromOwner || message.recipient == Message.owner {
                NavigationLink(value: Navigator.Route.chat(message.page)) { content }
            } else { content }
        }
        .accessibilityIdentifier("pin-\(message.id)")
        .swipeActions {
            Button("Unpin", systemImage: "pin.slash") {
                problem = nil
                Task { do { try await hub.setPinned(message, false) } catch { problem = "Could not unpin. \(error.localizedDescription)" } }
            }
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Label("\(message.isFromOwner ? "You" : message.sender) → \(message.recipient == Message.owner ? "you" : message.recipient)", systemImage: "pin.fill")
                    .font(.system(.caption, design: .monospaced)).lineLimit(1)
                Spacer(minLength: 4)
                TimeLabel(date: message.date)
            }
            .foregroundStyle(palette.textDim)
            Text(message.pinLine).font(.system(.callout)).lineLimit(2)
            if let problem { Notice(message: problem) }
        }
        .padding(.vertical, 4)
    }
}

extension Message {
    @MainActor var pinLine: String {
        let line = MessageText.line(text)
        return line.isEmpty ? "(attachment)" : line
    }
}

/// A page that one of the parts in ../../../Full.org still has to fill.
struct ComingPage: View {
    let title: String
    let symbol: String
    @Environment(\.buzz) private var palette

    var body: some View {
        ContentUnavailableView(title, systemImage: symbol, description: Text("This page is not built yet."))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.bg)
            .buzzTitle(title)
            .buzzPage(palette)
    }
}
