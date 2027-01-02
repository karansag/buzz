import BuzzKit
import SwiftUI

/// The swarm supervisor above the list (Supervisor.swift). It stays in view
/// while the list scrolls. Without a supervisor there is no row.
struct SupervisorPin: View {
    let hub: Hub
    let search: String
    @Environment(\.buzz) private var palette
    @Environment(\.sidebarSelection) private var selection

    var body: some View {
        if let name = hub.snapshot?.supervisor, search.isEmpty || name.localizedCaseInsensitiveContains(search) {
            let selected = selection?.wrappedValue == .chat(name)
            SidebarLink(value: .chat(name)) { SupervisorRow(hub: hub, name: name, chevron: true) }
                .buttonStyle(.plain)
                .supervisorStyle(selected: selected, base: palette.bg, palette: palette)
                .accessibilityIdentifier("supervisor-pin")
                .supervisorBackdrop(palette.bg)
        }
    }
}
