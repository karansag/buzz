import BuzzKit
import SwiftUI

/// The part of a chat around an older message, opened from a quote. It only
/// shows: the chat's own page is where the owner writes.
struct PassageView: View {
    let hub: Hub
    let agent: String
    let target: Int
    @State private var part: Passage
    @Environment(\.buzz) private var palette

    init(hub: Hub, agent: String, target: Int) {
        self.hub = hub
        self.agent = agent
        self.target = target
        _part = State(initialValue: Passage(agent, around: target, hub: hub))
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if part.hasOlder {
                        Button("Earlier messages") { Task { await part.loadOlder() } }
                            .frame(maxWidth: .infinity)
                    }
                    if let problem = part.problem {
                        Notice(message: problem.localizedDescription) { Task { await part.open() } }
                    } else if part.isMissing {
                        Notice(message: "That message is no longer in this chat.")
                    }
                    ForEach(part.messages) { message in
                        MessageRow(hub: hub, message: message, showTime: true)
                            .background(palette.accent.opacity(message.id == target ? 0.18 : 0),
                                        in: RoundedRectangle(cornerRadius: 12))
                            .id(message.id)
                    }
                    if part.isLoading { ProgressView().frame(maxWidth: .infinity) }
                    if part.hasNewer {
                        Button("Later messages") { Task { await part.loadNewer() } }
                            .frame(maxWidth: .infinity)
                    }
                }
                .padding()
            }
            .task {
                await part.open()
                proxy.scrollTo(target, anchor: .center)
            }
        }
        .navigationTitle(agent)
        .navigationBarTitleDisplayMode(.inline)
        .buzzPage(palette)
        .accessibilityIdentifier("passage-\(target)")
    }
}
