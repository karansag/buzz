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
                            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { spot.rows[message.id] = $0 }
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
            .scrollPosition(id: $place, anchor: .center)
            .task { await passage.open() }
            // Also when the first load came only by "Try again".
            .onChange(of: messages.contains { $0.id == target }, initial: true) { _, here in
                guard here else { return }
                place = target
                findTarget(proxy)
            }
            .onScrollPhaseChange { _, phase in if phase == .interacting { goOn() } }
            // Earlier messages came in above: what the owner sees stays where it is.
            .onChange(of: messages.first?.id) { old, _ in
                guard old != nil, let (row, anchor) = spot.visible() else { return }
                proxy.scrollTo(row, anchor: anchor)
            }
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { page in
                spot.page = page
                if passage.messages.contains(where: { $0.id == target }) { findTarget(proxy) }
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
    }

    /// Bring the message into the middle, and look if it is there. One jump can
    /// miss: rows may get their height later, and at a new size iOS keeps the
    /// upper corner of a row where it was. That is right once the owner has gone
    /// on, maybe to the middle of a long message: then this does nothing.
    private func findTarget(_ proxy: ScrollViewProxy) {
        guard !moved else { return }
        settling?.cancel()
        settling = Task {
            var good = 0
            for _ in 0..<12 where good < 2 {
                do { try await Task.sleep(for: .milliseconds(200)) } catch { return }
                if let row = spot.rows[target], abs(row.midY - spot.page.midY) < 0.15 * spot.page.height {
                    good += 1
                } else {
                    good = 0
                    proxy.scrollTo(target, anchor: .center)
                }
            }
        }
    }
}

/// Where the page and its rows stand. It changes with each scroll, so it draws nothing.
@MainActor private final class Spot {
    var page = CGRect.zero
    var rows: [Int: CGRect] = [:]

    /// A row in sight, and the anchor that puts it where it is now: the same
    /// part of the row and of the page lie on each other.
    func visible() -> (Int, UnitPoint)? {
        let free = rows.mapValues { page.height - $0.height }
        let seen = rows.filter { $0.value.maxY > page.minY && $0.value.minY < page.maxY && abs(free[$0.key] ?? 0) > 20 }
        // Best one that is there in full. Of a longer one its middle part is.
        let whole = seen.filter { page.minY <= $0.value.minY && $0.value.maxY <= page.maxY }
        guard let (id, row) = (whole.isEmpty ? seen : whole).min(by: { $0.key < $1.key }), let space = free[id] else { return nil }
        return (id, UnitPoint(x: 0.5, y: (row.minY - page.minY) / space))
    }
}
