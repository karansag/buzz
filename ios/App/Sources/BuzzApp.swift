import BuzzKit
import SwiftUI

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
                        ConnectionBar(hub: hub)
                    }
                    .sheet(isPresented: $changing) {
                        ConnectView(previous: address, settings: { DataSettings(hub: hub) }, connect: connect)
                            .buzzTheme(.chosen(theme))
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
                    hub = Hub.withMicrophone(saved)
                }
                hub?.start()
            } else if next == .background, let hub {
                let lease = BackgroundTime()
                Task {
                    if phase != .active {
                        await hub.pause()
                        // What the owner just said, if its words come in time.
                        await hub.finish()
                    }
                    lease.finish()
                }
            }
        }
    }

    private func connect(_ text: String) async throws {
        let candidate = try await checkedAddress(text)
        guard hub?.address != candidate else { return }
        await hub?.pause()
        address = candidate.url.absoluteString
        let next = Hub.withMicrophone(candidate)
        hub = next
        if phase == .active { next.start() }
    }
}
