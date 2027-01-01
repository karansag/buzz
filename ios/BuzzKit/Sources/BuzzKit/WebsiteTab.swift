import Foundation

/// The native app knows the dashboard page, never the inner frame's address.
public struct WebsiteTab: Sendable, Equatable {
    public let url: URL
    private let hub: HubAddress

    public init?(hub: HubAddress, name: String, available: [String]) {
        guard hub.url.scheme == "https", available.contains(name),
              name.wholeMatch(of: /[a-z0-9][a-z0-9-]{0,23}/) != nil,
              let url = URL(string: hub.url.absoluteString + "/#/alone/" + name) else { return nil }
        self.hub = hub
        self.url = url
    }

    /// A navigation and every observed change of the main frame must stay here.
    public func permitsMain(_ target: URL) -> Bool {
        target.absoluteString == url.absoluteString
    }

    /// An HTTP response can omit the fragment, which never went over the wire.
    public func permitsResponse(_ target: URL) -> Bool {
        permitsMain(target) || target.absoluteString == hub.url.absoluteString + "/"
    }

    /// The caller also requires a tapped link that requests a new window.
    public func permitsExternal(_ target: URL) -> Bool {
        guard let parts = URLComponents(url: target, resolvingAgainstBaseURL: false),
              let scheme = parts.scheme?.lowercased(), ["https", "http"].contains(scheme),
              parts.user == nil, parts.password == nil,
              let host = parts.host, let own = hub.url.host() else { return false }
        func normalized(_ value: String) -> String {
            value.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
        }
        return !normalized(host).isEmpty && normalized(host) != normalized(own)
    }
}
