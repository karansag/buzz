import Foundation

/// Small JSON files in one folder. Without a folder nothing is kept.
struct Storage: Sendable {
    let folder: URL?

    #if DEBUG
    /// After each change on the disk: a test looks what a new start makes of it.
    @TaskLocal static var changed: (@Sendable () -> Void)?
    #endif

    func within(_ name: String) -> Storage { Storage(folder: folder?.appending(path: name, directoryHint: .isDirectory)) }

    func read<T: Decodable>(_ name: String, as type: T.Type = T.self) -> T? {
        guard let folder, let data = try? Data(contentsOf: folder.appending(path: name)) else { return nil }
        return try? JSONDecoder.buzz.decode(type, from: data)
    }

    /// All readable files, by name.
    func readAll<T: Decodable>(as type: T.Type = T.self) -> [T] {
        guard let folder, let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names.sorted().compactMap { read($0) }
    }

    var count: Int { folder.flatMap { try? FileManager.default.contentsOfDirectory(atPath: $0.path).count } ?? 0 }

    /// The old file stays whole until the new one is.
    func write(_ value: some Encodable, _ name: String) throws {
        guard let folder else { return }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try JSONEncoder.buzz.encode(value).write(to: folder.appending(path: name), options: .atomic)
        #if DEBUG
        Self.changed?()
        #endif
    }

    func remove(_ name: String) throws {
        guard let folder else { return }
        let file = folder.appending(path: name)
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        try FileManager.default.removeItem(at: file)
        #if DEBUG
        Self.changed?()
        #endif
    }

    /// The hub has all of this; it need not go into the phone's backup.
    func leaveOutOfBackup() {
        #if canImport(Darwin)
        guard var folder else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        #endif
    }
}
