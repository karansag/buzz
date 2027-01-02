import Foundation
import Observation

/// One hub: what it last told, and everything the owner can do there. The app
/// makes one for the address in use, calls `start` when it comes to the front
/// and `pause` when it leaves. Views read the properties; they never wait.
@MainActor @Observable public final class Hub {
    public let address: HubAddress
    /// The last known state, also from before this start of the app. It is set
    /// only when something changed, because each view that reads it is made anew
    /// then. So its `date` can be old: `checked` says when it was last right.
    public private(set) var snapshot: Snapshot? { didSet { share() } }
    /// When the hub last said that this is how things are.
    public private(set) var checked: Date?
    // Parts for views that need no more: a page about one agent does not
    // change when two others write to each other.
    private var agentsByName: [String: Agent] = [:]
    private var teamsByID: [Int: Team] = [:]
    /// What waits for the owner's answer, in the hub's order.
    public private(set) var questions: [Question] = []
    /// The highest number of a task in the state.
    public private(set) var newestTask = 0
    public private(set) var connection: Connection = .connecting
    /// One row for each agent and each service that wrote to the owner, the
    /// newest activity first.
    public private(set) var chats: [ChatSummary] = []

    /// Poll the dashboard less often and read terminal snapshots on demand.
    public var lowData = false {
        didSet {
            guard oldValue != lowData else { return }
            for screen in screens.values {
                screen.suspend()
                if !lowData { screen.resume() }
            }
        }
    }

    public let usage = UsageReadings()
    public let drafts: Drafts
    public let outbox: Outbox
    public let dictation: Dictation
    public let taskActions: TaskActions
    public let taskList: TaskList

    public enum Connection: Hashable, Sendable {
        /// No answer yet since `start`.
        case connecting
        case live
        /// The hub is asked again by itself, less and less often.
        case away(since: Date, HubError)
    }

    /// Without a connection: is it likely that Tailscale is off? The app cannot
    /// know; the hub's machine may also be down.
    public var mayNeedTailscale: Bool {
        guard case .away(_, let why) = connection, address.isTailscale else { return false }
        return [.nameNotFound, .noAnswer].contains(why)
    }

    // MARK: Start and stop

    /// `folder` keeps the drafts, the unsent texts and the last state, for each
    /// hub apart. `transport` is for tests.
    public convenience init(_ address: HubAddress, folder: URL = Hub.usualFolder,
                            transport: any HubTransport = NetworkTransport()) {
        self.init(address, storage: Storage(folder: folder.appending(path: address.folderName, directoryHint: .isDirectory)), transport: transport, timing: Timing())
    }

    /// "Buzz" in the app's own Application Support folder.
    nonisolated public static var usualFolder: URL {
        let place = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        return (place ?? FileManager.default.temporaryDirectory).appending(path: "Buzz", directoryHint: .isDirectory)
    }

    /// Ask if Buzz is at this address and lets this device in.
    public static func check(_ address: HubAddress, transport: any HubTransport = NetworkTransport()) async throws(HubError) {
        do { try await HubClient(address, transport: transport).check() } catch { throw HubError(error) }
    }

    public func start() {
        guard !isRunning, !isPreview else { return }
        isRunning = true
        outbox.isPaused = false
        dictation.resume()
        needsChats = true
        wakeOnAnswer = true
        loop = Task {
            var misses = 0
            while !Task.isCancelled {
                await refresh()
                if Task.isCancelled { return }
                if case .away = connection { misses += 1 } else { misses = 0 }
                let wait = misses == 0 ? timing.state : timing.away[min(misses, timing.away.count) - 1]
                try? await Task.sleep(for: lowData ? max(.seconds(10), wait) : wait)
            }
        }
        for screen in screens.values { screen.resume() }
        for thread in threads.values where thread.isOpen { Task { await thread.reload() } }
    }

