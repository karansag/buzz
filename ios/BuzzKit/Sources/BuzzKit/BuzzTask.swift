import Foundation

/// A task. (Swift has a `Task` of its own.)
public struct BuzzTask: Identifiable, Hashable, Sendable, Codable {
    public var id: Int
    public var title: String
    /// Markdown. Nil in the list of all tasks when the task is done:
    /// `needsText` is then true and `Hub.task(_:)` has it.
    public var details: String?
    /// How to check the finished work. Markdown.
    public var note: String?
    public var needsText: Bool
    public var assignee: String?
    public var teamID: Int?
    public var status: Status
    public var created: Date
    public var updated: Date
    public var dependsOn: [Int]
    public var commentCount: Int
    public var lastComment: Date?
    public var attachments: [String]
    /// The folder the work happens in.
    public var worktree: String?
    /// When the owner last asked for an update, and when the agent last wrote.
    public var lastPing: Date?
    public var lastReply: Date?

    public enum Status: String, Sendable, Codable, CaseIterable {
        case open, pickedUp = "picked_up", done
        /// A word this version does not know.
        case other
    }

    public init(id: Int, title: String, details: String? = nil, note: String? = nil, needsText: Bool = false, assignee: String? = nil,
                teamID: Int? = nil, status: Status = .open, created: Date = .now, updated: Date = .now, dependsOn: [Int] = [],
                commentCount: Int = 0, lastComment: Date? = nil, attachments: [String] = [], worktree: String? = nil,
                lastPing: Date? = nil, lastReply: Date? = nil) {
        self.id = id
        self.title = title
        self.details = details
        self.note = note
        self.needsText = needsText
        self.assignee = assignee
        self.teamID = teamID
        self.status = status
        self.created = created
        self.updated = updated
        self.dependsOn = dependsOn
        self.commentCount = commentCount
        self.lastComment = lastComment
        self.attachments = attachments
        self.worktree = worktree
        self.lastPing = lastPing
        self.lastReply = lastReply
    }

    enum CodingKeys: String, CodingKey {
        case id, title, details = "description", note, needsText = "needs_text", assignee, teamID = "team_id", status
        case created = "created_at", updated = "updated_at", dependsOn = "depends_on", commentCount = "comment_count"
        case lastComment = "last_comment_at", attachments, worktree, lastPing = "last_ping_at", lastReply = "last_reply_at"
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let created: Date = c.maybe(.created) ?? .distantPast
        self.init(id: try c.decode(Int.self, forKey: .id), title: c.maybe(.title) ?? "", details: c.maybe(.details), note: c.maybe(.note),
                  needsText: c.flag(.needsText), assignee: c.maybe(.assignee), teamID: c.maybe(.teamID), status: c.maybe(.status) ?? .other,
                  created: created, updated: c.maybe(.updated) ?? created, dependsOn: c.list(.dependsOn),
                  commentCount: c.maybe(.commentCount) ?? 0, lastComment: c.maybe(.lastComment), attachments: c.list(.attachments),
                  worktree: c.maybe(.worktree), lastPing: c.maybe(.lastPing), lastReply: c.maybe(.lastReply))
    }
}

/// One comment on a task's thread.
public struct Comment: Identifiable, Hashable, Sendable, Codable {
    public var id: Int
    public var author: String
    /// Markdown.
    public var text: String
    public var date: Date
    public var attachments: [String]
    /// The owner's request for an update, not a written comment.
    public var isPing: Bool
    /// The agents an owner's comment was sent to.
    public var readers: [String]
    /// The comment it answers. `TaskThread.comment(_:)` finds its text.
    public var replyTo: Int?

    public var isFromOwner: Bool { author == Message.owner }

    public init(id: Int, author: String, _ text: String, date: Date = .now, attachments: [String] = [], isPing: Bool = false,
                readers: [String] = [], replyTo: Int? = nil) {
        self.id = id
        self.author = author
        self.text = text
        self.date = date
        self.attachments = attachments
        self.isPing = isPing
        self.readers = readers
        self.replyTo = replyTo
    }

    enum CodingKeys: String, CodingKey {
        case id, author, text = "body", date = "created_at", attachments, kind, readers, replyTo = "reply_to"
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(id: try c.decode(Int.self, forKey: .id), author: c.maybe(.author) ?? "", c.maybe(.text) ?? "",
                  date: c.maybe(.date) ?? .distantPast, attachments: c.list(.attachments), isPing: c.maybe(.kind) == "ping",
                  readers: c.list(.readers), replyTo: c.maybe(.replyTo))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(author, forKey: .author)
        try c.encode(text, forKey: .text)
        try c.encode(date, forKey: .date)
        try c.encode(attachments, forKey: .attachments)
        try c.encode(isPing ? "ping" : "comment", forKey: .kind)
        try c.encode(readers, forKey: .readers)
        try c.encodeIfPresent(replyTo, forKey: .replyTo)
    }
}

/// Which agents get an owner's comment. The hub works out who they are;
/// `TaskThread.readers` has their names.
public enum CommentReaders: String, Sendable, Codable, CaseIterable {
    case assignee, queen, assigneeAndQueen = "assignee_queen", thread, team, nobody
    /// Who wrote the comment that is answered. Only with a reply.
    case author
}
