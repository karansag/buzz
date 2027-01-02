import BuzzKit
import SwiftUI

/// The swarm supervisor above the agent list (the row is in Supervisor.swift,
/// shared with the iPhone app). It stays in view while the list scrolls.
/// Without a supervisor, or when the search does not find it, there is no row.
struct SupervisorBar: View {
    let hub: Hub
    let search: String
    let selected: Bool
    let open: (String) -> Void
    @Environment(\.buzz) private var palette

    var body: some View {
        if let name = hub.snapshot?.supervisor, search.isEmpty || name.localizedCaseInsensitiveContains(search) {
            Button { open(name) } label: { SupervisorRow(hub: hub, name: name) }
                .buttonStyle(.plain)
                .supervisorStyle(selected: selected, base: palette.bg2, palette: palette)
                .accessibilityIdentifier("supervisor")
                .supervisorBackdrop(palette.bg2)
        }
    }
}
