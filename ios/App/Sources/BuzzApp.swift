import BuzzKit
import SwiftUI
import UIKit

@main
struct BuzzApp: App {
    var body: some Scene {
        WindowGroup {
            #if DEBUG
                if let flag = CommandLine.arguments.firstIndex(of: "-buzz-sample") {
                    Sample(name: CommandLine.arguments.dropFirst(flag + 1).first ?? "")
                } else {
                    Session()
                }
            #else
                Session()
            #endif
        }
    }
}

private struct Session: View {
    @AppStorage("buzz-theme") private var theme = BuzzTheme.all[0].id
    @Environment(\.scenePhase) private var phase
    @AppStorage("hubAddress") private var address = ""
    @State private var hub: Hub?
    @State private var changing = false

    var body: some View {
        Group {
            if let hub {
                Home(hub: hub) { changing = true }
                    .id(hub.address)
                    .safeAreaInset(edge: .top, spacing: 0) {
                        ConnectionBanner(hub: hub)
                    }
                    .sheet(isPresented: $changing) {
                        ConnectView(previous: address, connect: connect).buzzTheme(.chosen(theme))
                    }
            } else if !address.isEmpty, (try? HubAddress(address)) != nil {
                ProgressView("Opening Buzz…")
            } else {
                ConnectView(connect: connect)
            }
        }
        .buzzTheme(.chosen(theme))
        .onChange(of: phase, initial: true) { _, next in
            if next == .active {
                if hub == nil, let saved = try? HubAddress(address) {
                    hub = open(saved)
                }
                hub?.start()
            } else if next == .background, let hub {
                let lease = BackgroundTime()
                Task {
                    if phase != .active {
                        await hub.pause()
                        // The words of a recording, if they come in time.
                        await hub.dictation.finish()
                    }
                    lease.finish()
                }
            }
        }
    }

    private func open(_ address: HubAddress) -> Hub {
        let hub = Hub(address)
        hub.dictation.recorder = Microphone()
        return hub
    }

    private func connect(_ text: String) async throws {
        guard let candidate = try? HubAddress(text), candidate.url.scheme == "https" else {
            throw ConnectionIssue.address
        }
        do {
            try await Hub.check(candidate)
        } catch {
            throw ConnectionIssue.check(error)
        }
        guard hub?.address != candidate else { return }
        await hub?.pause()
        address = candidate.url.absoluteString
        let next = open(candidate)
        hub = next
        if phase == .active { next.start() }
    }
}

private enum ConnectionIssue: LocalizedError {
    case address
    case check(HubError)

    var errorDescription: String? {
        switch self {
        case .address: "Enter the HTTPS address of your Buzz hub."
        case .check(let problem):
            "\(problem.localizedDescription) Check the address and your Tailscale connection."
        }
    }
}

@MainActor
private final class BackgroundTime {
    private var id: UIBackgroundTaskIdentifier = .invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask(withName: "Save Buzz state") { [weak self] in
            self?.finish()
        }
    }

    func finish() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

private struct ConnectionBanner: View {
    @Environment(\.buzz) private var palette
    let hub: Hub

    var body: some View {
        switch hub.connection {
        case .live:
            EmptyView()
        case .connecting:
            banner("Connecting…")
        case .away(_, let error):
            banner(error.localizedDescription + (hub.mayNeedTailscale ? " Check that Tailscale is on." : ""))
        }
    }

    private func banner(_ message: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(message, systemImage: "wifi.exclamationmark")
            if let date = hub.snapshot?.date {
                Text("Last updated \(date, style: .relative) ago").foregroundStyle(palette.textDim)
            }
        }
        .font(.footnote)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.alert.opacity(0.15))
    }
}
