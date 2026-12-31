import BuzzKit
import Foundation
import Testing

@Test func chatTimeGroups() {
    var day = Calendar(identifier: .gregorian)
    day.timeZone = TimeZone(secondsFromGMT: 0)!
    let first = Message(id: 1, from: "Dewdrop", "First", date: Date(timeIntervalSince1970: 100))
    var next = Message(id: 2, from: "Dewdrop", "Next", date: first.date.addingTimeInterval(299))
    #expect(first.beginsGroup(after: nil))
    #expect(!next.beginsGroup(after: first, calendar: day))
    next.date = first.date.addingTimeInterval(300)
    #expect(next.beginsGroup(after: first, calendar: day))
    next.date = first.date.addingTimeInterval(-105)
    #expect(first.beginsGroup(after: next, calendar: day))
    next.date = first.date
    next.sender = Message.owner
    #expect(next.beginsGroup(after: first, calendar: day))
}
