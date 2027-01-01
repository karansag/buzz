import BuzzKit
import SwiftUI

/// The teams: make one, change its name or queen, put them in order, remove
/// one. Each change waits for the hub; removing asks first.
struct TeamsPage: View {
    let hub: Hub
    @State private var newName = ""
    @State private var removing: TeamRemoval?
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
                        .swipeActions {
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
            if outcome.kind != .done { result = outcome }
        }
    }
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

    var body: some View {
        let members = (hub.snapshot?.agents ?? []).filter { $0.teamID == team.id }.map(\.id)
        Form {
            TextField("Name", text: $edit.name)
            Picker("Queen", selection: $edit.queen) {
                Text("No queen").tag(String?.none)
                ForEach(members, id: \.self) { Text($0).tag(String?.some($0)) }
            }
            if edit.queen != team.queen && edit.queen != nil {
                TextField("What the team is for, for the new queen", text: $edit.objective, axis: .vertical)
                    .lineLimit(2...6)
            }
            Button("Save") {
                saving = true
                Task {
                    result = await hub.save(edit, of: team)
                    saving = false
                }
            }
            .disabled(saving)
            if let result { ResultRow(result: result) }
        }
        .disabled(saving)
        .buzzTitle(team.name)
        .buzzPage(palette)
    }
}
