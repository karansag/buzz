import Foundation

// The hub's answers gain and lose fields between versions. A model therefore
// reads each field on its own: one that is missing, null or of another type
// gets its default, and a list leaves out only the entries it cannot read.

extension KeyedDecodingContainer {
    func maybe<T: Decodable>(_ key: Key, _ type: T.Type = T.self) -> T? {
        (try? decodeIfPresent(type, forKey: key)) ?? nil
    }

    /// SQLite has no booleans, so the hub sends some as 0 and 1.
    func flag(_ key: Key) -> Bool {
        maybe(key, Bool.self) ?? ((maybe(key, Double.self) ?? 0) != 0)
    }

    func list<T: Decodable>(_ key: Key, of type: T.Type = T.self) -> [T] {
        (maybe(key, [Lossy<T>].self) ?? []).compactMap(\.value)
    }

    func dictionary<T: Decodable>(_ key: Key, of type: T.Type = T.self) -> [String: T] {
        (maybe(key, [String: Lossy<T>].self) ?? [:]).compactMapValues(\.value)
    }
}

struct Lossy<T: Decodable>: Decodable {
    let value: T?

    init(from decoder: any Decoder) throws {
        value = try? T(from: decoder)
    }
}

extension JSONDecoder {
    /// The hub's times are seconds since 1970.
    static var buzz: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .secondsSince1970
        return decoder
    }
}

extension JSONEncoder {
    static var buzz: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .secondsSince1970
        encoder.outputFormatting = [.sortedKeys]
        return encoder
    }
}
