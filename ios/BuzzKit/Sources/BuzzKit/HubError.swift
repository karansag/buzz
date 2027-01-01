import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Why a request did not do what it should.
public enum HubError: Error, Hashable, Sendable {
    /// The phone has no network at all.
    case offline
    /// The hub's name is not known on this network.
    case nameNotFound
    /// The name is known, but nothing answered.
    case noAnswer
    /// The secure connection could not be made.
    case notSecure
    /// Something answered, but not Buzz, or not in full.
    case notBuzz(status: Int)
    /// The hub said no, in these words.
    case refused(status: Int, String)

    /// The hub itself does not know if it happened. Its reason, when it gave one.
    case notConfirmed(String?)

    /// The hub gave no clear answer, so it may have done what was asked.
    public var isUnclear: Bool {
        if case .refused(let status, _) = self { return [408, 425, 429].contains(status) || status >= 500 }
        return true
    }

    init(_ error: any Error) {
        if let known = error as? HubError { self = known; return }
        self = switch (error as? URLError)?.code {
        case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff: .offline
        case .cannotFindHost, .dnsLookupFailed: .nameNotFound
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
             .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .appTransportSecurityRequiresSecureConnection: .notSecure
        default: .noAnswer
        }
    }

    /// What an answer that is not 2xx means.
    init(status: Int, body: Data) {
        guard let words = Self.words(in: body) else { self = .notBuzz(status: status); return }
        self = .refused(status: status, words)
    }

    /// The hub's reason: `detail` is a text, {error, detail}, or a list of
    /// what is wrong with the fields.
    private static func words(in body: Data) -> String? {
        struct Answer: Decodable { var detail: Detail }
        enum Detail: Decodable {
            case words(String)
            init(from decoder: any Decoder) throws {
                struct Pair: Decodable { var error: String?, detail: String? }
                struct Field: Decodable { var msg: String? }
                let c = try decoder.singleValueContainer()
                if let text = try? c.decode(String.self) {
                    self = .words(text)
                } else if let pair = try? c.decode(Pair.self) {
                    self = .words([pair.error, pair.detail].compactMap(\.self).joined(separator: ": "))
                } else {
                    self = .words(try c.decode([Field].self).compactMap(\.msg).joined(separator: "; "))
                }
            }
        }
        guard case .words(let text)? = try? JSONDecoder.buzz.decode(Answer.self, from: body).detail else { return nil }
        return text.isEmpty ? nil : text
    }
}

extension HubError: LocalizedError {
    /// One short sentence, ready to show.
    public var errorDescription: String? {
        switch self {
        case .offline: "This device has no network."
        case .nameNotFound: "The hub's name was not found on this network."
        case .noAnswer: "The hub did not answer."
        case .notSecure: "No secure connection to the hub."
        case .notBuzz(502), .notBuzz(503), .notBuzz(504): "The hub's machine answers, but Buzz does not run there."
        case .notBuzz(let status): "This address answers, but not as Buzz (HTTP \(status))."
        case .refused(_, let words): words
        case .notConfirmed(let words): "Not confirmed." + (words.map { " " + $0 } ?? "")
        }
    }
}