    /// Stop asking. Returns when the text on the wire has its answer and the
    /// state is saved; the app asks iOS for the time to do so.
    public func pause() async {
        isRunning = false
        dictation.suspend()
        outbox.isPaused = true
        loop?.cancel()
        loop = nil
        let last = flight
        last?.cancel()
        for screen in screens.values { screen.suspend() }
        save()
        await last?.value
        await outbox.finishSending()
        await saving?.value
    }

    /// After `pause`, while iOS gives the app time: the words of a recording,
    /// if they come, and the message that waits for them.
    public func finish() async {
        await dictation.finish()
        await outbox.finishSending()
    }

    /// Ask now, for example when the owner pulls the list down or the phone's
    /// network changed.
    public func refresh() async {
        guard !isPreview else { return }
        if let under = flight {
            // It may have left before what the caller wants to see.
            await under.value
            // `under` itself can still stand there: its owner has not gone on yet.
            if let next = flight, next != under { await next.value; return }
        }
        let mine = Task { await look() }
        flight = mine
        await mine.value
        if flight == mine { flight = nil }
    }

    // MARK: Parts

    public func agent(_ name: String) -> Agent? { agentsByName[name] }
    public func team(_ id: Int?) -> Team? { id.flatMap { teamsByID[$0] } }

    public func chat(with name: String) -> Chat { chatsByName[name] ?? keep(Chat(name, hub: self), in: \.chatsByName, name) }
    public func peerChat(with name: String) -> Chat {
        peerChats[name] ?? keep(Chat(name, hub: self, scope: .peers), in: \.peerChats, name)
    }
    public func thread(of task: Int) -> TaskThread { threads[task] ?? keep(TaskThread(task, hub: self), in: \.threads, task) }
    public func screen(of agent: String) -> LiveScreen { screens[agent] ?? keep(LiveScreen(agent, hub: self), in: \.screens, agent) }

    /// Every task there is, the finished ones without their texts.
    public func allTasks() async throws(HubError) -> [BuzzTask] {
        do { return try await client.allTasks() } catch { throw HubError(error) }
    }

    /// One task with all its texts.
    public func task(_ id: Int) async throws(HubError) -> BuzzTask {
        do { return try await client.task(id) } catch { throw HubError(error) }
    }

    // MARK: Doing

    public enum SendProblem: Error, Hashable, Sendable {
        case empty
        /// A service only sends; it cannot read a reply.
        case cannotRead
        /// A comment needs words beside its files.
        case needsText
        case tooManyFiles
        /// A file is still on its way into the draft.
        case stillAdding
        /// The device could not save the text. The draft stays.
        case notSaved(String)
        /// A comment would go to others than the owner saw at the tap.
        case readersChanged
        /// The phone still opens the microphone.
        case notRecording
        /// The owner sent while speaking, and there is no sound. The draft
        /// stays; `dictation.problem` says it, too.
        case nothingHeard
    }

