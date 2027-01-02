/// The same order in the sidebar, the team menu and the arrow keys.
extension Team {
    public func ordered(_ agents: [Agent]) -> [Agent] {
        let order = Dictionary(members.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        func rank(_ name: String) -> Int { name == queen ? -1 : order[name] ?? .max }
        return agents.filter { $0.teamID == id }.sorted {
            (rank($0.id), $0.id) < (rank($1.id), $1.id)
        }
    }
}

extension Snapshot {
    public func teammates(of name: String) -> [String] {
        guard let id = agents.first(where: { $0.id == name })?.teamID,
              let team = teams.first(where: { $0.id == id }) else { return [] }
        return team.ordered(agents).map(\.id)
    }

    public func neighbor(of name: String, forward: Bool) -> String? {
        let names = teammates(of: name)
        guard names.count > 1, let index = names.firstIndex(of: name) else { return nil }
        return names[(index + (forward ? 1 : names.count - 1)) % names.count]
    }
}
