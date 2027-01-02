import Foundation

// What a search finds and in which order: the rules of web/src/task-search.js
// and the grouping of web/src/history.js, without regular expressions.

/// What the owner types into the search field of the tasks. Every term must
/// match:
///
///     word        a whole word or its start. One or two letters must be the
///                 whole word, or its plural ("pr" finds "PRs", not "prompt")
///     "a phrase"  these words in this order; so is open-prs
///     #42         task 42 only
///     42          task 42, or the number 42 in any text
///     a/b         a path or link, as typed, in any text
public struct TaskQuery: Hashable, Sendable {
    enum Term: Hashable, Sendable {
        case word(String), phrase([String]), task(Int), number(String), link(String)
    }

    let terms: [Term]
    public var isEmpty: Bool { terms.isEmpty }

    /// Words and phrases look at descriptions only when asked. Numbers and links always do.
    var hasWords: Bool { terms.contains { if case .word = $0 { true } else if case .phrase = $0 { true } else { false } } }

    public init(_ text: String) {
        var terms: [Term] = [], rest = text[...]
        func add(words text: Substring) {
            let words = Words.split(text).map(\.word)
            if words.count == 1 { terms.append(.word(words[0])) } else if words.count > 1 { terms.append(.phrase(words)) }
        }
        while let first = rest.first {
            if Self.quotes.contains(first) {
                let inside = rest.dropFirst(), end = inside.firstIndex(where: Self.quotes.contains)
                add(words: inside[..<(end ?? inside.endIndex)])
                rest = end.map { inside[inside.index(after: $0)...] } ?? ""
            } else if first.isWhitespace {
                rest = rest.dropFirst()
            } else {
                let end = rest.firstIndex(where: \.isWhitespace) ?? rest.endIndex, word = rest[..<end]
                rest = rest[end...]
                if word.first == "#", let number = Self.digits(word.dropFirst()) {
                    terms.append(.task(Int(number) ?? 0))
                } else if let number = Self.digits(word) {
                    terms.append(.number(number))
                } else if word.contains("/") {
                    terms.append(.link(word.lowercased()))
                } else { add(words: word) }
            }
        }
        self.terms = terms
    }

    /// Also the ones an iPhone's keyboard makes of ".
    private static let quotes: Set<Character> = ["\"", "“", "”", "„"]

    private static func digits(_ text: Substring) -> String? {
        !text.isEmpty && text.utf8.allSatisfy { (48...57).contains($0) } ? String(text) : nil
    }

    /// The task a query names on its own: "42" or "#42", when there is one.
    func picked(in tasks: [BuzzTask]) -> BuzzTask? {
        guard terms.count == 1 else { return nil }
        let id: Int? = switch terms[0] { case .task(let id): id; case .number(let text): Int(text); default: nil }
        return id.flatMap { id in tasks.first { $0.id == id } }
    }

    /// The places in a text that the search found, to mark them.
    public func matches(in text: String) -> [Range<String.Index>] {
        let words = Words.split(text[...])
        var found: [Range<String.Index>] = []
        for term in terms {
            switch term {
            case .task: break
            case .word(let word): found += words.filter { Words.fits($0.word, word) }.map(\.range)
            case .phrase(let phrase):
                let all = words.map(\.word)
                for start in Words.starts(of: phrase, in: all) { found.append(words[start].range.lowerBound..<words[start + phrase.count - 1].range.upperBound) }
            case .number(let number): found += Words.numbers(in: text).filter { text[$0] == number }
            case .link(let link):
                var from = text.startIndex
                while let hit = text.range(of: link, options: [.caseInsensitive, .literal], range: from..<text.endIndex) { found.append(hit); from = hit.upperBound }
            }
        }
        var apart: [Range<String.Index>] = []
        for range in found.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if let last = apart.last, range.lowerBound < last.upperBound {
                apart[apart.count - 1] = last.lowerBound..<max(last.upperBound, range.upperBound)
            } else { apart.append(range) }
        }
        return apart
    }

    /// The part of a long text around the first match.
    public func excerpt(of text: String, length: Int = 220) -> String {
        guard text.count > length else { return text }
        var start = text.startIndex
        if let hit = matches(in: text).first?.lowerBound, text.distance(from: start, to: hit) > length - 60 { start = text.index(hit, offsetBy: -70) }
        let end = text.index(start, offsetBy: length, limitedBy: text.endIndex) ?? text.endIndex
        return (start > text.startIndex ? "…" : "") + text[start..<end].trimmingCharacters(in: .whitespacesAndNewlines) + (end < text.endIndex ? "…" : "")
    }
}