    /// Send the draft of a destination, and empty it. The text goes to
    /// `outbox`, which delivers it, also after the app was closed.
    ///
    /// What the owner says right now, or just said, belongs to it: the
    /// recording ends, and the text goes out by itself once it has those words.
    @discardableResult
    public func send(_ destination: Destination) throws(SendProblem) -> OutgoingItem {
        switch destination {
        case .agent(let name), .answer(let name, _): guard !Self.isService(name) else { throw .cannotRead }
        case .task: break
        case .newTask: throw .cannotRead // `taskActions.create` sends these
        }
        guard drafts.adding[destination] == nil else { throw .stillAdding }
        guard drafts[destination].attached.count <= AttachedFile.mostFiles else { throw .tooManyFiles }
        guard !dictation.isOpening(for: destination) else { throw .notRecording }
        if dictation.isRecording(for: destination) {
            dictation.stop()
            guard dictation.underWay(for: destination) != nil else { throw .nothingHeard }
        }
        let draft = drafts[destination], recording = dictation.underWay(for: destination)
        // With a recording the field has the same one, or is free and does not show it.
        var receiver = recording?.receiver ?? Receiver(destination, draft)
        var spoken = recording.map { OutgoingItem.Spoken(recording: $0.id, cursor: dictation.cursors[destination]) }
        guard spoken != nil || !draft.isBlank else { throw .empty }
        var seen: Int?
        switch destination {
        case .agent(let name):
            seen = chat(with: name).messages.last { !$0.isFromOwner }?.id
        case .answer(let name, let message):
            spoken?.wasAsked = questions.contains { $0.message.id == message }
            let asked = questions.first { $0.message.id == message }?.message ?? chat(with: name).messages.first { $0.id == message }
            // The question may be off the list by now; its quote in the draft still says what it was.
            let kept = draft.replyTo?.id == message ? draft.replyTo : nil
            receiver = Receiver(destination, quote: asked?.asQuote ?? kept ?? Message.Quote(id: message, sender: name, text: ""))
            seen = message
        case .newTask: break
        case .task: guard spoken != nil || draft.hasText else { throw .needsText }
        }
        // With words to come the text stays as it is: the cursor counts in it.
        let text = spoken == nil ? draft.text.trimmingCharacters(in: .whitespacesAndNewlines) : draft.text
        let item = OutgoingItem(for: receiver, text, attached: draft.attached, seenMessage: seen, spoken: spoken)
        do { try outbox.add(item) } catch { throw .notSaved(error.localizedDescription) }
        drafts.wasSent(destination)
        dictation.cursors[destination] = nil
        dictation.letGo() // words that are in this text, and could not be saved before
        return item
    }

    /// Take a text back that the hub does not have for certain. With
    /// `intoDraft` it goes back to where it was written. When that place has a
    /// text for someone else, it stays in the outbox as an earlier draft.
    ///
    /// In this order, so that the app may end at any point and the text is
    /// there twice and not lost: it is held back, it is in the draft, it leaves
    /// the outbox. The sound goes last.
    ///
    /// The hub cannot take a comment back. An unclear one leaves the outbox
    /// all the same, and the answer is `notKnown`: it may be on the thread.
    @discardableResult
    public func takeBack(_ item: OutgoingItem, intoDraft: Bool) async -> Outbox.TakenBack {
        let answer = await outbox.setAside(item.id)
        // As it is now: its words may have come since the view got it.
        guard let item = outbox.item(item.id), item.isSetAside else {
            if answer == .tooLate { removeUnused(item.attached); await refresh() }
            return answer
        }
        let recording = recording(of: item)
        if intoDraft {
            guard outbox.problems[item.id] == nil, let start = drafts.putBack(item) else { return .kept }
            // Without the message its words go into the draft.
            if recording != nil { dictation.cursors[item.destination] = item.spoken?.cursor.map { start + $0 } }
        } else if let sound = dictation.recordings.first(where: { $0.id == item.spoken?.recording }), !dictation.delete(sound) {
            // The sound goes first, also one that has its words already: without
            // the message they would come back.
            return .kept
        }
        guard outbox.remove(item.id) else { return .kept }
        if !intoDraft { removeUnused(item.attached) } else if let recording, recording.words != nil { dictation.tryAgain(recording) } // they are here already
        return answer
    }

    /// Why an earlier draft cannot go into the field now, and what to do. Nil: it can.
    public func obstacle(to item: OutgoingItem) -> String? {
        let place = item.destination, draft = drafts[place]
        if drafts.takes(item.receiver) { return nil }
        if !draft.isBlank { return "The field has a text for someone else: send or clear that one, then tap Edit." }
        if drafts.adding[place] != nil || dictation.isAwaited(in: place) { return "Something for the field is still on its way. Tap Edit after that." }
        if let reply = draft.replyTo { return "Remove the reply to \(reply.sender == Message.owner ? "yourself" : reply.sender) from the field first, then tap Edit." }
        if draft.readers != item.readers { return "The field has other readers: change them back first, then tap Edit." }
        return "Clear the field first, then tap Edit." // it has only a space or an empty line
    }

