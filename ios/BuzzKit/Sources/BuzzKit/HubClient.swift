import Foundation

/// The requests the app makes, each as one function. `Hub` uses them; views do not.
actor HubClient {
    let address: HubAddress
    private let transport: any HubTransport
    private var memory = StateMemory()
    private let files: FileStore?
    /// The hub's names of the files that it took from this start of the app.
    private var uploaded: [String: String] = [:]

    /// Typing into a busy agent's terminal can take the hub half a minute.
    static let sendTimeout: TimeInterval = 40

    init(_ address: HubAddress, transport: any HubTransport, files: FileStore? = nil) {
        self.files = files
        self.address = address
        self.transport = transport
    }

    // MARK: Reading

    /// A small answer that only the owner gets.
    func check() async throws {
        struct Answer: Decodable { var items: [Lossy<Int>] }
        _ = try await get("/waiting?limit=1", as: Answer.self)
    }

    func state() async throws -> Snapshot {
        for _ in 0..<2 {
            let reply = try await raw(HubRequest(path: "/api/state", headers: memory.headers))
            if reply.status == 304, memory.snapshot != nil {
                memory.confirm(at: .now)
                return memory.snapshot!
            }
            guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
            if try memory.apply(reply, at: .now), let snapshot = memory.snapshot { return snapshot }
            memory = StateMemory()
        }
        throw HubError.notBuzz(status: 200)
    }

    struct ChatRow: Decodable, Sendable {
        var agent: String, last: Message
        var count: Int, matches: Int
        var match: Message?

        enum CodingKeys: CodingKey { case agent, last, count, matches, match }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            agent = try c.decode(String.self, forKey: .agent)
            last = try c.decode(Message.self, forKey: .last)
            count = c.maybe(.count) ?? 0
            matches = c.maybe(.matches) ?? 0
            match = c.maybe(.match)
        }
    }

    /// The owner's chats, newest first. With a text only those that mention it.
    func chats(_ text: String = "", queensOnly: Bool = false) async throws -> [ChatRow] {
        struct Answer: Decodable { var chats: [Lossy<ChatRow>] }
        let options = (text.isEmpty ? [] : ["q=" + Self.value(text)]) + (queensOnly ? ["queens=true"] : [])
        return try await get("/api/chats" + (options.isEmpty ? "" : "?") + options.joined(separator: "&"), as: Answer.self).chats.compactMap(\.value)
    }

    struct History: Sendable { var messages: [Message], hasMore: Bool }
    enum Place: Sendable { case newest, before(Int), after(Int), around(Int) }

    enum Scope: String { case owner, peers }

    /// One conversation scope, oldest first.
    func history(with agent: String, _ place: Place, limit: Int, scope: Scope = .owner) async throws -> History {
        struct Answer: Decodable { var messages: [Lossy<Message>], has_more: Bool }
        let at = switch place { case .newest: ""; case .before(let id): "&before=\(id)"; case .after(let id): "&after=\(id)"; case .around(let id): "&around=\(id)" }
        let answer = try await get("/api/agents/\(Self.escaped(agent))/messages?scope=\(scope.rawValue)&limit=\(limit)\(at)", as: Answer.self)
        return History(messages: answer.messages.compactMap(\.value).sorted { $0.id < $1.id }, hasMore: answer.has_more)
    }

    struct Found: Decodable, Sendable {
        struct Match: Decodable, Sendable { var id: Int, ts: Double, sender: String, snippet: String }
        var matches: [Match], total: Int, terms: [String]
    }
    func find(_ text: String, with agent: String, limit: Int, offset: Int) async throws -> Found {
        try await get("/api/agents/\(Self.escaped(agent))/messages/search?q=\(Self.value(text))&limit=\(limit)&offset=\(offset)", as: Found.self)
    }

    func allTasks() async throws -> [BuzzTask] {
        struct Answer: Decodable { var tasks: [Lossy<BuzzTask>] }
        return try await get("/tasks?compact=true", as: Answer.self).tasks.compactMap(\.value)
    }

    func task(_ id: Int) async throws -> BuzzTask {
        struct Answer: Decodable { var task: BuzzTask }
        return try await get("/tasks/\(id)", as: Answer.self).task
    }

    struct ThreadPart: Decodable, Sendable {
        var comments: [Comment], quoted: [Comment]
        /// How many comments there are on each side of these.
        var before: Int, after: Int
        var readers: [String: [String]]

        enum CodingKeys: CodingKey { case comments, quoted, before, after, readers }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard c.contains(.comments) else { throw HubError.notBuzz(status: 200) }
            comments = c.list(.comments)
            quoted = c.list(.quoted)
            before = c.maybe(.before) ?? 0
            after = c.maybe(.after) ?? 0
            readers = c.dictionary(.readers)
        }
    }

    func thread(_ task: Int, _ place: Place, limit: Int) async throws -> ThreadPart {
        let at = switch place { case .newest: ""; case .before(let id): "&before=\(id)"; case .after(let id): "&after=\(id)"; case .around(let id): "&around=\(id)" }
        return try await get("/tasks/\(task)/comments?limit=\(limit)\(at)", as: ThreadPart.self)
    }

    struct Capture: Decodable, Sendable { var text: String?, error: String? }
    func screen(of agent: String) async throws -> Capture {
        try await get("/api/peek/\(Self.escaped(agent))", as: Capture.self)
    }

    // MARK: Writing

    /// Send, and say what the hub's answer proves (see `Outcome`).
    /// `progress`: how many of its files the hub has.
    func deliver(_ item: OutgoingItem, progress: @Sendable (Int) async -> Void = { _ in }) async -> Outcome {
        for again in [false, true] {
            let names: [String]?
            switch await upload(item.attached, progress) {
            case .success(let all): names = all.isEmpty ? nil : all
            case .failure(let stop): return stop.outcome
            }
            let (outcome, lost) = await deliver(item, names)
            // An upload that waited too long is gone there. Nothing was sent.
            guard lost, names != nil, !again else { return outcome }
            for file in item.attached { uploaded[file.id] = nil }
        }
        return .unclear("The hub did not keep the files.")
    }

    private struct Stop: Error { var outcome: Outcome }

    struct NotUploaded: Error { var words: String }

    /// The hub's names for these files. Each goes out once in this start of the app.
    func upload(_ files: [AttachedFile]) async throws(NotUploaded) -> [String] {
        switch await upload(files, { _ in }) {
        case .success(let names): return names
        case .failure(let stop):
            switch stop.outcome {
            case .refused(let words), .unclear(let words): throw NotUploaded(words: words)
            case .sent: return []
            }
        }
    }

    /// The hub dropped them: the next time they go out again.
    func forgetUploads(_ files: [AttachedFile]) { for file in files { uploaded[file.id] = nil } }

    private func upload(_ all: [AttachedFile], _ progress: @Sendable (Int) async -> Void) async -> Result<[String], Stop> {
        var names: [String] = []
        for (i, file) in all.enumerated() {
            await progress(i)
            if uploaded[file.id] == nil {
                guard let data = files?.read(file.id) else { return .failure(Stop(outcome: .refused("This device does not have \(file.name) any more."))) }
                do { uploaded[file.id] = try await upload(file, data) } catch {
                    let error = HubError(error), words = "\(file.name): \(error.localizedDescription)"
                    return .failure(Stop(outcome: error.isUnclear ? .unclear(words) : .refused(words)))
                }
            }
            // The same file twice counts once.
            if let name = uploaded[file.id], !names.contains(name) { names.append(name) }
        }
        if !all.isEmpty { await progress(all.count) }
        return .success(names)
    }

    /// `lost`: the hub does not have one of the files.
    private func deliver(_ item: OutgoingItem, _ files: [String]?) async -> (Outcome, lost: Bool) {
        func isLost(_ reply: HubReply) -> Bool {
            struct Answer: Decodable { struct Detail: Decodable { var error: String }; var detail: Detail }
            return reply.status == 400 && (try? JSONDecoder.buzz.decode(Answer.self, from: reply.body))?.detail.error == "unknown attachment"
        }
        do {
            switch item.destination {
            case .agent(let agent), .answer(let agent, _):
                struct Body: Encodable { var recipient: String, content: String, client_id: String, reply_to: Int?, seen_message_id: Int?, attachments: [String]? }
                let reply = try await post("/owner/send", Body(recipient: agent, content: item.text, client_id: item.id,
                                                               reply_to: item.replyTo, seen_message_id: item.seenMessage, attachments: files))
                return (Outcome(message: reply), isLost(reply))
            case .newTask: return (.refused("A new task is not a message."), false)
            case .task(let task):
                struct Body: Encodable { var body: String, client_id: String, to: CommentReaders?, reply_to: Int?, attachments: [String]? }
                let reply = try await post("/tasks/\(task)/comments", Body(body: item.text, client_id: item.id, to: item.readers, reply_to: item.replyTo, attachments: files))
                return (Outcome(comment: reply), isLost(reply))
            }
        } catch {
            return (.unclear(HubError(error).localizedDescription), false)
        }
    }

    enum Withdrawal: Sendable { case cancelled, tooLate, notKnown }

    /// Take a message back by its client id, whether or not the hub has it yet.
    func withdraw(_ clientID: String) async -> Withdrawal {
        struct Body: Encodable { var client_id: String }
        struct Answer: Decodable { var status: String }
        guard let reply = try? await post("/owner/cancel", Body(client_id: clientID)), (200..<300).contains(reply.status),
              let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) else { return .notKnown }
        return switch answer.status {
        case "cancelled": .cancelled
        case "delivered", "unknown", "pending": .tooLate
        default: .notKnown
        }
    }

    func cancel(_ message: Int) async throws {
        let reply = try await raw(HubRequest(method: "POST", path: "/api/messages/\(message)/cancel", timeout: Self.sendTimeout))
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
    }

    func closeQuestion(_ entry: Int, version: Int) async throws {
        struct Body: Encodable { var version: Int }
        let reply = try await post("/waiting/\(entry)/close", Body(version: version))
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
    }

    // MARK: -

    /// Any other request. It gives the hub's answer, whatever its status;
    /// it throws when no answer came. `change` also reads the usual ones.
    func ask(_ method: String, _ path: String, _ body: (any Encodable & Sendable)? = nil, timeout: TimeInterval? = nil) async throws -> HubReply {
        var request = HubRequest(method: method, path: path, timeout: timeout ?? (method == "GET" ? 15 : Self.sendTimeout))
        if let body {
            request.headers["Content-Type"] = "application/json"
            request.body = try JSONEncoder.buzz.encode(body)
        }
        return try await raw(request)
    }

    /// Change something, once. It returns only when Buzz said that it is done.
    /// Otherwise it throws the hub's reason, also when that came with a status
    /// of 200. After an error with `isUnclear` it may have happened: look, and
    /// do not ask again by yourself.
    @discardableResult
    func change(_ method: String, _ path: String, _ body: (any Encodable & Sendable)? = nil, timeout: TimeInterval? = nil) async throws -> HubReply {
        try Self.judge(await ask(method, path, body, timeout: timeout))
    }

    /// What `change` makes of an answer. For a request whose refusal has more
    /// to tell than words: `ask`, look at the answer, then `judge` it.
    @discardableResult
    static func judge(_ reply: HubReply) throws -> HubReply {
        let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body)
        if let answer, answer.isUnclear { throw HubError.notConfirmed(answer.words) }
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
        guard let answer else { throw HubError.notBuzz(status: reply.status) }
        if answer.ok == false { throw HubError.refused(status: reply.status, answer.words ?? "The hub did not do it.") }
        return reply
    }

    /// The parts of an answer that say if it is done. A failure has them at
    /// the top with a status of 200, else in `detail`.
    private struct Answer: Decodable {
        var ok: Bool?
        var isUnclear: Bool
        var words: String?

        enum CodingKeys: CodingKey { case ok, status, error, detail, reason }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let inner = try? c.nestedContainer(keyedBy: CodingKeys.self, forKey: .detail)
            ok = c.maybe(.ok)
            // "superseded": another start of the same agent came in between.
            let isOdd = ["unknown", "superseded"].contains(c.maybe(.status) ?? inner?.maybe(.status) ?? "")
            isUnclear = isOdd && ok != true
            let inError = try? c.nestedContainer(keyedBy: CodingKeys.self, forKey: .error)
            var found: [String] = []
            for (part, keys) in [(c, [.error, .reason, .detail]), (inner, [.error, .reason, .detail]), (inError, [.error, .detail])]
                as [(KeyedDecodingContainer<CodingKeys>?, [CodingKeys])] {
                for key in keys { if let text: String = part?.maybe(key), !text.isEmpty { found.append(text) } }
            }
            words = found.isEmpty ? nil : found.joined(separator: ": ")
        }
    }

    func raw(_ request: HubRequest) async throws -> HubReply {
        try Task.checkCancellation()
        do { return try await transport.send(request, to: address) } catch {
            try Task.checkCancellation()
            throw HubError(error)
        }
    }

    func get<T: Decodable>(_ path: String, as type: T.Type) async throws -> T {
        let reply = try await raw(HubRequest(path: path))
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
        guard let value = try? JSONDecoder.buzz.decode(type, from: reply.body) else { throw HubError.notBuzz(status: reply.status) }
        return value
    }

    private func post(_ path: String, _ body: some Encodable) async throws -> HubReply {
        try await raw(HubRequest(method: "POST", path: path, headers: ["Content-Type": "application/json"],
                                 body: JSONEncoder.buzz.encode(body), timeout: Self.sendTimeout))
    }

    /// `.alphanumerics` has the letters of all languages; these are the ones a path may have.
    static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

    /// A value in an address after the "?". The hub reads "+" as a space there.
    static func value(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "a"..."z").union(.init(charactersIn: "A"..."Z")).union(.init(charactersIn: "0123456789-._~"))) ?? ""
    }

    static func escaped(_ name: String) -> String {
        name.addingPercentEncoding(withAllowedCharacters: unreserved) ?? name
    }
}
