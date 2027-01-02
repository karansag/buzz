import Foundation
import Observation

// Typing into an agent's terminal, as at its keyboard: a line with Enter
// after it, or one key.
//
// Rules (Full.org, "Typing into a terminal"):
// - The hub lets all of the owner's typing through, whatever the screen
//   shows. A line can answer a menu, or run in a plain shell.
// - The request has no id. After an answer that is not clear the line may
//   have been typed: it is never sent again by itself. The owner checks the
//   screen first.
// - Nothing goes out while the app is in the back or the hub is away.
// - The line is its own. It is kept in memory only, never mixes with the
//   chat's draft, and is gone when the last view of it closes.

/// The terminal's field and keys for one agent. `Hub.terminal(of:)` gives it.
@MainActor @Observable public final class TerminalInput {
    public let agent: String
    /// What the owner types. Cleared when the hub has typed it.
    public var line = ""
    public private(set) var isBusy = false
    /// Why the last line or key did not go, or may not have. Nil after one that went.
    public private(set) var problem: String?
    /// The key that went last, for a short "sent" note.
    public private(set) var lastSent: String?
    /// Ctrl+C is locked for a moment after each press: two quick ones end the harness.
    public private(set) var isCoolingDown = false

    /// One key, as the hub names it.
    public struct Key: Hashable, Sendable, Identifiable {
        public var key: String
        public var label: String
        public var title: String
        /// One of the harness's own keys, such as Ctrl+C: shown in red.
        public var isHarnessKey: Bool
        public var id: String { key }
    }

    /// Keys the hub takes for every agent, for menus that a command opens.
    public static let menuKeys = [Key(key: "Escape", label: "esc", title: "Press Escape", isHarnessKey: false),
                                  Key(key: "Up", label: "↑", title: "Press Up", isHarnessKey: false),
                                  Key(key: "Down", label: "↓", title: "Press Down", isHarnessKey: false),
                                  Key(key: "Enter", label: "⏎", title: "Press Enter", isHarnessKey: false),
                                  Key(key: "Tab", label: "tab", title: "Press Tab", isHarnessKey: false)]
    /// For a question that takes one key, without Enter.
    public static let answerKeys = "1234567890yn".map { Key(key: String($0), label: String($0), title: "Press \($0), without Enter", isHarnessKey: false) }
    public static let lineLimit = 4000
    static let interrupt = "C-c"

    @ObservationIgnored private weak var hub: Hub?
    /// How many views show this input now: two windows can show one agent.
    @ObservationIgnored private var views = 0
    /// In low data the screen is read only on request: this long after typing,
    /// once, so the owner sees what went (as the web page does).
    @ObservationIgnored var screenDelay: Duration = .milliseconds(400)
    @ObservationIgnored var coolDown: Duration = .seconds(2)
    @ObservationIgnored private var coolTask: Task<Void, Never>?

    init(_ agent: String, hub: Hub) {
        self.agent = agent
        self.hub = hub
    }

    /// A view shows the field. Pair each with `close`.
    public func open() { views += 1 }

    /// A view that showed the field is gone. When it was the last one, what
    /// was typed goes too: it can be a password.
    public func close() {
        views = max(0, views - 1)
        guard views == 0 else { return }
        line = ""
        problem = nil
        lastSent = nil
    }

    /// The menu keys, the answer keys, and the keys of the agent's harness.
    public var keys: [Key] {
        let own = (hub?.agent(agent)?.facts.controlKeys ?? []).map { Key(key: $0.key, label: $0.label, title: $0.title ?? $0.label, isHarnessKey: true) }
        let menu = Set(Self.menuKeys.map(\.key))
        return Self.menuKeys + Self.answerKeys + own.filter { !menu.contains($0.key) }
    }

    /// Why nothing can be typed now. Nil: it can.
    public var whyNot: String? {
        guard let hub else { return "The hub is gone." }
        // A preview has no network: it only shows the field as in use.
        guard hub.isRunning || hub.isPreview else { return "Buzz is in the back. Nothing is typed." }
        guard case .live = hub.connection else { return "The hub is not connected. Nothing is typed." }
        guard let agent = hub.agent(agent), agent.isRunning else { return "The agent is not running." }
        return nil
    }

    /// Type `line` and press Enter. Returns whether the hub typed it.
    @discardableResult
    public func sendLine() async -> Bool {
        let text = line
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !isBusy else { return false }
        guard text.count <= Self.lineLimit else {
            problem = "The line is too long: \(text.count) characters, the limit is \(Self.lineLimit)."
            return false
        }
        guard await type(["text": text], what: "The line") else { return false }
        // Only what went: the field stays on, so the owner may have typed on
        // meanwhile. When they changed the front, the line stays as it is.
        if line.hasPrefix(text) { line.removeFirst(text.count) }
        return true
    }

    /// Press one key. Ctrl+C waits two seconds after each press.
    @discardableResult
    public func press(_ key: Key) async -> Bool {
        guard !isBusy, !(key.key == Self.interrupt && isCoolingDown) else { return false }
        if key.key == Self.interrupt { isCoolingDown = true }
        let sent = await type(["key": key.key], what: key.label)
        if key.key == Self.interrupt {
            coolTask?.cancel()
            coolTask = Task { [weak self, coolDown] in
                try? await Task.sleep(for: coolDown)
                if !Task.isCancelled { self?.isCoolingDown = false }
            }
        }
        if sent { lastSent = key.label }
        return sent
    }

    private func type(_ body: [String: String], what: String) async -> Bool {
        if let whyNot { problem = whyNot; return false }
        guard let hub else { return false }
        isBusy = true
        problem = nil
        lastSent = nil
        defer { isBusy = false }
        do {
            try await hub.client.change("POST", "/agents/\(HubClient.escaped(agent))/terminal", body)
            showScreen(hub)
            return true
        } catch {
            let error = HubError(error)
            if error.isUnclear {
                problem = "\(what) may have been typed: not confirmed. Check the screen first."
                showScreen(hub)
            } else {
                problem = "Not typed: \(error.localizedDescription)"
            }
            return false
        }
    }

    /// In low data the screen would stay old after typing, and the owner might
    /// type the line again. One read, a moment later, apart from `isBusy`.
    /// It only reads: nothing is typed by it.
    private func showScreen(_ hub: Hub) {
        guard hub.lowData else { return }
        let screen = hub.screen(of: agent), delay = screenDelay
        Task {
            try? await Task.sleep(for: delay)
            await screen.refresh()
        }
    }
}

extension Hub {
    /// The terminal input of one agent, the same object as long as the hub lives.
    public func terminal(of agent: String) -> TerminalInput { part("terminal \(agent)") { TerminalInput(agent, hub: self) } }
}
