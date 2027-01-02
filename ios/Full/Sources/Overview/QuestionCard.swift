import BuzzKit
import SwiftUI

/// A question with its answer field. The field belongs to the message that
/// asked: a newer question never takes over a text that was begun.
struct QuestionCard: View {
    let hub: Hub
    let card: AnswerCard
    @Environment(\.buzz) private var palette
    @Environment(Navigator.self) private var navigator
    @State private var problem: String?
    @State private var isClosing = false

    // A row can stay in place while its source is replaced. Never close
    // a different question or act on an old version of the same question.
    private var current: [Question] {
        hub.questions.filter { $0.agent == card.agent && $0.message.id == card.messageID }
    }
    private var closable: [Question] { card.questions == current ? card.questions.filter(\.canClose) : [] }
    /// Words in the field: closing would leave them without a question.
    private var canClose: Bool { !closable.isEmpty && !isClosing && hub.drafts[card.id].isBlank }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(card.agent).font(.system(.subheadline, design: .monospaced).bold())
                if let team = hub.team(hub.agent(card.agent)?.teamID) {
                    Text(team.name).font(.caption).foregroundStyle(palette.textDim).lineLimit(1)
                }
                Spacer()
                if let question = card.questions.first { TimeLabel(date: question.message.date) }
            }
            if card.questions.isEmpty {
                Label(card.askedAgain ? "Asked again · earlier draft" : "Earlier draft", systemImage: "pencil").font(.caption.bold())
                Text("This reply still goes to the earlier message.").font(.footnote)
                if !card.originalText.isEmpty { MessageText(card.originalText).textSelection(.enabled) }
            }
            ForEach(card.questions) { question in
                let status = current.first { $0.id == question.id } ?? question
                if status.maybeAnswered {
                    Label("Possibly answered", systemImage: "questionmark.bubble").font(.caption.bold())
                }
                MessageText(question.text).textSelection(.enabled).accessibilityIdentifier("question-\(card.messageID)")
                if let reason = status.reason, !reason.isEmpty {
                    Text(reason).font(.footnote).foregroundStyle(palette.textDim)
                }
            }
            if !card.questions.isEmpty, !card.originalText.isEmpty, !card.questions.contains(where: { $0.text == card.originalText }) {
                DisclosureGroup("Whole message") { MessageText(card.originalText).textSelection(.enabled) }
            }
            ForEach(hub.outbox.items(for: card.id).filter { $0.destination == card.id }) { PendingRow(hub: hub, item: $0) }
            if hub.agent(card.agent) != nil {
                SendField(hub: hub, destination: card.id, prompt: "Answer \(card.agent)", answer: card)
            } else {
                Text("This sender cannot receive replies.").font(.footnote)
                Text(hub.drafts[card.id].text).textSelection(.enabled)
            }
            if !card.questions.isEmpty && current.isEmpty {
                Text("This reply still goes to the earlier message.").font(.footnote)
                    .accessibilityIdentifier("earlier-answer")
            }
            if let problem { Notice(message: problem) }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { links }
                VStack(alignment: .leading) { links }
            }
            .buttonStyle(.borderless)
            .font(.system(.footnote, design: .monospaced))
        }
        .padding(.vertical, 8)
        .swipeActions(allowsFullSwipe: false) { if canClose { closeButton } }
    }

    @ViewBuilder private var links: some View {
        NavigationLink("Open chat", value: Navigator.Route.chat(card.agent))
            .navigationLinkIndicatorVisibility(.hidden) // It would stand between the buttons.
            .frame(minHeight: 44)
        ForEach(Set(card.questions.flatMap(\.taskIDs)).sorted(), id: \.self) { id in
            Button("Task #\(String(id))") { navigator.task = id }
                .frame(minHeight: 44)
                .accessibilityIdentifier("open-task-\(id)")
        }
        if !closable.isEmpty { closeButton.disabled(!canClose).frame(minHeight: 44) }
    }

    private var closeButton: some View {
        Button("No answer needed") {
            isClosing = true
            problem = nil
            Task {
                defer { isClosing = false }
                do { for question in closable { try await hub.close(question) } } catch { problem = error.localizedDescription }
            }
        }
    }
}
