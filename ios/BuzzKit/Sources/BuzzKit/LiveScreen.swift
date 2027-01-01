import Foundation
import Observation

/// What an agent's terminal shows. `Hub.screen(of:)` gives it. It is read
/// again every two seconds between `open` and `close`, unless low data is on.
@MainActor @Observable public final class LiveScreen: Identifiable {
    public let agent: String
    public private(set) var text: ScreenText?
    /// When `text` was read.
    public private(set) var date: Date?
    /// Why there is no newer text. The last one stays.
    public private(set) var problem: String?

    @ObservationIgnored private weak var hub: Hub?
    @ObservationIgnored private let client: HubClient
    @ObservationIgnored private let pace: Duration
    /// How many views show it. When an iPad turns, or with a second window, a
    /// new view opens it before the old one closes it.
    @ObservationIgnored private var views = 0
    private var isOpen: Bool { views > 0 }
    @ObservationIgnored private var loop: Task<Void, Never>?

    nonisolated public var id: String { agent }

    init(_ agent: String, hub: Hub) {
        self.agent = agent
        self.hub = hub
        client = hub.client
        pace = hub.timing.screen
    }

    public func open() {
        views += 1
        resume()
    }

    public func close() {
        views = max(0, views - 1)
        if !isOpen { suspend() }
    }

    func resume() {
        guard isOpen, loop == nil, hub?.isRunning == true else { return }
        loop = Task {
            while !Task.isCancelled {
                await refresh()
                if hub?.lowData == true { return }
                try? await Task.sleep(for: pace)
            }
        }
    }

    func suspend() {
        request += 1
        loop?.cancel()
        loop = nil
    }

    @ObservationIgnored private var request = 0

    /// A tap can ask for a newer snapshot while an automatic read is in flight.
    public func refresh() async {
        guard isOpen, hub?.isRunning == true else { return }
        request += 1
        let current = request
        do {
            let capture = try await client.screen(of: agent)
            guard current == request, !Task.isCancelled else { return }
            if let text = capture.text { show(ScreenText(text)) }
            problem = capture.text == nil ? capture.error ?? "The hub has no picture of this screen." : nil
        } catch {
            if current == request, !Task.isCancelled { problem = HubError(error).localizedDescription }
        }
    }

    func show(_ text: ScreenText) {
        if text != self.text { self.text = text }
        date = .now
    }
}