/// A text, ready to be searched.
struct Words: Sendable {
    private var words: [String] = []
    private var numbers: Set<String> = []
    private var lower = ""

    init(_ text: String?) {
        guard let text, !text.isEmpty else { return }
        words = Self.split(text[...]).map(\.word)
        numbers = Set(Self.numbers(in: text).map { String(text[$0]) })
        lower = text.lowercased()
    }

    func has(_ term: TaskQuery.Term) -> Bool {
        switch term {
        case .task: false
        case .word(let word): words.contains { Self.fits($0, word) }
        case .phrase(let phrase): !Self.starts(of: phrase, in: words).isEmpty
        case .number(let number): numbers.contains(number)
        case .link(let link): lower.contains(link)
        }
    }

    static func fits(_ word: String, _ asked: String) -> Bool {
        asked.unicodeScalars.count < 3 ? word == asked || word == asked + "s" : word.hasPrefix(asked)
    }

    static func starts(of phrase: [String], in words: [String]) -> [Int] {
        guard words.count >= phrase.count else { return [] }
        return (0...words.count - phrase.count).filter { start in phrase.indices.allSatisfy { words[start + $0] == phrase[$0] } }
    }

    /// The runs of letters and digits, in lower case.
    static func split(_ text: Substring) -> [(word: String, range: Range<String.Index>)] {
        runs(text) { isLetter($0) || isDigit($0) }.map { (text[$0].lowercased(), $0) }
    }

    /// The runs of digits alone: "v42b" has 42, and "1420" does not.
    static func numbers(in text: String) -> [Range<String.Index>] { runs(text[...], isDigit) }

    private static func runs(_ text: Substring, _ belongs: (Unicode.Scalar) -> Bool) -> [Range<String.Index>] {
        let scalars = text.unicodeScalars
        var all: [Range<String.Index>] = [], start: String.Index?
        for i in scalars.indices {
            if belongs(scalars[i]) { start = start ?? i } else if let from = start { all.append(from..<i); start = nil }
        }
        if let start { all.append(start..<scalars.endIndex) }
        return all
    }

    private static func isLetter(_ c: Unicode.Scalar) -> Bool {
        if c.isASCII { return (65...90).contains(c.value) || (97...122).contains(c.value) }
        return switch c.properties.generalCategory { case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter: true; default: false }
    }

    private static func isDigit(_ c: Unicode.Scalar) -> Bool {
        if c.isASCII { return (48...57).contains(c.value) }
        return switch c.properties.generalCategory { case .decimalNumber, .letterNumber, .otherNumber: true; default: false }
    }
}

/// Which tasks the list shows, and how.
public struct TaskFilter: Hashable, Sendable, Codable {
    public var text = ""
    public var status: BuzzTask.Status?
    public var agent: String?
    public var team: Int?
    public var oldestFirst = false
    /// Words also look at the descriptions.
    public var inDescriptions = false
    public var byTeam = true

    public init() {}

    /// Something is left out. Every group with a match is then open.
    public var isNarrow: Bool { !TaskQuery(text).isEmpty || status != nil || agent != nil }
}

