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
    /// The task in the inspector (wide) or in the sheet (narrow).
    var task: Int?
    /// The website tab that covers the window.
    var web: String? {
        didSet { if web != nil { isFinding = false } }
    }
    var showsSettings = false
    /// The search field for agents has the cursor.
    var isFinding = false
    var showsSideList = true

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

    /// Put the cursor in the search field for agents.
    func find() {
        guard web == nil else { return }
        showsSideList = true
        isFinding = true
    }
}
