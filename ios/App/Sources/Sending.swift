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
        WithFiles(hub: hub, destination: destination) {
            if let problem = drafts.problem { Notice(message: problem) }
            if let error { Notice(message: error) }
            DictationNotes(dictation: hub.dictation, destination: destination)
            Composer(prompt: prompt, text: text, dictation: hub.dictation, destination: destination,
                     hasFiles: !drafts[destination].attached.isEmpty) {
                error = nil
                do throws(Hub.SendProblem) {
                    try hub.send(destination)
                } catch {
                    switch error {
                    case .empty: self.error = "Enter some text first."
                    case .notRecording: self.error = "The microphone is not open yet."
                    case .nothingHeard: break // the note of the microphone says it
                    case .needsText: self.error = "A comment needs some text beside its files."
                    case .stillAdding: self.error = "Not sent yet: a file is still being added."
                    case .tooManyFiles: self.error = "A message takes up to \(AttachedFile.mostFiles) files."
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
        case .writingDown, .waiting, .retrying, .unclear, .refused: true
        case .sending, .sent, .takingBack: false
        }
    }

    private var label: String {
        switch item.state {
        case .writingDown:
            if needsWords { "Not sent" } else if recording?.goesOn == true { "Not written down yet. Retrying…" } else { "Writing down, then sending…" }
        case .waiting: "Queued"
        case .sending:
            if let done = hub.outbox.uploads[item.id], done < item.attached.count { "Uploading file \(done + 1) of \(item.attached.count)…" } else { "Sending…" }
        case .retrying: "Delivery unconfirmed. Retrying…"
        case .unclear: "Delivery unconfirmed"
        case .refused: "Not sent"
        case .takingBack: "Checking with the hub…"
        case .sent: "Received by the hub"
        }
    }

    private var recording: Recording? { hub.recording(of: item) }

    /// It does not get its words by itself.
    private var needsWords: Bool {
        guard item.state == .writingDown else { return false }
        return recording.map { $0.problem != nil && !$0.goesOn } ?? true
    }

    private var reason: String? {
        switch item.state {
        case .writingDown: recording.map(\.problem) ?? "The recording is no longer on this device."
        case .refused(let text), .unclear(let text), .retrying(let text): text
        default: nil
        }
    }

    var body: some View {
        VStack(alignment: .trailing) {
            if !item.attached.isEmpty { WaitingFiles(hub: hub, files: item.attached) }
            Bubble(
                by: "You", date: item.date, text: item.text, mine: true,
                reply: item.quote?.text, status: label, detail: reason, chat: !isComment)
            if item.needsOwner {
                Button("Try again", systemImage: "arrow.clockwise") {
                    hub.outbox.sendAgain(item.id)
                }
                .buttonStyle(.bordered)
            }
            if item.state == .writingDown {
                HStack(spacing: 16) {
                    if needsWords, let recording { Button("Try again", systemImage: "arrow.clockwise") { hub.dictation.tryAgain(recording) } }
                    Button("Edit", systemImage: "pencil") { Task { await hub.takeBack(item, intoDraft: true) } }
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
                            item.state == .writingDown
                                ? "This deletes your text and the recording. Nothing was sent."
                                : "This removes your queued copy. If delivery is unconfirmed, it may already have arrived."
                        )
                    }
            }
        }
    }
}
