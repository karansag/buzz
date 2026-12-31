import BuzzKit
import SwiftUI

struct WaitingView: View {
    let hub: Hub

    var body: some View {
        let cards = hub.answerCards
        List {
            ForEach(cards) { card in
                Section { QuestionCard(hub: hub, card: card) }
            }
        }
        .listSectionSpacing(.compact)
        .navigationTitle("Waiting")
        .refreshable { await hub.refresh() }
        .overlay {
            if cards.isEmpty && hub.snapshot != nil {
                ContentUnavailableView(
                    "Nothing waiting", systemImage: "checkmark.circle",
                    description: Text("Questions for you will appear here."))
            }
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

private struct QuestionCard: View {
    let hub: Hub
    let card: AnswerCard

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(card.agent).font(.headline)
                Spacer()
                if let question = card.questions.first { TimeLabel(date: question.message.date) }
            }
            if card.questions.isEmpty {
                Label(
                    card.askedAgain ? "Asked again · earlier draft" : "Earlier draft", systemImage: "pencil"
                )
                .font(.caption.bold())
                Text("This reply still goes to the earlier message.").font(.footnote)
                if !card.originalText.isEmpty { Text(card.originalText).textSelection(.enabled) }
            }
            ForEach(card.questions) { question in
                if question.maybeAnswered {
                    Label("Possibly answered", systemImage: "questionmark.bubble")
                        .font(.caption.bold())
                }
                Text(question.text).textSelection(.enabled)
                    .accessibilityIdentifier("sample-waiting")
                if let reason = question.reason, !reason.isEmpty {
                    Text(reason).font(.footnote).foregroundStyle(.secondary)
                }
            }
            if !card.questions.isEmpty && !card.originalText.isEmpty
                && !card.questions.contains(where: { $0.text == card.originalText })
            {
                DisclosureGroup("Original message") {
                    Text(card.originalText).textSelection(.enabled)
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
        }
        .padding(.vertical, 6)
        NavigationLink(value: Route.chat(card.agent)) {
            Label("Open chat", systemImage: "bubble.left")
        }
        ForEach(Set(card.questions.flatMap(\.taskIDs)).sorted(), id: \.self) { id in
            NavigationLink(value: Route.thread(id)) {
                Label("Task #\(String(id))", systemImage: "checklist")
            }
        }
    }
}