    /// Delete those files that no draft and no message has.
    func removeUnused(_ attached: [AttachedFile]) { files.remove(Set(attached.map(\.id)).subtracting(usedFiles)) }
    private var usedFiles: Set<String> { Set((drafts.allAttached + outbox.items.flatMap(\.attached)).map(\.id)) }

    /// Cancel a message that the hub holds (`status == .held`): it is never
    /// typed. Refused when it is too late.
    public func cancel(_ message: Message) async throws(HubError) {
        do { try await client.cancel(message.id) } catch { throw HubError(error) }
        await refresh()
    }

    /// The owner has read this chat up to its newest message, on this device.
    public func markRead(_ name: String) {
        guard let newest = [latest[name]?.id, chatsByName[name]?.messages.last?.id].compactMap({ $0 }).max(),
              newest > marks.through(name) else { return }
        marks.chats[name] = newest
        try? storage.write(marks, "read.json")
        summarize()
    }

    /// Take a question off the hub's list without an answer.
    public func close(_ question: Question) async throws(HubError) {
        guard let entry = question.entry, let version = question.version else { return }
        do { try await client.closeQuestion(entry, version: version) } catch { throw HubError(error) }
        await refresh()
    }

    // MARK: -

    @ObservationIgnored let client: HubClient
    @ObservationIgnored let timing: Timing
    @ObservationIgnored let isPreview: Bool
    @ObservationIgnored private(set) var isRunning = false
    /// This hub's own folder. Each part of BuzzKit takes a place in it with `within`.
    @ObservationIgnored let storage: Storage
    @ObservationIgnored let files: FileStore
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var flight: Task<Void, Never>?
    @ObservationIgnored private var saving: Task<Void, Never>?
    @ObservationIgnored private var lastSave = Date.distantPast
    @ObservationIgnored private var needsChats = true
    @ObservationIgnored private var wakeOnAnswer = true
    @ObservationIgnored private var peerChats: [String: Chat] = [:]
    @ObservationIgnored private var chatsByName: [String: Chat] = [:]
    @ObservationIgnored private var threads: [Int: TaskThread] = [:]
    @ObservationIgnored private var screens: [String: LiveScreen] = [:]
    @ObservationIgnored private var parts: [String: AnyObject] = [:]
    /// The newest message of each chat.
    @ObservationIgnored private var latest: [String: Message] = [:]
    @ObservationIgnored private var marks = ReadMarks()

    struct ReadMarks: Codable {
        /// Everything up to here was there before the app was: it counts as read.
        var start: Int?
        var chats: [String: Int] = [:]
        func through(_ name: String) -> Int { max(start ?? 0, chats[name] ?? 0) }
    }

    private struct Saved: Codable { var snapshot: Snapshot, latest: [String: Message] }
    /// The readers that the last recording put into its field (`willSpeak`).
    @ObservationIgnored var shown: (place: Destination, before: CommentReaders?, readers: CommentReaders)?

