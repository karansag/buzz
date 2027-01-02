import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct HubRequest: Sendable, Hashable {
    public var method = "GET"
    /// From the first "/", with its query.
    public var path: String
    public var headers: [String: String] = [:]
    public var body: Data?
    public var timeout: TimeInterval = 15
}

public struct HubReply: Sendable {
    public var status: Int
    /// Names in lower case.
    public var headers: [String: String]
    public var body: Data

    public init(status: Int, headers: [String: String] = [:], body: Data = Data()) {
        self.status = status
        self.headers = headers
        self.body = body
    }
}

/// Carries requests to a hub. Tests put a fake one here.
public protocol HubTransport: Sendable {
    /// Throws only when no answer came.
    func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply
}

/// The network. It keeps no cache and no cookies.
public struct NetworkTransport: HubTransport {
    private let session: URLSession

    public init() {
        let settings = URLSessionConfiguration.ephemeral
        settings.urlCache = nil
        settings.httpCookieStorage = nil
        settings.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = URLSession(configuration: settings)
    }

    public func send(_ request: HubRequest, to address: HubAddress) async throws -> HubReply {
        guard let url = URL(string: address.url.absoluteString + request.path) else { throw URLError(.badURL) }
        var it = URLRequest(url: url, timeoutInterval: request.timeout)
        it.httpMethod = request.method
        it.httpBody = request.body
        for (name, value) in request.headers { it.setValue(value, forHTTPHeaderField: name) }
        #if canImport(FoundationNetworking)
        let (body, response) = try await data(for: it)
        #else
        let (body, response) = try await session.data(for: it)
        #endif
        guard let answer = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        let headers = answer.allHeaderFields.map { ("\($0.key)".lowercased(), "\($0.value)") }
        return HubReply(status: answer.statusCode, headers: Dictionary(headers, uniquingKeysWith: { a, _ in a }), body: body)
    }

    #if canImport(FoundationNetworking)
    // On Linux data(for:) can deadlock: cancellation holds Swift's task lock
    // waiting for the session queue, which needs that lock to resume the task.
    // Cancel the transfer after the stream wakes us, outside the cancel handler.
    private func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        try Task.checkCancellation()
        let (stream, reply) = AsyncThrowingStream<(Data, URLResponse), Error>.makeStream()
        let transfer = session.dataTask(with: request) { data, response, error in
            if let error { reply.finish(throwing: error) }
            else if let data, let response {
                reply.yield((data, response))
                reply.finish()
            } else { reply.finish(throwing: URLError(.badServerResponse)) }
        }
        transfer.resume()
        for try await result in stream { return result }
        transfer.cancel()
        throw CancellationError()
    }
    #endif
}
