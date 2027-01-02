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
    /// The owner has gone on from the message.
    @State private var moved = false
    /// The row to keep in the middle while the page gets another size.
    @State private var held: Int?
    @State private var settling: Task<Void, Never>?
    @State private var spot = Spot()
    @Environment(\.buzz) private var palette

    init(hub: Hub, agent: String, target: Int, @ViewBuilder row: @escaping (Message) -> Row) {
        (self.agent, self.target, self.row) = (agent, target, row)
        _passage = State(initialValue: Passage(agent, around: target, hub: hub))
    }

    var body: some View {
        let messages = passage.messages
        ScrollViewReader { proxy in
            ScrollView {
                // Not lazy: with guessed heights the jump to a row misses. It is some 40 rows.
                VStack(alignment: .leading, spacing: 10) {
                    if passage.hasOlder {
                        Button("Earlier messages") { goOn(); Task { await passage.loadOlder() } }.frame(maxWidth: .infinity)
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
                            // Each row is as wide as the page. Were only the column in the
                            // middle, a turn would leave it at its old place sideways.
                            .readingWidth(860)
                            .onGeometryChange(for: CGFloat?.self) {
                                message.id == (held ?? target) ? $0.frame(in: .scrollView).midY : nil
                            } action: { middle in
                                if let middle { (spot.row, spot.middle) = (message.id, middle) }
                            }
                            .id(message.id)
                    }
                    if passage.hasNewer {
                        Button("Later messages") { goOn(); Task { await passage.loadNewer() } }.frame(maxWidth: .infinity)
                    }
                    if let problem = passage.problem {
                        Notice(message: problem.localizedDescription) { Task { await passage.retry() } }.readingWidth(860)
                    } else if passage.isMissing {
                        Notice(message: "This message is not in the chat with \(agent).").readingWidth(860)
                    } else if messages.isEmpty || passage.isLoading {
                        ProgressView().frame(maxWidth: .infinity)
                    }
                }
                .scrollTargetLayout()
                .padding()
            }
            // It also holds the place when earlier messages come in above.
            .scrollPosition(id: $place, anchor: .center)
            .task { await passage.open() }
            // Also when the first load came only by "Try again".
            .onChange(of: messages.contains { $0.id == target }, initial: true) { _, here in
                guard here else { return }
                place = target
                keep(target, proxy)
            }
            .onScrollPhaseChange { _, phase in if phase == .interacting { goOn() } }
            .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
                spot.height = size.height
                if passage.messages.contains(where: { $0.id == target }) { keep(moved ? place : target, proxy) }
            }
        }
        .buzzTitle(agent)
        .navigationBarTitleDisplayMode(.inline)
        .buzzPage(palette)
        .opensFiles()
    }

    private func goOn() {
        moved = true
        settling?.cancel()
        held = nil
    }

    /// Bring this row into the middle, and look if it is there. One jump can
    /// miss: rows may get their height later, and at a new size iOS keeps the
    /// upper corner of a row where it was. The owner's finger ends it.
    private func keep(_ row: Int?, _ proxy: ScrollViewProxy) {
        guard let row = held ?? row else { return }
        held = row
        settling?.cancel()
        settling = Task {
            var good = 0
            for _ in 0..<12 where good < 2 {
                do { try await Task.sleep(for: .milliseconds(200)) } catch { return }
                if spot.row == row, abs(spot.middle / max(spot.height, 1) - 0.5) < 0.15 {
                    good += 1
                } else {
                    good = 0
                    proxy.scrollTo(row, anchor: .center)
                }
            }
            held = nil
        }
    }
}

/// Where the row to keep stands. It changes with each scroll, so it draws nothing.
@MainActor private final class Spot {
    var row: Int?
    var middle: CGFloat = 0
    var height: CGFloat = 0
}
