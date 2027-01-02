import BuzzKit
import SwiftUI

/// What waits for the owner, the most urgent kind first: a screen that asks or
/// is stuck, a question, an error. Below: what finished since the last visit,
/// what the brief closed, the chats that rest, and the machines.
struct OverviewPage: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    @Environment(\.scenePhase) private var phase
    @State private var showsAll = false
    @State private var showsAutomation = false
    @State private var result: ControlResult?

    @State private var editing: AnswerPosition<Card>?

    private enum Card: Identifiable {
        case alert(Snapshot.ScreenAlert)
        case question(AnswerCard)
        case error(ErrorCard)

        var id: String {
            switch self {
            case .alert(let alert): "alert-\(alert.id)"
            case .question(let card): "question-\(card.agent)-\(card.messageID)"
            case .error(let card): card.id
            }
        }
    }

    @State private var minute = Date.now

    private var cards: [Card] {
        (hub.snapshot?.screenAlerts ?? []).map(Card.alert) + hub.answerCards.map(Card.question) + hub.errorCards.map(Card.error)
    }

    var body: some View {
        let latest = cards
        let cards = editing?.keepingPlace(in: latest) ?? latest
        let current = Set(latest.map(\.id))
        let shown = showsAll ? cards : Array(cards.prefix(10))
        List {
            ForEach(shown) { card in
                Group {
                    switch card {
                    case .alert(let alert): AlertCard(alert: alert)
                    case .question(let answer):
                        QuestionCard(hub: hub, card: answer)
                            .environment(\.composerFocus, Binding(get: { editing?.id == card.id }, set: { active in
                                if active {
                                    editing = AnswerPosition(editing: card.id, in: shown)
                                } else if editing?.id == card.id {
                                    editing = nil
                                }
                            }))
                    case .error(let error): ErrorRow(error: error)
                    }
                }
                // Retired rows above the editor reserve space but cannot act.
                .disabled(!current.contains(card.id) && editing?.id != card.id)
                .readingWidth()
                .buzzRow(palette)
                // On the row itself: inside the group SwiftUI does not find it.
                // No full swipe: a long swipe never puts an error aside unread.
                .swipeActions(allowsFullSwipe: false) {
                    if case .error(let error) = card {
                        Button("I know", systemImage: "checkmark") { hub.visits.putAside(error.id) }.tint(palette.accent)
                    }
                }
            }
            if cards.count > shown.count {
                Button("Show all \(cards.count)") { showsAll = true }.buzzRow(palette)
            }
            OverviewRest(hub: hub, minute: minute, result: $result)
        }
        .everyMinute($minute)
        .onDisappear { editing = nil }
        .listStyle(.plain)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await hub.refresh() }
        .overlay {
            if hub.snapshot == nil {
                ProgressView("Loading…")
            } else if cards.isEmpty && hub.overviewIsQuiet(at: max(minute, .now)) {
                ContentUnavailableView("Nothing waits for you", systemImage: "checkmark.circle")
                    .accessibilityIdentifier("overview-empty")
            }
        }
        .buzzTitle("Overview")
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Automation", systemImage: "gearshape.2") { showsAutomation = true }
                    .accessibilityIdentifier("automation")
            }
        }
        .resultAlert($result)
        .sheet(isPresented: $showsAutomation) { AutomationSheet(hub: hub).buzzTheme(palette) }
        // A visit counts only while the app is in front.
        .onAppear { hub.visits.look() }
        .onChange(of: phase) { if phase == .active { hub.visits.look() } }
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

private struct ErrorRow: View {
    let error: ErrorCard
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationLink(value: Navigator.Route.chat(error.agent)) {
            VStack(alignment: .leading, spacing: 3) {
                Label(error.agent, systemImage: "exclamationmark.triangle")
                    .font(.system(.subheadline, design: .monospaced).bold())
                    .foregroundStyle(palette.danger)
                Text(error.error).font(.system(.callout))
            }
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Swipe for I know")
        }
        .accessibilityIdentifier("error-\(error.agent)")
    }
}
