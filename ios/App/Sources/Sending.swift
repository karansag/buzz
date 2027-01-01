import BuzzKit
import SwiftUI

/// Bind the field straight to the destination. BuzzKit clears the draft
/// only after saving its outbox item, including the client ID.
struct SendField: View {
    let hub: Hub
    let destination: Destination
    let prompt: String
    var answer: AnswerCard? = nil
    @State private var error: String?

    var body: some View {
        let drafts = hub.drafts
        let text = Binding(
            get: { drafts[destination].text },
            set: { value in
                if let answer { hub.editAnswer(value, on: answer) } else { drafts[destination].text = value }
            }
        )
        VStack(alignment: .leading, spacing: 4) {
            if let problem = drafts.problem { Notice(message: problem) }
            if let error { Notice(message: error) }
            DictationNotes(dictation: hub.dictation, destination: destination)
            Composer(prompt: prompt, text: text, dictation: hub.dictation, destination: destination) {
                error = nil
                // Also for a send from the keyboard.
                guard !hub.dictation.isBusy(for: destination) else {
                    error = "Not sent yet: the words you spoke are still on their way."
                    return
                }
                do throws(Hub.SendProblem) {
                    try hub.send(destination)
                } catch {
                    switch error {
                    case .empty: self.error = "Enter some text first."
                    case .cannotRead: self.error = "This sender cannot receive replies."
                    case .notSaved(let reason): self.error = "Not sent. " + reason
                    }
                }
            }
        }
    }
}

struct PendingRow: View {
    let hub: Hub
    @State private var confirming = false
    let item: OutgoingItem

    private var isComment: Bool {
        if case .task = item.destination { return true }
        return false
    }

    private var canDiscard: Bool {
        switch item.state {
        case .waiting, .retrying, .unclear, .refused: true
        case .sending, .sent, .takingBack: false
        }
    }

    private var label: String {
        switch item.state {
        case .waiting: "Queued"
        case .sending: "Sending…"
        case .retrying: "Delivery unconfirmed. Retrying…"
        case .unclear: "Delivery unconfirmed"
        case .refused: "Not sent"
        case .takingBack: "Checking with the hub…"
        case .sent: "Received by the hub"
        }
    }

    private var reason: String? {
        switch item.state {
        case .refused(let text), .unclear(let text), .retrying(let text): text
        default: nil
        }
    }

    var body: some View {
        VStack(alignment: .trailing) {
            Bubble(
                by: "You", date: item.date, text: item.text, mine: true,
                reply: item.quote?.text, status: label, detail: reason, chat: !isComment)
            if item.needsOwner {
                Button("Try again", systemImage: "arrow.clockwise") {
                    hub.outbox.sendAgain(item.id)
                }
                .buttonStyle(.bordered)
            }
            if canDiscard {
                Button("Discard from outbox", role: .destructive) { confirming = true }
                    .buttonStyle(.borderless)
                    .confirmationDialog("Discard this message?", isPresented: $confirming) {
                        Button("Discard from outbox", role: .destructive) {
                            Task { await hub.takeBack(item, intoDraft: false) }
                        }
                    } message: {
                        Text(
                            "This removes your queued copy. If delivery is unconfirmed, it may already have arrived."
                        )
                    }
            }
        }
    }
}