    init(_ address: HubAddress, storage: Storage, transport: any HubTransport, timing: Timing, isPreview: Bool = false) {
        self.address = address
        self.storage = storage
        self.timing = timing
        self.isPreview = isPreview
        files = FileStore(storage.within("files"))
        client = HubClient(address, transport: transport, files: files)
        drafts = Drafts(storage.within("drafts"))
        outbox = Outbox(storage.within("outbox"), client: isPreview ? nil : client, timing: timing)
        dictation = Dictation(client, storage: storage.within("recordings"), timing: timing)
        taskActions = TaskActions(client, storage: storage.within("task-drafts"), texts: drafts, files: files)
        taskList = TaskList(isPreview ? nil : client)
        marks = storage.read("read.json") ?? ReadMarks()
        if let saved = storage.within("cache").read("state.json", as: Saved.self) {
            snapshot = saved.snapshot
            share() // `didSet` does not run in `init`
            checked = saved.snapshot.date
            latest = saved.latest
            summarize()
        }
        dictation.isSent = { [weak self] in self?.outbox.item(of: $0) != nil }
        dictation.place = { [weak self] recording, words in self?.put(words, of: recording) ?? false }
        dictation.didSave = { [weak self] in
            self?.outbox.goOn(after: $0)
            guard $1, let self, var heard = drafts[$0.destination].heard, heard.remove($0.id) != nil else { return }
            drafts[$0.destination].heard = heard.isEmpty ? nil : heard
        }
        dictation.receiver = { [weak self] place in
            guard let self else { return Receiver(place) }
            // A question is shown with the draft once it is gone from the list.
            if case .answer = place { return Receiver(place, quote: answerCards.first { $0.id == place }?.questions.first?.message.asQuote) }
            return Receiver(place, drafts[place])
        }
        dictation.fits = { [weak self] in self?.drafts.takes($0) ?? true }
        dictation.willSpeak = { [weak self] in self?.willSpeak(for: $0, showing: $1) ?? true }
        dictation.saidNothing = { [weak self] in self?.saidNothing(for: $0) }
        drafts.picks = { [weak self] in self?.dictation.pick($0) ?? true }
        drafts.emptied = { [weak self] in self?.dictation.letGo(of: $0) }
        drafts.isAwaited = { [weak self] in self?.dictation.isAwaited(in: $0) ?? false }
        outbox.onSettled = { [weak self] in self?.removeUnused($0.attached) }
        if drafts.isWhole, outbox.isWhole { files.clean(keeping: usedFiles) }
        taskActions.onChange = { [weak self] id, task in
            guard let self else { return }
            taskList.note(id, task)
            Task { await self.refresh() }
        }
        outbox.onSent = { [weak self] item, note in
            guard let self else { return }
            if case .task(let id) = item.destination { thread(of: id).posted(item, note: note) } else { Task { await self.refresh() } }
        }
    }

    /// An object that must live as long as the hub and not as long as a view,
    /// such as an action on its way. Each file of BuzzKit can keep its own;
    /// the key names it, for example "controls stoat".
    func part<Part: AnyObject>(_ key: String, _ make: () -> Part) -> Part {
        if let part = parts[key] as? Part { return part }
        let part = make()
        parts[key] = part
        return part
    }

    static func isService(_ name: String) -> Bool { name.hasPrefix("svc:") }

    private func keep<Key: Hashable, Part>(_ part: Part, in place: ReferenceWritableKeyPath<Hub, [Key: Part]>, _ key: Key) -> Part {
        self[keyPath: place][key] = part
        return part
    }

    private func look() async {
        do {
            let next = try await client.state()
            if needsChats {
                let rows = try await client.chats()
                needsChats = false
                latest = Dictionary(rows.map { ($0.agent, $0.last.shortened) }, uniquingKeysWith: { a, _ in a })
                summarize()
            }
            try Task.checkCancellation()
            take(next)
        } catch is CancellationError {} catch {
            guard !Task.isCancelled else { return }
            if case .away(let since, _) = connection { connection = .away(since: since, HubError(error)) } else {
                connection = .away(since: .now, HubError(error))
            }
        }
    }

    func take(_ next: Snapshot) {
        let isSame = snapshot.map { var old = $0; old.date = next.date; return old == next } ?? false
        let hasNews = snapshot?.messages != next.messages, isFirst = marks.start == nil
        checked = next.date
        if !isSame { snapshot = next }
        if hasNews {
            for message in next.messages where message.recipient == Message.owner || message.isFromOwner {
                let name = message.isFromOwner ? message.recipient : message.sender
                if (latest[name]?.id ?? 0) <= message.id { latest[name] = message.shortened }
            }
            for chat in chatsByName.values { chat.take(next) }
            for chat in peerChats.values { chat.take(next) }
        }
        if isFirst {
            marks.start = (next.messages.map(\.id) + latest.values.map(\.id)).max() ?? 0
            try? storage.write(marks, "read.json")
        }
        for thread in threads.values { thread.take(next) }
        taskList.take(next)
        if !isSame || isFirst { summarize() }
        if !outbox.items.isEmpty { outbox.settle(Set(next.messages.compactMap(\.clientID))) }
        if connection != .live { connection = .live; wakeOnAnswer = true }
        if wakeOnAnswer { wakeOnAnswer = false; outbox.wake(); dictation.wake() }
        if Date.now.timeIntervalSince(lastSave) > 60 { save() }
    }