public struct TaskHit: Identifiable, Hashable, Sendable {
    public var task: BuzzTask
    /// The title and the names were not enough: a note or a description had the match.
    public var isDeeper: Bool
    public var id: Int { task.id }

    public init(task: BuzzTask, isDeeper: Bool) {
        self.task = task
        self.isDeeper = isDeeper
    }
}

/// What one filter finds.
public struct TaskResults: Sendable, Equatable {
    /// Title matches first, then by age.
    public var hits: [TaskHit] = []
    /// Of how many.
    public var total = 0
    /// What each choice would show: each count leaves its own filter out.
    public var byStatus: [BuzzTask.Status: Int] = [:]
    public var anyStatus = 0
    /// The busiest first.
    public var byAgent: [AgentCount] = []
    public var anyAgent = 0
    /// How many more there are with the descriptions. Nil when they make no difference.
    public var inDescriptions: Int?
    /// The teams in the owner's order, then the tasks of no team. Empty for
    /// one flat list. With a filter, only those with a match.
    public var groups: [TaskGroup] = []

    public struct AgentCount: Hashable, Sendable, Identifiable {
        public var name: String, count: Int
        public var id: String { name }
    }
}

public struct TaskGroup: Identifiable, Hashable, Sendable {
    public var team: Team?
    /// Of all the team's tasks, whatever the filter.
    public var counts: [BuzzTask.Status: Int] = [:]
    /// The same, for the summary of a closed group: what is in progress.
    public var working: [BuzzTask] = []
    /// What the filter shows: first in progress, then open.
    public var active: [TaskHit] = []
    public var done: [TaskHit] = []

    /// 0: no team.
    public var id: Int { team?.id ?? 0 }
}

/// Searches the tasks. It keeps each task's words, so that typing one more
/// letter does not read all texts again.
struct TaskSearcher {
    private struct Entry { var task: BuzzTask, team: String, names: [Words], note: Words, details: Words, worktree: Words }
    private var entries: [Int: Entry] = [:]
    private var read: [Int: Read] = [:]

    /// The long texts of a task with their words. Many of them take a while, so
    /// they can be made on another thread.
    struct Read: Sendable {
        let note: String?, details: String?, noteWords: Words, detailsWords: Words

        init(note: String?, details: String?) {
            self.note = note
            self.details = details
            noteWords = Words(note)
            detailsWords = Words(details)
        }
    }

    mutating func learn(_ texts: Read, of id: Int) { read[id] = texts }

    mutating func results(_ filter: TaskFilter, _ all: [BuzzTask], teams: [Team], live: Set<String>) -> TaskResults {
        let tasks = filter.team == nil ? all : all.filter { $0.teamID == filter.team }
        let query = TaskQuery(filter.text), picked = query.picked(in: tasks)
        var found: [TaskHit], more: Int?
        if let picked { found = [TaskHit(task: picked, isDeeper: false)] } else if query.isEmpty {
            found = tasks.map { TaskHit(task: $0, isDeeper: false) }
        } else {
            learn(tasks, teams)
            found = []
            var extra = 0
            for task in tasks {
                let entry = entries[task.id]!
                let plain = rank(entry, query, details: false)
                let rank = plain == nil || filter.inDescriptions ? rank(entry, query, details: true) : plain
                if plain == nil, rank != nil { extra += 1 }
                if let rank = filter.inDescriptions ? rank : plain { found.append(TaskHit(task: task, isDeeper: rank == 1)) }
            }
            if query.hasWords { more = extra }
        }

        var results = TaskResults(total: tasks.count, inDescriptions: more)
        let withAgent = found.filter { filter.agent == nil || $0.task.assignee == filter.agent }
        results.anyStatus = withAgent.count
        results.byStatus = Dictionary(grouping: withAgent, by: \.task.status).mapValues(\.count)
        let withStatus = found.filter { filter.status == nil || $0.task.status == filter.status }
        results.anyAgent = withStatus.count
        var byAgent = Dictionary(grouping: withStatus, by: \.task.assignee).reduce(into: [String: Int]()) { if let name = $1.key { $0[name] = $1.value.count } }
            .filter { live.contains($0.key) || $0.key == filter.agent }
        if let agent = filter.agent, byAgent[agent] == nil { byAgent[agent] = 0 }
        results.byAgent = byAgent.map { .init(name: $0.key, count: $0.value) }.sorted { $0.count == $1.count ? $0.name < $1.name : $0.count > $1.count }

        results.hits = withAgent.filter { filter.status == nil || $0.task.status == filter.status }.sorted {
            if $0.isDeeper != $1.isDeeper { return !$0.isDeeper }
            let (a, b) = filter.oldestFirst ? ($0.task, $1.task) : ($1.task, $0.task)
            return a.created == b.created ? a.id < b.id : a.created < b.created
        }
        if filter.byTeam, filter.team == nil { results.groups = groups(tasks, results.hits, teams, onlyMatches: filter.isNarrow) }
        return results
    }

