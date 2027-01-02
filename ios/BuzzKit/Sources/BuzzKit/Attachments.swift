import Foundation

/// A file that goes with a text. This device keeps its own copy until the hub
/// has the message: the hub deletes an upload after a day when no message uses it.
public struct AttachedFile: Identifiable, Hashable, Sendable, Codable {
    public let id: String
    /// As the owner knows it. The hub tells it to the agent for all but pictures.
    public let name: String
    public let size: Int
    public let isPicture: Bool

    public static let mostBytes = 10 * 1024 * 1024
    public static let mostFiles = 10

    /// What the hub shows as a picture. It looks at the bytes, not at the name.
    public static func isPicture(_ data: Data) -> Bool {
        let start = [UInt8](data.prefix(12))
        return start.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) || start.starts(with: [0xFF, 0xD8, 0xFF])
            || start.starts(with: Array("GIF87a".utf8)) || start.starts(with: Array("GIF89a".utf8))
            || (start.starts(with: Array("RIFF".utf8)) && start.dropFirst(8).elementsEqual(Array("WEBP".utf8)))
    }
}

/// A file of a message that the hub has, by the hub's name for it.
public struct HubFile: Identifiable, Hashable, Sendable {
    public let id: String
    public init(_ name: String) { id = name }

    public var isPicture: Bool { !id.contains(".file.") }
    /// Without the hub's number in front.
    public var label: String { id.range(of: ".file.").map { String(id[$0.upperBound...]) } ?? "Image" }
    /// A name for a copy on this device that Quick Look opens. A web page
    /// shows as its text: it could load something from elsewhere.
    public var fileName: String {
        let end = id.split(separator: ".").last.map { $0.lowercased() } ?? ""
        if isPicture { return "Image." + end }
        return ["html", "htm", "xhtml", "xht", "shtml", "svg", "webarchive", "mht", "mhtml"].contains(end) ? label + ".txt" : label
    }
}

public enum AttachProblem: LocalizedError, Hashable, Sendable {
    case empty(String), tooLarge(String), tooMany, notSaved(String)

    public var errorDescription: String? {
        switch self {
        case .empty(let name): "\(name) is empty."
        case .tooLarge(let name): "\(name) is larger than 10 MB."
        case .tooMany: "A message takes up to \(AttachedFile.mostFiles) files."
        case .notSaved(let why): "This device could not save the file: \(why)"
        }
    }
}

/// The bytes of the files that wait in drafts and in the outbox.
final class FileStore: @unchecked Sendable {
    private let folder: URL?
    /// Without a folder they are kept here.
    private var kept: [String: Data] = [:]
    private let lock = NSLock()

    init(_ storage: Storage) { folder = storage.folder }

    func write(_ data: Data, _ id: String) throws {
        guard let folder else { return lock.withLock { kept[id] = data } }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: folder.appending(path: id), options: .atomic)
    }

    func read(_ id: String) -> Data? {
        guard let folder else { return lock.withLock { kept[id] } }
        return try? Data(contentsOf: folder.appending(path: id))
    }

    func remove(_ ids: some Sequence<String>) {
        for id in ids {
            if let folder { try? FileManager.default.removeItem(at: folder.appending(path: id)) } else { lock.withLock { _ = kept.removeValue(forKey: id) } }
        }
    }

    /// Files that the app left behind when it ended at a bad moment. A young
    /// one may belong to a text that is being written just now.
    func clean(keeping used: Set<String>, olderThan age: TimeInterval = 86_400) {
        guard let folder, let all = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return }
        remove(all.filter { id in
            !used.contains(id) && id.split(separator: "-").first.flatMap { TimeInterval($0) }.map { Date.now.timeIntervalSince1970 - $0 > age } == true
        })
    }

    /// It begins with the time: Apple wants a reason from apps that read a file's date.
    static func newID(_ date: Date = .now) -> String { "\(Int(date.timeIntervalSince1970))-" + UUID().uuidString.lowercased() }
}

extension Hub {
    /// Add a file to the draft of a destination. Throws when it cannot go.
    /// `mark`: from `Drafts.startAdding`, when it took time to get the file.
    /// Who started it also ends it, after a look at what was thrown.
    public func attach(_ data: Data, name: String, to destination: Destination, mark: UUID? = nil) async throws(AttachProblem) {
        let way = mark ?? drafts.startAdding(to: destination)
        defer { if mark == nil { drafts.endAdding(way, to: destination) } }
        guard !data.isEmpty else { throw .empty(name) }
        guard data.count <= AttachedFile.mostBytes else { throw .tooLarge(name) }
        guard drafts[destination].attached.count < AttachedFile.mostFiles else { throw .tooMany }
        let file = AttachedFile(id: FileStore.newID(), name: name, size: data.count, isPicture: AttachedFile.isPicture(data))
        let files = files
        let problem = await Task.detached { () -> String? in
            do { try files.write(data, file.id); return nil } catch { return error.localizedDescription }
        }.value
        if let problem { throw .notSaved(problem) }
        guard drafts.isAdding(way, to: destination) else { return files.remove([file.id]) } // given up
        // Others may have come meanwhile.
        guard drafts[destination].attached.count < AttachedFile.mostFiles else { files.remove([file.id]); throw .tooMany }
        drafts[destination].attached.append(file)
    }

    public func detach(_ file: AttachedFile, from destination: Destination) {
        guard drafts[destination].attached.contains(file) else { return }
        drafts[destination].attached.removeAll { $0 == file }
        // Else the saved draft still has it.
        if drafts.isSaved(destination) { removeUnused([file]) }
    }

    /// The bytes of a file that waits on this device.
    nonisolated public func data(of file: AttachedFile) async -> Data? {
        let files = files
        return await Task.detached { files.read(file.id) }.value
    }

    /// A file of a message, or for a picture also its small preview.
    public func data(of file: HubFile, small: Bool = false) async throws(HubError) -> Data {
        do { return try await client.file(file.id, small: small && file.isPicture) } catch { throw HubError(error) }
    }
}

extension HubClient {
    /// Ten megabytes over a phone's network take their time.
    static let fileTimeout: TimeInterval = 180

    func file(_ name: String, small: Bool) async throws -> Data {
        let reply = try await raw(HubRequest(path: "/attachments/\(Self.escaped(name))" + (small ? "/thumb" : ""), timeout: Self.fileTimeout))
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
        return reply.body
    }

    /// The hub's name for a file. It is made from the bytes: the same file has
    /// the same name each time.
    func upload(_ file: AttachedFile, _ data: Data) async throws -> String {
        struct Answer: Decodable { var ok: Bool, name: String }
        let reply = try await raw(HubRequest(method: "POST", path: "/attachments",
                                             headers: ["Content-Type": "application/octet-stream", "X-Attachment-Filename": Self.escaped(file.name)],
                                             body: data, timeout: Self.fileTimeout))
        guard (200..<300).contains(reply.status) else { throw HubError(status: reply.status, body: reply.body) }
        guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body), answer.ok else { throw HubError.notBuzz(status: reply.status) }
        return answer.name
    }
}
