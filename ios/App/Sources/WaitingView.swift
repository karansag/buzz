import BuzzKit
import SwiftUI

struct WaitingView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette

    var body: some View {
        let cards = hub.answerCards
        let alerts = hub.snapshot?.screenAlerts ?? []
        List {
            ForEach(alerts) { alert in
                Group {
                    if alert.running {
                        SidebarLink(value: Route.screen(alert.id)) {
                            screenPrompt(alert)
                        }
                        .accessibilityIdentifier("screen-alert-\(alert.id)")
                    } else {
                        screenPrompt(alert)
                    }
                }
                .buzzRow(palette)
            }
            ForEach(cards) { card in
                QuestionCard(hub: hub, card: card).buzzRow(palette)
            }
        }
        .opensTasks(hub)
        .listStyle(.plain)
        .buzzPage(palette)
        .buzzTitle("Waiting")
        .refreshable { await hub.refresh() }
        .overlay {
            if cards.isEmpty && alerts.isEmpty && hub.snapshot != nil {
                ContentUnavailableView(
                    "Nothing waiting", systemImage: "checkmark.circle",
                    description: Text("Questions and screen alerts will appear here.")
                )
                .accessibilityIdentifier("waiting-empty")
            }
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private func screenPrompt(_ alert: Snapshot.ScreenAlert) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Label(alert.id, systemImage: alert.running ? "terminal" : "pause.circle")
                .font(.system(.subheadline, design: .monospaced).bold())
                .foregroundStyle(palette.accent)
            Text(alert.detail).font(.system(.callout))
        }
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
        .accessibilityHint(alert.running ? "Open screen" : "")
    }
}

private struct QuestionCard: View {
    @Environment(\.buzz) private var palette
    let hub: Hub
    let card: AnswerCard

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(card.agent).font(.system(.subheadline, design: .monospaced).bold())
                Spacer()
                if let question = card.questions.first { TimeLabel(date: question.message.date) }
            }
            if card.questions.isEmpty {
                Label(
                    card.askedAgain ? "Asked again · earlier draft" : "Earlier draft", systemImage: "pencil"
                )
                .font(.caption.bold())
                Text("This reply still goes to the earlier message.").font(.footnote)
                if !card.originalText.isEmpty { MessageText(card.originalText).textSelection(.enabled) }
            }
            ForEach(card.questions) { question in
                if question.maybeAnswered {
                    Label("Possibly answered", systemImage: "questionmark.bubble")
                        .font(.caption.bold())
                }
                MessageText(question.text).textSelection(.enabled)
                    .accessibilityIdentifier("sample-waiting")
                if card.questions.count > 1 && question.canClose { CloseQuestion(hub: hub, question: question) }
                if let reason = question.reason, !reason.isEmpty {
                    Text(reason).font(.footnote).foregroundStyle(palette.textDim)
                }
            }
            if !card.questions.isEmpty && !card.originalText.isEmpty
                && !card.questions.contains(where: { $0.text == card.originalText })
            {
                DisclosureGroup("Original message") {
                    MessageText(card.originalText).textSelection(.enabled)
                }
            }
            ForEach(hub.outbox.items(for: card.id).filter { $0.destination == card.id }) { item in
                PendingRow(hub: hub, item: item)
            }
            if hub.agent(card.agent) != nil {
                SendField(hub: hub, destination: card.id, prompt: "Answer \(card.agent)", answer: card)
            } else {
                Text("This sender cannot receive replies.").font(.footnote)
                Text(hub.drafts[card.id].text).textSelection(.enabled)
            }
            ScrollView(.horizontal) {
                HStack(spacing: 14) {
                    SidebarLink(value: Route.chat(card.agent)) { Text("Open chat") }.frame(minHeight: 44)
                    ForEach(Set(card.questions.flatMap(\.taskIDs)).sorted(), id: \.self) { id in
                        SidebarLink(value: Route.thread(id)) { Text("Task #\(String(id))") }.frame(minHeight: 44)
                    }
                    if card.questions.count == 1, let only = card.questions.first, only.canClose {
                        CloseQuestion(hub: hub, question: only)
                    }
                }
                .buttonStyle(.borderless)
                .font(.system(.footnote, design: .monospaced))
            }
        }
        .padding(.top, 8)
    }
}

private struct CloseQuestion: View {
    let hub: Hub
    let question: Question
    @State private var pending: Question?
    @State private var confirming = false
    @State private var closing = false
    @State private var problem: String?

    var body: some View {
        Button("No answer needed") {
            pending = question
            confirming = true
        }
        .frame(minHeight: 44)
        .buttonStyle(.borderless)
        .font(.system(.footnote, design: .monospaced))
        .disabled(closing)
        .confirmationDialog(
            "Close without replying?", isPresented: $confirming,
            titleVisibility: .visible, presenting: pending
        ) { original in
            Button("Close question") {
                closing = true
                problem = nil
                Task {
                    defer { closing = false }
                    do { try await hub.close(original) } catch { problem = error.localizedDescription }
                }
            }
        } message: { original in
            Text(MessageText.line(original.text))
        }
        if let problem { Notice(message: problem) }
    }
}