    func showPreview(_ snapshot: Snapshot, _ connection: Connection, _ unread: [String: Int]) {
        take(snapshot)
        self.connection = connection
        for i in chats.indices { chats[i].unread = unread[chats[i].name] ?? 0 }
    }

    private func share() {
        func set<Value: Equatable>(_ place: ReferenceWritableKeyPath<Hub, Value>, _ value: Value) { if self[keyPath: place] != value { self[keyPath: place] = value } }
        set(\.agentsByName, Dictionary((snapshot?.agents ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }))
        set(\.teamsByID, Dictionary((snapshot?.teams ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }))
        set(\.questions, snapshot?.questions ?? [])
        set(\.newestTask, snapshot?.tasks.map(\.id).max() ?? 0)
    }

    private func summarize() {
        let agents = snapshot?.agents ?? [], known = Set(agents.map(\.id))
        let waiting = Dictionary(grouping: questions, by: \.agent).mapValues(\.count)
        var unread: [String: Int] = [:]
        for message in snapshot?.messages ?? [] where message.recipient == Message.owner && message.id > marks.through(message.sender) {
            unread[message.sender, default: 0] += 1
        }
        func row(_ name: String, _ agent: Agent?) -> ChatSummary {
            let last = latest[name]
            // The state has only the newest messages of all chats.
            let missed = last.map { !$0.isFromOwner && $0.id > marks.through(name) } ?? false
            return ChatSummary(name: name, agent: agent, latest: last, unread: max(unread[name] ?? 0, missed ? 1 : 0), questions: waiting[name] ?? 0)
        }
        let rows = agents.map { row($0.id, $0) } + latest.keys.filter { Self.isService($0) && !known.contains($0) }.map { row($0, nil) }
        let sorted = rows.sorted {
            let (a, b) = ($0.latest?.date ?? .distantPast, $1.latest?.date ?? .distantPast)
            return a == b ? $0.name < $1.name : a > b
        }
        if sorted != chats { chats = sorted }
    }

    private func save() {
        guard var snapshot, !isPreview else { return }
        if let checked { snapshot.date = checked }
        lastSave = .now
        let cache = storage.within("cache"), saved = Saved(snapshot: snapshot, latest: latest), before = saving
        saving = Task.detached(priority: .utility) {
            await before?.value
            try? cache.write(saved, "state.json")
            cache.leaveOutOfBackup()
        }
    }
}

/// A row in the list of chats.
public struct ChatSummary: Identifiable, Hashable, Sendable {
    public var name: String
    /// Nil for a service, such as a nightly check.
    public var agent: Agent?
    /// The newest message, either way. A long text is cut.
    public var latest: Message?
    /// Messages to the owner since `Hub.markRead` on this device. After a long
    /// time away it can be too low, but never 0 when there is one.
    public var unread: Int
    /// How many questions wait.
    public var questions: Int

    public var id: String { name }
    public var canReply: Bool { agent != nil }

    public init(name: String, agent: Agent? = nil, latest: Message? = nil, unread: Int = 0, questions: Int = 0) {
        self.name = name
        self.agent = agent
        self.latest = latest
        self.unread = unread
        self.questions = questions
    }
}

extension Message {
    /// As the message that another one answers.
    public var asQuote: Quote { Quote(id: id, sender: sender, text: String(text.prefix(300))) }

    var shortened: Message {
        var copy = self
        copy.text = String(text.prefix(300))
        return copy
    }
}

extension Comment {
    public var asQuote: Message.Quote { Message.Quote(id: id, sender: author, text: String(text.prefix(300))) }
}