    private func groups(_ tasks: [BuzzTask], _ hits: [TaskHit], _ teams: [Team], onlyMatches: Bool) -> [TaskGroup] {
        var groups = teams.map { TaskGroup(team: $0) } + [TaskGroup()]
        let place = Dictionary(teams.enumerated().map { ($1.id, $0) }, uniquingKeysWith: { a, _ in a })
        func at(_ task: BuzzTask) -> Int { task.teamID.flatMap { place[$0] } ?? teams.count }
        for task in tasks {
            groups[at(task)].counts[task.status, default: 0] += 1
            if task.status == .pickedUp { groups[at(task)].working.append(task) }
        }
        for hit in hits where hit.task.status == .done { groups[at(hit.task)].done.append(hit) }
        for hit in hits where hit.task.status == .pickedUp { groups[at(hit.task)].active.append(hit) }
        for hit in hits where ![.done, .pickedUp].contains(hit.task.status) { groups[at(hit.task)].active.append(hit) }
        return onlyMatches ? groups.filter { !$0.active.isEmpty || !$0.done.isEmpty } : groups
    }

    private mutating func learn(_ tasks: [BuzzTask], _ teams: [Team]) {
        let names = Dictionary(teams.map { ($0.id, $0.name) }, uniquingKeysWith: { a, _ in a })
        for task in tasks {
            let team = task.teamID.flatMap { names[$0] } ?? "", old = entries[task.id]
            if old?.task == task, old?.team == team { continue }
            let ready = read.removeValue(forKey: task.id)
            func words(_ part: KeyPath<BuzzTask, String?>, _ kept: KeyPath<Entry, Words>) -> Words {
                if let old, old.task[keyPath: part] == task[keyPath: part] { return old[keyPath: kept] }
                if let ready, part == \.note, ready.note == task.note { return ready.noteWords }
                if let ready, part == \.details, ready.details == task.details { return ready.detailsWords }
                return Words(task[keyPath: part])
            }
            entries[task.id] = Entry(task: task, team: team, names: [Words(task.title), Words(task.assignee), Words(team)],
                                     note: words(\.note, \.note), details: words(\.details, \.details), worktree: words(\.worktree, \.worktree))
        }
    }

    /// 0: the title and the names have it. 1: it took the note or the description.
    private func rank(_ entry: Entry, _ query: TaskQuery, details: Bool) -> Int? {
        var rank = 0
        for term in query.terms {
            if case .task(let id) = term { if entry.task.id == id { continue } else { return nil } }
            if case .number(let text) = term, entry.task.id == Int(text) { continue }
            if entry.names.contains(where: { $0.has(term) }) { continue }
            let everywhere = switch term { case .number, .link: true; default: false }
            guard entry.note.has(term) || ((details || everywhere) && entry.details.has(term)) || (everywhere && entry.worktree.has(term)) else { return nil }
            rank = 1
        }
        return rank
    }
}
