import BuzzKit
import SwiftUI

/// The teams: make one, change its name or queen, put them in order, remove
/// one. Each change waits for the hub; removing asks first.
struct TeamsPage: View {
    let hub: Hub
    @State private var newName = ""
    @State private var removing: TeamRemoval?
    @State private var retiring: [String]?
    @State private var result: ControlResult?
    @State private var busy = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        let teams = hub.snapshot?.teams ?? []
        NavigationStack {
            List {
                Section {
                    ForEach(teams) { team in
                        NavigationLink(value: team.id) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(team.name).font(.teamTitle)
                                Text(team.queen.map { "Queen: \($0)" } ?? "No queen").font(.caption).foregroundStyle(palette.textDim)
                            }
                        }
                        .swipeActions(allowsFullSwipe: false) {
                            Button("Remove", systemImage: "trash", role: .destructive) { removing = hub.askToRemove(team) }
                        }
                        .buzzRow(palette)
                    }
                    .onMove { from, to in
                        var ids = teams.map(\.id)
                        ids.move(fromOffsets: from, toOffset: to)
                        run { await hub.reorderTeams(ids) }
                    }
                    .moveDisabled(busy)
                }
                let stopped = ([Stopped(team: nil, names: hub.offlineAgents(in: nil))]
                    + teams.map { Stopped(team: $0.name, names: hub.offlineAgents(in: $0.id)) }).filter { !$0.names.isEmpty }
                if !stopped.isEmpty {
                    Section("Stopped agents") {
                        ForEach(stopped) { group in
                            Button("Retire \(group.names.count) stopped \(group.team.map { "in \($0)" } ?? "in no team")…", role: .destructive) {
                                retiring = group.names
                            }
                            .accessibilityIdentifier("retire-stopped-\(group.team ?? "none")")
                        }
                    }
                    .buzzRow(palette)
                }
                Section("New team") {
                    TextField("Name", text: $newName)
                        .submitLabel(.done)
                        .onSubmit(create)
                        .accessibilityIdentifier("new-team-name")
                    Button("Make team", action: create)
                        .disabled(hub.isCreatingTeam || newName.trimmingCharacters(in: .whitespaces).isEmpty)
                        .accessibilityIdentifier("make-team")
                }
                .buzzRow(palette)
            }
            .disabled(busy)
            .navigationDestination(for: Int.self) { id in
                if let team = hub.team(id) { TeamForm(hub: hub, team: team) }
            }
            .buzzTitle("Teams")
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { EditButton() }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .confirmationDialog("Remove team?", isPresented: presence(of: $removing), titleVisibility: .visible, presenting: removing) { removal in
                Button("Remove", role: .destructive) { run { await hub.remove(removal) } }
                Button("Cancel", role: .cancel) {}
            } message: { Text($0.question) }
            .confirmationDialog("Retire stopped agents?", isPresented: presence(of: $retiring), titleVisibility: .visible,
                                presenting: retiring) { names in
                Button("Retire \(names.count)", role: .destructive) { run { await hub.retire(names) } }
                Button("Cancel", role: .cancel) {}
            } message: { Text(Hub.retireQuestion($0)) }
            .resultAlert($result)
        }
    }

    private func create() {
        let name = newName
        Task {
            let outcome = await hub.createTeam(name)
            if outcome.kind == .done { newName = "" }
            if outcome.kind != .done { result = outcome }
        }
    }

    /// One change at a time; the words show unless all went well.
    private func run(_ work: @escaping @MainActor () async -> ControlResult) {
        guard !busy else { return }
        busy = true
        Task {
            let outcome = await work()
            busy = false
            // A retire says which tasks were reopened: always shown.
            if outcome.kind != .done || !outcome.reopenedTasks.isEmpty || outcome.text.hasPrefix("Retired") { result = outcome }
        }
    }
}

/// The stopped agents of one team, or of no team.
private struct Stopped: Identifiable {
    let team: String?
    let names: [String]
    var id: String { team ?? "" }
}

/// One team's name and queen. Only what changed is sent.
private struct TeamForm: View {
    let hub: Hub
    let team: Team
    @State private var edit: TeamEdit
    @State private var saving = false
    @State private var result: ControlResult?
    @Environment(\.buzz) private var palette

    init(hub: Hub, team: Team) {
        self.hub = hub
        self.team = team
        _edit = State(initialValue: TeamEdit(team))
    }

    private func kept(_ field: String, saved: String) -> Binding<String> {
        let key = "team \(team.id) \(field)"
        return Binding(get: { hub.keptWords[key, saved: saved] }, set: { hub.keptWords[key, saved: saved] = $0 })
    }

    var body: some View {
        let members = (hub.snapshot?.agents ?? []).filter { $0.teamID == team.id }.map(\.id)
        let name = kept("name", saved: team.name)
        let objective = kept("objective", saved: "")
        Form {
            Group {
                TextField("Name", text: name)
                Picker("Queen", selection: $edit.queen) {
                    Text("No queen").tag(String?.none)
                    ForEach(members, id: \.self) { Text($0).tag(String?.some($0)) }
                }
                if edit.queen != team.queen && edit.queen != nil {
                    TextField("What the team is for, for the new queen", text: objective, axis: .vertical)
                        .lineLimit(2...6)
                }
                Button("Save") {
                    saving = true
                    var next = edit
                    next.name = name.wrappedValue
                    next.objective = objective.wrappedValue
                    let edit = next
                    Task {
                        let outcome = await hub.save(edit, of: team)
                        if outcome.kind == .done {
                            hub.keptWords.forget("team \(team.id) name", sent: edit.name)
                            hub.keptWords.forget("team \(team.id) objective", sent: edit.objective)
                        }
                        result = outcome
                        saving = false
                    }
                }
                .disabled(saving)
                if let result { ResultRow(result: result) }
            }
            .listRowBackground(palette.panel)
        }
        .disabled(saving)
        .buzzTitle(team.name)
        .buzzPage(palette)
    }
}
