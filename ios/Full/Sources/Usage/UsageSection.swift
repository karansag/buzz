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
        .padding()
        .background(.regularMaterial)
    }
}

struct UsageSection: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette
    @Environment(\.weeklyUsage) private var summary

    var body: some View {
        Section {
            #if DEBUG
            if CommandLine.arguments.contains("-buzz-sample"), CommandLine.arguments.contains("audio") {
                PlaybackSample()
            }
            #endif
            if let summary, !summary.providers.isEmpty {
                TimelineView(.periodic(from: .now, by: 15)) { clock in
                    VStack(alignment: .leading, spacing: 12) {
                        Text(summary.stale ? "Weekly usage · stale" : "Weekly usage")
                            .font(.headline).accessibilityAddTraits(.isHeader)
                        ForEach(summary.providers) { provider in
                            reading(provider, summary: summary, now: clock.date)
                        }
                    }
                    .padding(.vertical, 6)
                }
                if hub.snapshot?.tabs.contains("usage") == true {
                    Button("Usage details", systemImage: "chart.bar") { navigator.openWebsite("usage") }
                }
            }
        }
    }

    private func reading(_ row: WeeklyUsage.Provider, summary: WeeklyUsage, now: Date) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            if let used = row.used(at: now) {
                Gauge(value: Double(used), in: 0...100) {
                    Text(row.label)
                } currentValueLabel: {
                    Text("\(used)%").monospacedDigit()
                }
                .tint(row.severity == "critical" ? palette.danger : row.severity == "warning" ? palette.alert : palette.accent)
                if let reset = row.reset {
                    Text("Resets \(reset.formatted(.dateTime.weekday().hour().minute()))")
                }
            } else {
                Text(row.label).bold()
                Text((row.reset ?? .distantFuture) <= now ? "Reset since last update" : row.error ?? "Unavailable")
            }
            if let date = row.updated(in: summary), now.timeIntervalSince(date) >= 900 {
                Text("Updated \(date, style: .relative) ago").foregroundStyle(.secondary)
            }
        }
        .font(.caption)
        .accessibilityElement(children: .combine)
    }
}
