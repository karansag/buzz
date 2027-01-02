import BuzzKit
import SwiftUI

/// Bind the field straight to the destination. BuzzKit clears the draft
/// only after saving its outbox item, including the client ID.
struct SendField: View {
    let hub: Hub
    let destination: Destination
    let prompt: String
    var answer: AnswerCard? = nil
    /// Those a comment's field shows, for what the owner says.
    var readers: CommentReaders? = nil
    /// In place of `hub.send`, for a page that adds something to it.
    var send: (() throws(Hub.SendProblem) -> Void)? = nil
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
            // What the text answers comes first, above its files.
            if let reply = hub.reply(in: destination) { ReplyBar(reply: reply, drop: hub.canDropReply(in: destination) ? { hub.dropReply(in: destination) } : nil) }
            WithFiles(hub: hub, destination: destination) {
                if let problem = drafts.problem { Notice(message: problem) }
                if let error { Notice(message: error) }
                DictationNotes(dictation: hub.dictation, destination: destination)
                Composer(prompt: prompt, text: text, dictation: hub.dictation, destination: destination, readers: readers,
                         hasFiles: !drafts[destination].attached.isEmpty) {
                    error = nil
                    do throws(Hub.SendProblem) {
                        if let send { try send() } else { try hub.send(destination) }
                    } catch {
                        switch error {
                        case .empty: self.error = "Enter some text first."
                        case .notRecording: self.error = "The microphone is not open yet."
                        case .nothingHeard: break // the note of the microphone says it
                        case .needsText: self.error = "A comment needs some text beside its files."
                        case .readersChanged: self.error = "Not sent: who gets it has just changed. Look above the field, then send again."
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
}

/// A comment, and who gets it: one small line above the field, also a menu.
/// The field is the same one before and after the task is loaded: a new one
/// would end a recording and close the keyboard. Only the line needs the task.
struct CommentField: View {
    let hub: Hub
    let id: Int
    let task: BuzzTask?

    var body: some View {
        let place = Destination.task(id), menu = task.map { hub.commentChoices(for: $0) }
        VStack(alignment: .leading, spacing: 4) {
            if let (choices, chosen) = menu {
                Menu {
                    Picker("Who gets it", selection: Binding(get: { chosen.kind }, set: { hub.drafts[place].readers = $0 })) {
                        ForEach(choices) { Text($0.label).tag($0.kind) }
                    }
                } label: {
                    Label("To \(chosen.label)", systemImage: "chevron.up.chevron.down").font(.caption)
                        .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
                }
                .disabled(choices.count < 2)
                .accessibilityIdentifier("comment-readers")
            }
            SendField(hub: hub, destination: place, prompt: "Add a comment", readers: menu?.shown.kind) { () throws(Hub.SendProblem) in
                if let task, let menu { try hub.comment(on: task, seen: menu.shown) } else { try hub.send(place) }
            }
        }
    }
}

/// Who and what the text answers, above the field, with a cross to take it back.
struct ReplyBar: View {
    let reply: Message.Quote
    /// None for the reply of words that were said before.
    let drop: (() -> Void)?
    @Environment(\.buzz) private var palette

    var body: some View {
        let who = reply.sender == Message.owner ? "you" : reply.sender
        HStack(alignment: .top, spacing: 8) {
            Rectangle().fill(palette.accent).frame(width: 3).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Replying to \(who)").font(.caption.bold()).foregroundStyle(palette.accent)
                Text(MessageText.line(reply.text)).font(.callout).lineLimit(2).foregroundStyle(palette.textDim)
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Replying to \(who): \(MessageText.line(reply.text))")
            // On the texts, not the row: so the cross keeps its own name.
            .accessibilityIdentifier("reply-bar")
            Spacer(minLength: 0)
            if let drop {
                Button("Stop replying", systemImage: "xmark.circle.fill", action: drop)
                    .labelStyle(.iconOnly).foregroundStyle(palette.textDim)
                    .frame(minWidth: 44, minHeight: 44)
                    .accessibilityIdentifier("reply-drop")
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.leading, 4)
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
        case .writingDown, .waiting, .retrying, .unclear, .refused, .setAside: true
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
        case .setAside: "Earlier draft"
        case .sent: "Received by the hub"
        }
    }

    private var recording: Recording? { hub.recording(of: item) }

    /// It does not get its words by itself.
    private var needsWords: Bool {
        guard item.awaitsWords else { return false }
        return recording.map { $0.problem != nil && !$0.goesOn } ?? true
    }

    private var reason: String? {
        if let problem = hub.outbox.problems[item.id] {
            return "This device could not save that you took it back. Tap again, or it may be sent when Buzz starts the next time. \(problem)"
        }
        if item.awaitsWords {
            guard let recording else { return "The recording is no longer on this device." }
            if let problem = recording.problem { return problem }
        }
        return switch item.state {
        case .setAside: hub.obstacle(to: item)
        case .refused(let text), .unclear(let text), .retrying(let text): text
        default: nil
        }
    }

    var body: some View {
        VStack(alignment: .trailing) {
            if !item.attached.isEmpty { WaitingFiles(hub: hub, files: item.attached) }
            Bubble(
                by: "You", date: item.date, text: item.text, mine: true,
                reply: item.quote, status: label, detail: reason, chat: !isComment)
            if item.needsOwner {
                Button("Try again", systemImage: "arrow.clockwise") {
                    hub.outbox.sendAgain(item.id)
                }
                .buttonStyle(.bordered)
            }
            if item.awaitsWords || item.isSetAside {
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
                            item.awaitsWords
                                ? "This deletes your text and the recording. Nothing was sent."
                                : "This removes your queued copy. If delivery is unconfirmed, it may already have arrived."
                        )
                    }
            }
        }
    }
}
