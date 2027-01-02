import BuzzKit
import SwiftUI

struct DataSettings: View {
    let hub: Hub
    @AppStorage("lowData") private var low = false

    var body: some View {
        VStack(alignment: .leading) {
            Toggle("Low data", isOn: $low).accessibilityIdentifier("low-data")
            Text("Check every 10 seconds. Tap to load pictures and refresh the terminal.")
                .font(.footnote).foregroundStyle(.secondary)
            if let date = hub.snapshot?.needsRestartSince {
                Label("Hub restart needed since \(date.formatted())", systemImage: "arrow.clockwise")
                    .font(.callout)
            }
        }
    }
}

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
