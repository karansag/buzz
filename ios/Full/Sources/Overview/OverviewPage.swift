import BuzzKit
import SwiftUI

/// What waits for the owner, the most urgent kind first: a screen that asks or
/// is stuck, a question, an error.
struct OverviewPage: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    @State private var showsAll = false

    private enum Card: Identifiable {
        case alert(Snapshot.ScreenAlert)
        case question(AnswerCard)
        case error(Agent)

        var id: String {
            switch self {
            case .alert(let alert): "alert-\(alert.id)"
            case .question(let card): "question-\(card.agent)-\(card.messageID)"
            case .error(let agent): "error-\(agent.id)"
            }
        }
    }

    private var cards: [Card] {
        let failed = (hub.snapshot?.agents ?? []).filter { $0.isRunning && $0.activity.error != nil }
            .sorted { ($0.activity.since ?? .distantPast) < ($1.activity.since ?? .distantPast) }
        return (hub.snapshot?.screenAlerts ?? []).map(Card.alert) + hub.answerCards.map(Card.question) + failed.map(Card.error)
    }

    var body: some View {
        let cards = cards
        let shown = showsAll ? cards : Array(cards.prefix(10))
        List {
            ForEach(shown) { card in
                Group {
                    switch card {
                    case .alert(let alert): AlertCard(alert: alert)
                    case .question(let card): QuestionCard(hub: hub, card: card)
                    case .error(let agent): ErrorCard(agent: agent)
                    }
                }
                .readingWidth()
                .buzzRow(palette)
            }
            if cards.count > shown.count {
                Button("Show all \(cards.count)") { showsAll = true }.buzzRow(palette)
            }
        }
        .listStyle(.plain)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await hub.refresh() }
        .overlay {
            if hub.snapshot == nil {
                ProgressView("Loading…")
            } else if cards.isEmpty {
                ContentUnavailableView("Nothing waits for you", systemImage: "checkmark.circle")
                    .accessibilityIdentifier("overview-empty")
            }
        }
        .buzzTitle("Overview")
        .buzzPage(palette)
    }
}

private struct AlertCard: View {
    let alert: Snapshot.ScreenAlert
    @Environment(\.buzz) private var palette

    var body: some View {
        if alert.running {
            NavigationLink(value: Navigator.Route.screen(alert.id)) { content }
                .accessibilityIdentifier("alert-\(alert.id)")
        } else {
            content
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 3) {
            Label(alert.id, systemImage: alert.running ? "terminal" : "pause.circle")
                .font(.system(.subheadline, design: .monospaced).bold())
                .foregroundStyle(palette.accent)
            Text(alert.detail).font(.system(.callout))
        }
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityHint(alert.running ? "Opens its terminal" : "")
    }
}

private struct ErrorCard: View {
    let agent: Agent
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationLink(value: Navigator.Route.chat(agent.id)) {
            VStack(alignment: .leading, spacing: 3) {
                Label(agent.id, systemImage: "exclamationmark.triangle")
                    .font(.system(.subheadline, design: .monospaced).bold())
                    .foregroundStyle(palette.danger)
                Text(agent.activity.error ?? "").font(.system(.callout))
            }
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}
