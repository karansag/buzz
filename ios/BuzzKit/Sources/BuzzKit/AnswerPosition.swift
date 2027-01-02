/// Freeze just the rows through the active answer. A taller replacement or
/// the removal of a row above it would move the field under the keyboard.
/// Once focus leaves, render the current list in its normal order again.
public struct AnswerPosition<Row: Identifiable> {
    private let prefix: [Row]
    public let id: Row.ID

    public init?(editing id: Row.ID, in rows: [Row]) {
        guard let index = rows.firstIndex(where: { $0.id == id }) else { return nil }
        prefix = Array(rows[...index])
        self.id = id
    }

    public func keepingPlace(in latest: [Row]) -> [Row] {
        let kept = Set(prefix.map(\.id))
        return prefix + latest.filter { !kept.contains($0.id) }
    }
}
