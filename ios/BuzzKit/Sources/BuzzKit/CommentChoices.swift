import Foundation

/// One line of the menu "who gets this comment".
public struct ReaderChoice: Identifiable, Hashable, Sendable {
    public var kind: CommentReaders
    public var label: String
    /// The agents that get it.
    public var names: [String]
    public var id: CommentReaders { kind }
}

extension Hub {
    /// The menu of a comment's field, and the line it shows: where Send posts to.
    /// The field's own readers come first. Then those of words that Send would
    /// take along, which were said before and are not in the field yet. Then
    /// the usual ones.
    public func commentChoices(for task: BuzzTask) -> (all: [ReaderChoice], shown: ReaderChoice) {
        let place = Destination.task(task.id), draft = drafts[place], thread = thread(of: task.id), team = team(task.teamID)?.name
        let late = lateWords(for: place)?.receiver, quote = draft.replyTo ?? late?.quote
        let all = thread.choices(for: task, team: team, replyingTo: quote?.sender)
        guard let readers = draft.readers ?? late?.readers else { return (all, all[0]) }
        if let shown = all.first(where: { $0.kind == readers }) { return (all, shown) }
        // The reply is away, or the author is: then the hub takes the one who has the task.
        let hasAuthor = quote.map { $0.sender != Message.owner && !thread.isLoaded } ?? false
        if late == nil, readers == .author, !hasAuthor { return (all, all[0]) }
        // Not in the menu now: the thread is not loaded, or it adds nobody any
        // more. What was picked still counts, so the field says it.
        let holder = task.assignee ?? "nobody"
        let label = switch readers {
        case .author: hasAuthor ? quote?.sender ?? holder : holder
        case .assignee: holder
        case .queen: "the queen"
        case .assigneeAndQueen: "\(holder) + the queen"
        case .thread: "this thread"
        case .team: team.map { "team " + $0 } ?? "the team"
        case .nobody: "nobody"
        }
        let shown = ReaderChoice(kind: readers, label: label, names: thread.readers[readers] ?? [])
        return (all + [shown], shown)
    }

    /// Said before, and no longer part of what is in the field. Send takes it
    /// along while the field has no readers of its own, and the field shows for whom it is.
    func lateWords(for place: Destination) -> Recording? {
        guard drafts[place].readers == nil, let recording = dictation.underWay(for: place), !dictation.isInField(recording) else { return nil }
        return recording
    }

    /// Send the draft of a task's comment to those the owner saw. Words or a
    /// thread may come between the drawing of the field and the tap: when it
    /// would show somebody else now, nothing goes out.
    @discardableResult
    public func comment(on task: BuzzTask, seen choice: ReaderChoice) throws(SendProblem) -> OutgoingItem {
        guard commentChoices(for: task).shown == choice else { throw .readersChanged }
        return try comment(on: task.id, to: choice)
    }

    /// To these, whatever the draft says. Late words for somebody else stay apart.
    @discardableResult
    func comment(on task: Int, to choice: ReaderChoice) throws(SendProblem) -> OutgoingItem {
        let place = Destination.task(task), draft = drafts[place], late = lateWords(for: place)
        var writes = draft.readers != choice.kind
        if let late, late.receiver.readers == nil || late.receiver.readers == choice.kind {
            if late.receiver.readers == nil { try give(late, choice.kind) }
            writes = draft != Draft() // an empty field takes what the words have
        }
        do throws(SendProblem) {
            if writes {
                drafts[place].readers = choice.kind
                // Never to those who were there before.
                guard drafts[place].readers == choice.kind else { throw .notSaved("This device could not save who gets it.") }
            }
            return try send(place)
        } catch {
            // Nothing went out: the field is as it was.
            if writes, drafts[place].readers == choice.kind { drafts[place].readers = draft.readers }
            if let late, late.receiver.readers == nil { try? give(late, nil) }
            throw error
        }
    }

    private func give(_ recording: Recording, _ readers: CommentReaders?) throws(SendProblem) {
        let old = recording.receiver
        do { try dictation.give(recording, Receiver(old.destination, quote: old.quote, readers: readers)) } catch { throw .notSaved(error.localizedDescription) }
    }

    /// The owner starts to speak, and the field shows these readers. They go
    /// into the field, as if picked, so that the text and the recording have the
    /// same ones. False: this device could not save that.
    func willSpeak(for place: Destination, showing readers: CommentReaders?) -> Bool {
        shown = nil
        guard let readers, drafts[place].readers != readers else { return true }
        let before = drafts[place].readers
        drafts[place].readers = readers
        guard drafts[place].readers == readers else { return false }
        shown = (place, before, readers)
        return true
    }

    /// Nothing was recorded: the readers go out of the field again.
    func saidNothing(for place: Destination) {
        guard let shown, shown.place == place else { return }
        self.shown = nil
        if drafts[place].readers == shown.readers { drafts[place].readers = shown.before }
    }
}

extension TaskThread {
    /// Who a comment can go to, the usual one first (`choices` in
    /// web/src/task-thread.js). That is the assignee, who may be nobody; for a
    /// reply it is the one who wrote `author`'s comment, if that agent is
    /// still here. A choice that adds nobody is left out.
    ///
    /// Send the choice with the comment (`Draft.readers`), also the first one:
    /// then it goes to those the owner saw, and the hub does not choose.
    public func choices(for task: BuzzTask, team: String?, replyingTo author: String? = nil) -> [ReaderChoice] {
        guard isLoaded else {
            let name = task.assignee ?? "the assignee"
            return [ReaderChoice(kind: .assignee, label: name, names: [name])]
        }
        func names(_ kind: CommentReaders) -> [String] { readers[kind] ?? [] }
        let holder = names(.assignee), thread = names(.thread), members = names(.team)
        let writer = author.flatMap { thread.contains($0) ? $0 : nil }
        let queen = names(.queen).first { $0 != holder.first }
        func addsSome(_ names: [String]) -> Bool { names.count > holder.count && !(names.count == 1 && names[0] == writer) }

        var all: [ReaderChoice] = []
        if let writer { all.append(.init(kind: .author, label: writer, names: [writer])) }
        if writer == nil { all.append(.init(kind: .assignee, label: holder.first ?? "nobody", names: holder)) } else if let name = holder.first, name != writer {
            all.append(.init(kind: .assignee, label: "\(name) · has the task", names: holder))
        }
        if let queen, queen != writer { all.append(.init(kind: .queen, label: "\(queen) · queen", names: [queen])) }
        if let queen, let name = holder.first { all.append(.init(kind: .assigneeAndQueen, label: "\(name) + \(queen)", names: names(.assigneeAndQueen))) }
        if addsSome(thread) { all.append(.init(kind: .thread, label: "this thread · \(thread.count)", names: thread)) }
        if addsSome(members) { all.append(.init(kind: .team, label: "team \(team ?? "") · \(members.count)", names: members)) }
        if writer != nil || !holder.isEmpty { all.append(.init(kind: .nobody, label: "nobody", names: [])) }
        return all
    }
}
