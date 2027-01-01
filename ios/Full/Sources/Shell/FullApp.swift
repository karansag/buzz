import BuzzKit
import SwiftUI
import UIKit

@main
struct FullApp: App {
    @State private var session = Session()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            #if DEBUG
                if let flag = CommandLine.arguments.firstIndex(of: "-buzz-sample") {
                    Sample(name: CommandLine.arguments.dropFirst(flag + 1).first ?? "")
                } else {
                    HubWindow(session: session)
                }
            #else
                HubWindow(session: session)
            #endif
        }
        // Here the phase is that of all windows together.
        .onChange(of: phase, initial: true) { _, next in session.follow(next) }
        .commands { PageCommands() }
    }
}

/// The hub in use. All windows share it: a second one would be a second outbox
/// over the same files.
@MainActor @Observable final class Session {
    private(set) var hub: Hub?
    private(set) var address = UserDefaults.standard.string(forKey: "hubAddress") ?? ""
    @ObservationIgnored private var isActive = false

    func follow(_ phase: ScenePhase) {
        #if DEBUG
            if CommandLine.arguments.contains("-buzz-sample") { return }
        #endif
        isActive = phase == .active
        if isActive {
            if hub == nil, let saved = try? HubAddress(address) { hub = open(saved) }
            hub?.start()
        } else if phase == .background, let hub {
            let lease = BackgroundTime()
            Task {
                if !isActive {
                    await hub.pause()
                    // The words of a recording, if they come in time.
                    await hub.dictation.finish()
                }
                lease.finish()
            }
        }
    }

    private func open(_ address: HubAddress) -> Hub {
        let hub = Hub(address)
        hub.dictation.recorder = Microphone()
        return hub
    }

    func connect(_ text: String) async throws {
        guard let candidate = try? HubAddress(text), candidate.url.scheme == "https" else { throw ConnectionIssue.address }
        do { try await Hub.check(candidate) } catch { throw ConnectionIssue.check(error) }
        guard hub?.address != candidate else { return }
        await hub?.pause()
        address = candidate.url.absoluteString
        UserDefaults.standard.set(address, forKey: "hubAddress")
        let next = open(candidate)
        hub = next
        if isActive { next.start() }
    }
}

private enum ConnectionIssue: LocalizedError {
    case address
    case check(HubError)

    var errorDescription: String? {
        switch self {
        case .address: "Enter the HTTPS address of your Buzz hub."
        case .check(let problem): "\(problem.localizedDescription) Check the address and your Tailscale connection."
        }
    }
}

/// Time from iOS to finish a request and save when the app leaves the front.
@MainActor private final class BackgroundTime {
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

private struct HubWindow: View {
    let session: Session
    @AppStorage("buzz-theme") private var theme = BuzzTheme.all[0].id

    var body: some View {
        Group {
            if let hub = session.hub {
                Shell(hub: hub, address: session.address, connect: session.connect).id(hub.address)
            } else if (try? HubAddress(session.address)) != nil {
                ProgressView("Opening Buzz…")
            } else {
                ConnectView(connect: session.connect)
            }
        }
        .buzzTheme(.chosen(theme))
    }
}
