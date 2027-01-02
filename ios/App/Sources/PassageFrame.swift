import BuzzKit
import SwiftUI

/// The part of a chat around an older message, opened from a quote, a search
/// or a pin. It only shows: the chat's own page is where the owner writes.
struct PassageFrame<Row: View>: View {
    private let agent: String
    private let target: Int
    private let row: (Message) -> Row
    @State private var passage: Passage
    @State private var place: Int?
    @State private var moved = false
    @Environment(\.buzz) private var palette

    init(hub: Hub, agent: String, target: Int, @ViewBuilder row: @escaping (Message) -> Row) {
        (self.agent, self.target, self.row) = (agent, target, row)
        _passage = State(initialValue: Passage(agent, around: target, hub: hub))
    }

    var body: some View {
        let messages = passage.messages
        ScrollViewReader { proxy in
            ScrollView {
                // Not lazy: after a turn a lazy one kept the old places of its rows. It is some 40 rows.
                VStack(alignment: .leading, spacing: 10) {
                    if passage.hasOlder {
                        Button("Earlier messages") { moved = true; Task { await passage.loadOlder() } }.frame(maxWidth: .infinity)
                    }
                    ForEach(messages) { message in
                        row(message)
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
                        Button("Later messages") { moved = true; Task { await passage.loadNewer() } }.frame(maxWidth: .infinity)
                    }
                    if let problem = passage.problem {
                        Notice(message: problem.localizedDescription) { Task { await passage.retry() } }
                    } else if passage.isMissing {
                        Notice(message: "This message is not in the chat with \(agent).")
                    } else if messages.isEmpty || passage.isLoading {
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
            // While the page still moves, the row in the middle can be another one,
            // and turning the iPad would keep that. Until the owner goes on, it is this one.
            .onScrollPhaseChange { _, phase in if phase == .interacting { moved = true } }
            .onScrollGeometryChange(for: CGSize.self, of: \.containerSize) { _, _ in
                guard !moved, passage.messages.contains(where: { $0.id == target }) else { return }
                place = target
                proxy.scrollTo(target, anchor: .center)
            }
        }
        .buzzTitle(agent)
        .navigationBarTitleDisplayMode(.inline)
        .buzzPage(palette)
        .opensFiles()
    }
}
