import Foundation
import Observation

/// Where one window is. The place is kept as the narrow layout sees it: a page
/// and the path on top of it. The wide layout reads the same facts as a row of
/// the side list and its detail. So turning the iPad or making its window
/// narrow keeps the place.
@MainActor @Observable final class Navigator {
    enum Page: String, CaseIterable, Hashable, Sendable {
        case overview, agents, chats, tasks, more
    }

    enum Route: Hashable, Sendable {
        case chat(String)
        /// The chat around one message.
        case passage(String, Int)
        case screen(String)
    }

    /// A row of the side list.
    enum Place: Hashable, Sendable {
        case page(Page)
        case agent(String)
    }

    var page: Page
    private var paths: [Page: [Route]] = [:]
    /// The task in its column (wide) or in the sheet (narrow).
    var task: Int?
    // Keep the website in place until SwiftUI finishes dismissing its cover.
    // A Settings tap during that animation must wait for onDismiss.
    private enum Cover: Equatable {
        case website(String)
        case closingWebsite(String, settingsRequested: Bool)
        case settings
    }
    private var cover: Cover?

    var web: String? {
        switch cover {
        case .website(let name), .closingWebsite(let name, _): name
        default: nil
        }
    }

    func openWebsite(_ name: String) {
        guard cover == nil else { return }
        isFinding = false
        cover = .website(name)
    }

    var showsWebsite: Bool {
        get {
            if case .website = cover { return true }
            return false
        }
        set {
            if !newValue, case .website(let name) = cover {
                cover = .closingWebsite(name, settingsRequested: false)
            }
        }
    }

    // A rebuilt window can lose onDismiss. Only recover once the website
    // has disappeared, and cancel the fallback on a normal dismissal.
    @ObservationIgnored private var recovery: Task<Void, Never>?

    func websiteDisappeared() {
        guard case .closingWebsite = cover, recovery == nil else { return }
        recovery = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
            self?.websiteDismissed()
        }
    }

    func websiteDismissed() {
        recovery?.cancel()
        recovery = nil
        guard case .closingWebsite(_, let requested) = cover else { return }
        cover = requested ? .settings : nil
    }

    var showsSettings: Bool {
        get { cover == .settings }
        set {
            switch (cover, newValue) {
            case (nil, true): cover = .settings
            case (.closingWebsite(let name, _), true):
                cover = .closingWebsite(name, settingsRequested: true)
            case (.settings, false): cover = nil
            default: break
            }
        }
    }

    /// The search field for agents has the cursor.
    var isFinding = false
    /// What the owner wants where the list has room.
    var showsSideList = true
    /// Beside the page and an open task. The window says it (WideShell).
    var listHasRoom = true
    /// Without room the list is away. The owner can open it over the page.
    var listOverPage = false

    init(_ page: Page = .overview, path: [Route] = []) {
        self.page = page
        paths[page] = path
    }

    subscript(page: Page) -> [Route] {
        get { paths[page] ?? [] }
        set { paths[page] = newValue }
    }

    /// In the wide layout the agent's chat is the detail itself, not a step on
    /// top of the list of agents.
    var place: Place? {
        get {
            if page == .agents {
                guard case .chat(let name)? = self[.agents].first else { return nil }
                return .agent(name)
            }
            return .page(page)
        }
        set {
            switch newValue {
            case .page(let next):
                // A second tap on the page leads back to its start.
                if next == page { self[next] = [] }
                page = next
            case .agent(let name):
                if self[.agents].first != .chat(name) { self[.agents] = [.chat(name)] }
                page = .agents
            case nil: break
            }
        }
    }

    /// The path on top of `place`.
    var detail: [Route] {
        get { page == .agents ? Array(self[.agents].dropFirst()) : self[page] }
        set {
            if page == .agents, let first = self[.agents].first { self[.agents] = [first] + newValue } else { self[page] = newValue }
        }
    }

    func open(_ next: Page) {
        guard web == nil else { return }
        place = .page(next)
    }

    func currentChat(narrow: Bool) -> String? {
        guard web == nil, !showsSettings, !narrow || task == nil,
              case .chat(let name)? = self[page].last else { return nil }
        return name
    }

    func switchAgent(from current: String, to next: String, narrow: Bool) {
        guard currentChat(narrow: narrow) == current, current != next else { return }
        isFinding = false
        self[page] = Array(self[page].dropLast()) + [.chat(next)]
    }

    func canFind(narrow: Bool) -> Bool {
        web == nil && !showsSettings && (!narrow || task == nil)
    }

    func find(narrow: Bool) {
        guard canFind(narrow: narrow) else { return }
        if narrow {
            page = .agents
            self[.agents] = []
        }
        showsSideList = true
        listOverPage = !listHasRoom
        isFinding = true
    }
}
