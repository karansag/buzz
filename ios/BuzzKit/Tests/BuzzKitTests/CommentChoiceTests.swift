import Testing
@testable import BuzzKit

@MainActor @Suite struct CommentChoices {
    private func kinds(_ readers: [CommentReaders: [String]], author: String? = nil) -> [CommentReaders] {
        let thread = hub(Fake()).thread(of: 1)
        thread.show([], readers: readers)
        return thread.choices(for: BuzzTask(id: 1, title: "", assignee: "stoat"), team: "Meadow", replyingTo: author).map(\.kind)
    }

    @Test func whoCanGetAComment() {
        let all: [CommentReaders: [String]] = [.assignee: ["stoat"], .queen: ["ferret"], .assigneeAndQueen: ["stoat", "ferret"], .thread: ["stoat", "otter"],
                                               .team: ["stoat", "ferret", "otter"]]
        #expect(kinds(all) == [.assignee, .queen, .assigneeAndQueen, .thread, .team, .nobody])
        #expect(kinds(all, author: "otter") == [.author, .assignee, .queen, .assigneeAndQueen, .thread, .team, .nobody])
        #expect(kinds(all, author: "stoat") == [.author, .queen, .assigneeAndQueen, .thread, .team, .nobody])
        // The owner's own comment, or an agent that is gone: as without a reply.
        for author in ["owner", "tapir"] { #expect(kinds(all, author: author).first == .assignee) }
        // The queen has it herself, and nobody else wrote.
        #expect(kinds([.assignee: ["ferret"], .queen: ["ferret"], .thread: ["ferret"], .team: ["ferret"]]) == [.assignee, .nobody])
        #expect(kinds([:]) == [.assignee])
        #expect(kinds([.queen: ["ferret"]]) == [.assignee, .queen])
        #expect(kinds([.thread: ["otter"]], author: "otter") == [.author, .nobody])
    }

    /// Before the thread is loaded the field shows the assignee, so the assignee
    /// gets it: not the whole team of a kept draft, and not whom the hub chooses.
    @Test func aCommentGoesToThoseWhoAreShown() throws {
        let hub = hub(Fake()), task = BuzzTask(id: 1, title: "", assignee: "stoat")
        let shown = try #require(hub.thread(of: 1).choices(for: task, team: "Meadow").first)
        for kept in [CommentReaders.team, nil] {
            hub.drafts[.task(1)] = Draft("Hi", replyTo: .init(id: 9, sender: "otter", text: "x"), readers: kept)
            #expect(try hub.comment(on: 1, to: shown).readers == .assignee)
        }
    }

    @Test func namesAndLabels() {
        let thread = hub(Fake()).thread(of: 1), task = BuzzTask(id: 1, title: "", assignee: "stoat")
        #expect(thread.choices(for: task, team: nil) == [ReaderChoice(kind: .assignee, label: "stoat", names: ["stoat"])]) // not loaded yet
        thread.show([], readers: [.queen: ["ferret"]])
        #expect(thread.choices(for: BuzzTask(id: 1, title: ""), team: nil).map(\.label) == ["nobody", "ferret · queen"])
    }
}
