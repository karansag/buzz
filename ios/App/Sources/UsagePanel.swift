import BuzzKit
import SwiftUI

extension Hub {
    var usageSummary: WeeklyUsage? {
        #if DEBUG
        if CommandLine.arguments.contains("-buzz-sample") { return UsagePanel.sample }
        #endif
        return usage.summary
    }

    func refreshUsage(manual: Bool = true) async {
        #if DEBUG
        if CommandLine.arguments.contains("-buzz-sample") { return }
        #endif
        await usage.refresh(from: self, manual: manual)
    }
}

/// Full and Lite share the picker and the limits. On a wide iPad Lite puts
/// the picker in the sidebar and the selected account in the detail pane.
struct UsagePanel: View {
    enum Part { case all, picker, details }
    let hub: Hub
    @Binding var selected: String?
    var part: Part = .all
    @Environment(\.buzz) private var palette
    @Environment(\.scenePhase) private var phase
    @AppStorage("lowData") private var low = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        TimelineView(.periodic(from: .now, by: 15)) { clock in
            VStack(alignment: .leading, spacing: 14) {
                if let summary = hub.usageSummary, let first = summary.providers.first {
                    let current = summary.providers.first { $0.id == selected } ?? first
                    if part != .details {
                        Text("Weekly usage").font(.headline).accessibilityAddTraits(.isHeader)
                        accounts(summary, current: current, now: clock.date)
                    }
                    if summary.stale {
                        Label("Last reading · refresh failed", systemImage: "exclamationmark.triangle")
                            .font(.footnote).foregroundStyle(palette.alert)
                    }
                    if part != .picker { details(current, summary: summary, now: clock.date) }
                } else if hub.usage.loading {
                    ProgressView("Loading usage…")
                } else {
                    Text("Usage unavailable").foregroundStyle(palette.textDim)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 6)
        }
        .task(id: phase == .active && part != .details ? low : nil) {
            guard phase == .active, part != .details else { return }
            while !Task.isCancelled {
                await hub.refreshUsage(manual: false)
                if low { return }
                try? await Task.sleep(for: .seconds(120))
            }
        }
    }

    private func accounts(_ summary: WeeklyUsage, current: WeeklyUsage.Provider, now: Date) -> some View {
        let layout = typeSize.isAccessibilitySize || summary.providers.count > 3
            ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(alignment: .top, spacing: 6))
        return layout {
            ForEach(summary.providers) { account in
                let picked = current.id == account.id
                Button {
                    selected = account.id
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(account.label).font(.subheadline.bold())
                        percent(account.weekly, now: now)
                        bar(account.weekly, now: now)
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .background(picked ? palette.accent.opacity(0.12) : palette.bg2, in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(picked ? palette.accent : palette.line))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(account.label)
                .accessibilityValue(account.weekly.used(at: now).map { "\($0)% used this week" } ?? "Unknown")
                .accessibilityAddTraits(picked ? .isSelected : [])
                .accessibilityIdentifier("usage-\(account.id)")
            }
        }
    }

    @ViewBuilder
    private func details(_ account: WeeklyUsage.Provider, summary: WeeklyUsage, now: Date) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(account.label).font(.title3.bold()).foregroundStyle(palette.text).accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("limits-\(account.id)")
            if let read = account.updated(in: summary) {
                Text("Updated \(read, style: .relative) ago")
            } else {
                Text("Update time unknown")
            }
            if let error = account.error { Text(error).foregroundStyle(palette.alert) }
        }
        .font(.footnote).foregroundStyle(palette.textDim)
        let limits = account.limits.isEmpty ? [account.weekly] : account.limits
        ForEach(Array(limits.enumerated()), id: \.offset) { _, limit in
            let title = account.limits.isEmpty ? "Weekly" : limit.label
            VStack(alignment: .leading, spacing: 6) {
                ViewThatFits(in: .horizontal) {
                    HStack {
                        Text(title).fixedSize()
                        Spacer()
                        percent(limit, now: now).fixedSize()
                    }
                    VStack(alignment: .leading) {
                        Text(title)
                        percent(limit, now: now)
                    }
                }
                bar(limit, now: now)
                Group {
                    if let reset = limit.reset {
                        if reset <= now {
                            Text("Reset since last update")
                        } else {
                            Text("Resets \(reset.formatted(.dateTime.weekday().month().day().hour().minute()))")
                        }
                    } else {
                        Text("Reset time unknown")
                    }
                }
                .font(.footnote).foregroundStyle(palette.textDim)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func tone(_ limit: WeeklyUsage.Limit) -> Color {
        switch limit.severity {
        case "critical": palette.alert
        case "warning": palette.stateAttention
        default: palette.ok
        }
    }

    private func percent(_ limit: WeeklyUsage.Limit, now: Date) -> some View {
        Text(limit.used(at: now).map { "\($0)%" } ?? "Unknown")
            .font(.subheadline.bold()).monospacedDigit()
            .foregroundStyle(limit.used(at: now) == nil ? palette.textDim : tone(limit))
    }

    private func bar(_ limit: WeeklyUsage.Limit, now: Date) -> some View {
        Capsule().fill(palette.line)
            .overlay(alignment: .leading) {
                if let used = limit.used(at: now) {
                    GeometryReader { space in
                        Capsule().fill(tone(limit)).frame(width: space.size.width * CGFloat(used) / 100)
                    }
                }
            }
            .frame(height: 6)
            .accessibilityHidden(true)
    }

    #if DEBUG
    static let sample: WeeklyUsage = {
        let now = Date.now
        func date(_ minutes: Double) -> String { now.addingTimeInterval(minutes * 60).ISO8601Format() }
        return try! JSONDecoder().decode(WeeklyUsage.self, from: Data("""
        {"fetched_at":"\(date(-3))","providers":[
          {"id":"anthropic","label":"Anthropic","percent":38,"limits":[
            {"label":"5-hour session","percent":18,"resets_at":"\(date(87))"},
            {"label":"Weekly, all models","percent":38,"resets_at":"\(date(6300))"},
            {"label":"Weekly, model A","percent":72,"severity":"warning","resets_at":"\(date(6300))"}]},
          {"id":"openai","label":"OpenAI","percent":81,"severity":"warning","limits":[
            {"label":"5-hour","percent":94,"severity":"critical","resets_at":"\(date(42))"},
            {"label":"Weekly","percent":81,"severity":"warning","resets_at":"\(date(2800))"}]},
          {"id":"google","label":"Google","percent":93,"severity":"critical","fetched_at":"\(date(-22))","limits":[
            {"label":"Weekly, Gemini Models","percent":93,"severity":"critical","resets_at":"\(date(2080))"},
            {"label":"5-hour, Gemini Models","percent":null,"resets_at":"\(date(-7))"}]}
        ]}
        """.utf8))
    }()
    #endif
}
