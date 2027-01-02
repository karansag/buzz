import BuzzKit
import SwiftUI

/// The chat around one message, which a search, a pin or a quote names.
struct PassagePage: View {
    let hub: Hub
    let name: String
    let target: Int
    /// In a sheet there is no way on to the chat; closing it leads there.
    var inSheet = false
    @State private var passage: Passage
    @State private var place: Int?
    @Environment(\.buzz) private var palette

    init(hub: Hub, name: String, target: Int, inSheet: Bool = false) {
        self.hub = hub
        self.name = name
        self.target = target
        self.inSheet = inSheet
        _passage = State(initialValue: Passage(name, around: target, hub: hub))
    }

    var body: some View {
        let messages = passage.messages
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                if passage.hasOlder {
                    Button("Earlier messages") { Task { await passage.loadOlder() } }.frame(maxWidth: .infinity)
                }
                ForEach(messages) { message in
                    ChatRow(hub: hub, message: message, showTime: true, inPassage: true)
                        .overlay {
                            if message.id == target {
                                RoundedRectangle(cornerRadius: 10).strokeBorder(palette.accent, lineWidth: 2)
                                    .allowsHitTesting(false)
                                    .accessibilityElement()
                                    .accessibilityLabel("The message you looked for")
                                    .accessibilityIdentifier("passage-\(target)")
                            }
                        }
                        .id(message.id)
                }
                if passage.hasNewer {
                    Button("Later messages") { Task { await passage.loadNewer() } }.frame(maxWidth: .infinity)
                }
                if let problem = passage.problem {
                    Notice(message: problem.localizedDescription) { Task { await passage.retry() } }
                } else if passage.isMissing {
                    Text("This message is not in the chat with \(name).").foregroundStyle(palette.textDim)
                } else if messages.isEmpty {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .scrollTargetLayout()
            .padding()
            .readingWidth(860)
        }
        // It also holds the place when earlier messages come in above.
        .scrollPosition(id: $place, anchor: .center)
        .task { await passage.open() }
        // Also when the first load came only by "Try again".
        .onChange(of: messages.contains { $0.id == target }, initial: true) { _, here in if here { place = target } }
        .buzzTitle(name)
        .buzzPage(palette)
        .opensFiles()
        .toolbar {
            if !inSheet {
                ToolbarItem(placement: .topBarTrailing) { NavigationLink("Open chat", value: Navigator.Route.chat(name)) }
            }
        }
    }
}

/// Search in the whole chat with one agent.
struct FindPage: View {
    let hub: Hub
    let name: String
    @State private var find: ChatFind
    @State private var text = ""
    @State private var attempt = 0
    @State private var isPresented = true
    @Environment(\.buzz) private var palette
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, name: String) {
        self.hub = hub
        self.name = name
        _find = State(initialValue: ChatFind(name, hub: hub))
    }

    private struct Ask: Hashable { let text: String, attempt: Int }

    var body: some View {
        NavigationStack {
            List {
                Group {
                    if let problem = find.problem { Notice(message: problem.localizedDescription) { attempt += 1 } }
                    if !find.text.isEmpty, !find.isLoading, find.problem == nil {
                        Text(find.total == 1 ? "1 message" : "\(find.total) messages").font(.caption).foregroundStyle(palette.textDim)
                    }
                    ForEach(find.matches) { match in
                        NavigationLink(value: match) {
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text(match.isFromOwner ? "You" : name).font(.system(.caption, design: .monospaced, weight: .medium))
                                    Spacer()
                                    Text(match.date, format: .dateTime.month(.abbreviated).day().hour().minute()).font(.caption)
                                }
                                .foregroundStyle(palette.textDim)
                                Text(palette.marked(match.line, find.words)).font(.system(.callout)).lineLimit(3)
                            }
                            .accessibilityElement(children: .combine)
                        }
                        .accessibilityIdentifier("match-\(match.id)")
                    }
                    if find.matches.count < find.total {
                        Button("More") { Task { await find.more() } }.disabled(find.isLoading)
                    }
                    if find.isLoading { ProgressView().frame(maxWidth: .infinity) }
                }
                .buzzRow(palette)
            }
            .listStyle(.plain)
            .searchable(text: $text, isPresented: $isPresented, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search the chat with \(name)")
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .task(id: Ask(text: text, attempt: attempt)) { await find.find(text) }
            .navigationDestination(for: ChatFind.Match.self) { PassagePage(hub: hub, name: name, target: $0.id, inSheet: true) }
            // A quote in a message leads to another one.
            .passages(hub)
            .buzzTitle("Search")
            .buzzPage(palette)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
        }
    }
}

extension View {
    /// Inside a sheet: a quote in a message leads to that message.
    func passages(_ hub: Hub) -> some View {
        navigationDestination(for: Navigator.Route.self) { route in
            if case .passage(let name, let id) = route { PassagePage(hub: hub, name: name, target: id, inSheet: true) }
        }
    }
}
