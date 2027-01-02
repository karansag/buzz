import BuzzKit
import SwiftUI
import UIKit

// What both apps need to open a hub and to stay connected.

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

/// The address the owner typed, once a hub has answered there.
func checkedAddress(_ text: String) async throws -> HubAddress {
    guard let address = try? HubAddress(text), address.url.scheme == "https" else { throw ConnectionIssue.address }
    do { try await Hub.check(address) } catch { throw ConnectionIssue.check(error) }
    return address
}

extension Hub {
    fileprivate static func withMicrophone(_ address: HubAddress) -> Hub {
        let hub = Hub(address)
        hub.dictation.recorder = Microphone()
        return hub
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
            if sampleName != nil { return }
        #endif
        isActive = phase == .active
        if isActive {
            if hub == nil, let saved = try? HubAddress(address) { hub = Hub.withMicrophone(saved) }
            hub?.start()
        } else if phase == .background, let hub {
            let lease = BackgroundTime()
            Task {
                if !isActive {
                    await hub.pause()
                    // What the owner just said, if its words come in time.
                    await hub.finish()
                }
                lease.finish()
            }
        }
    }

    func connect(_ text: String) async throws {
        let candidate = try await checkedAddress(text)
        guard hub?.address != candidate else { return }
        await hub?.pause()
        address = candidate.url.absoluteString
        UserDefaults.standard.set(address, forKey: "hubAddress")
        let next = Hub.withMicrophone(candidate)
        hub = next
        if isActive { next.start() }
    }
}

/// A page of the hub in use, or the way to one.
struct HubWindow<Page: View>: View {
    let session: Session
    @ViewBuilder let page: (Hub) -> Page
    @AppStorage("buzz-theme") private var theme = BuzzTheme.all[0].id

    var body: some View {
        Group {
            if let hub = session.hub {
                page(hub).id(hub.address)
            } else if (try? HubAddress(session.address)) != nil {
                ProgressView("Opening Buzz…")
            } else {
                ConnectView(connect: session.connect)
            }
        }
        .buzzTheme(.chosen(theme))
    }
}

#if DEBUG
    /// `-buzz-sample NAME`: invented data, and never a real hub.
    let sampleName = CommandLine.arguments.firstIndex(of: "-buzz-sample").map { CommandLine.arguments.dropFirst($0 + 1).first ?? "" }
#endif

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

/// Above every page while the hub does not answer.
struct ConnectionBar: View {
    @Environment(\.buzz) private var palette
    let hub: Hub

    var body: some View {
        switch hub.connection {
        case .live: EmptyView()
        case .connecting: bar("Connecting…")
        case .away(_, let why): bar(why.localizedDescription + (hub.mayNeedTailscale ? " Check that Tailscale is on." : ""))
        }
    }

    private func bar(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(text, systemImage: "wifi.exclamationmark")
            if let date = hub.checked {
                Text("Last updated \(date, style: .relative) ago").foregroundStyle(palette.textDim)
            }
        }
        .font(.footnote)
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.alert.opacity(0.15))
        .background(palette.bg)
    }
}

struct DataSettings: View {
    let hub: Hub
    @AppStorage("lowData") private var low = false

    var body: some View {
        VStack(alignment: .leading) {
            Toggle("Low data", isOn: $low).accessibilityIdentifier("low-data")
            Text("Check every 10 seconds. Tap to load pictures and refresh the terminal. Pull to refresh usage.")
                .font(.footnote).foregroundStyle(.secondary)
            if let date = hub.snapshot?.needsRestartSince {
                Label("Hub restart needed since \(date.formatted())", systemImage: "arrow.clockwise")
                    .font(.callout)
            }
        }
    }
}
