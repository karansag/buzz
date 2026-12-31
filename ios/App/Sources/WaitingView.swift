import BuzzKit
import SwiftUI

struct WaitingView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette

    var body: some View {
        let cards = hub.answerCards
        List {
            ForEach(cards) { card in
                QuestionCard(hub: hub, card: card).buzzRow(palette)
            }
        }
        .listStyle(.plain)
        .buzzPage(palette)
        .navigationTitle("Waiting")
        .refreshable { await hub.refresh() }
        .overlay {
            if cards.isEmpty && hub.snapshot != nil {
                ContentUnavailableView(
                    "Nothing waiting", systemImage: "checkmark.circle",
                    description: Text("Questions for you will appear here.")
                )
                .accessibilityIdentifier("waiting-empty")
            }
        }
        .scrollDismissesKeyboard(.interactively)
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
                if !card.originalText.isEmpty { Text(card.originalText).textSelection(.enabled) }
            }
            ForEach(card.questions) { question in
                if question.maybeAnswered {
                    Label("Possibly answered", systemImage: "questionmark.bubble")
                        .font(.caption.bold())
                }
                Text(question.text).textSelection(.enabled)
                    .accessibilityIdentifier("sample-waiting")
                if question.canClose { CloseQuestion(hub: hub, question: question) }
                if let reason = question.reason, !reason.isEmpty {
                    Text(reason).font(.footnote).foregroundStyle(palette.textDim)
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
            ScrollView(.horizontal) {
                HStack(spacing: 22) {
                    NavigationLink("Open chat", value: Route.chat(card.agent)).frame(minHeight: 44)
                    ForEach(Set(card.questions.flatMap(\.taskIDs)).sorted(), id: \.self) { id in
                        NavigationLink("Task #\(String(id))", value: Route.thread(id)).frame(minHeight: 44)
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
        .font(.callout)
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
            Text(original.text)
        }
        if let problem { Notice(message: problem) }
    }
}
