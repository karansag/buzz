import BuzzKit
import SwiftUI

struct UsageSection: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @State private var selected: String?

    var body: some View {
        Section {
            #if DEBUG
            if CommandLine.arguments.contains("-buzz-sample"), CommandLine.arguments.contains("audio") {
                PlaybackSample()
            }
            #endif
            UsagePanel(hub: hub, selected: $selected)
            if hub.snapshot?.tabs.contains("usage") == true {
                Button("Usage details", systemImage: "chart.bar") { navigator.openWebsite("usage") }
            }
        }
    }
}
