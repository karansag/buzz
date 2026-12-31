import Foundation

/// Where a hub is: the https address that Tailscale gives it.
public struct HubAddress: Hashable, Sendable, Codable {
    public let url: URL

    /// Reads what the owner typed. A missing "https://" is added. Plain http
    /// is only for a hub on this machine, in tests. Throws `Problem`.
    public init(_ typed: String) throws {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw Problem.empty }
        if !text.contains("://") { text = "https://" + text }
        guard let parts = URLComponents(string: text), let host = parts.host?.lowercased(), !host.isEmpty,
              parts.user == nil, parts.password == nil, !host.contains(" ") else { throw Problem.notAnAddress }
        let scheme = parts.scheme?.lowercased()
        guard scheme == "https" || (scheme == "http" && ["127.0.0.1", "localhost"].contains(host)) else { throw Problem.notHTTPS }
        var clean = URLComponents()
        clean.scheme = scheme
        clean.host = host
        clean.port = parts.port == 443 && scheme == "https" ? nil : parts.port
        guard let url = clean.url else { throw Problem.notAnAddress }
        self.url = url
    }

    public enum Problem: Error, Equatable, Sendable { case empty, notAnAddress, notHTTPS }

    public init(from decoder: any Decoder) throws {
        try self.init(decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(url.absoluteString)
    }

    var isTailscale: Bool {
        guard let host = url.host() else { return false }
        return host.hasSuffix(".ts.net") || host.hasPrefix("100.")
    }

    /// A folder name of its own for each hub.
    var folderName: String { (url.host() ?? "hub") + (url.port.map { "_\($0)" } ?? "") }
}
