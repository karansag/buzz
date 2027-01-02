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
    /// Send the draft of a task's comment to those the owner saw in the field,
    /// whatever the draft says and also before the thread is loaded.
    @discardableResult
    public func comment(on task: Int, to choice: ReaderChoice) throws(SendProblem) -> OutgoingItem {
        let place = Destination.task(task), draft = drafts[place]
        var writes = draft.readers != choice.kind
        // Said before, and no longer part of what is in the field: it keeps
        // the readers that were shown when the owner spoke.
        let late = draft.readers == nil ? dictation.underWay(for: place).flatMap { dictation.isInField($0) ? nil : $0 } : nil
        if let late {
            if late.receiver.readers == nil { try give(late, choice.kind) }
            writes = draft != Draft()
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
