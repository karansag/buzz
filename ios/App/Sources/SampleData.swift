#if DEBUG
    import BuzzKit
    import Foundation

    /// Synthetic field observations shared by previews and simulator screenshots.
    enum SampleData {
        static let screen = """
            Preparing field notes
            ├── dawn.csv      124 rows
            └── dusk.csv       96 rows

            \u{1B}[32mAll 220 observations match.\u{1B}[0m
            Continue with the next batch? [y/n]
            """
        static let question = "Should I include the dusk readings in the chart?"
        static let messages: [Message] = [
            Message(
                id: 31, from: Message.owner, to: "Dewdrop",
                "Compare the dawn observations with yesterday’s count.", date: .now.addingTimeInterval(-900)),
            Message(
                id: 32, from: "Dewdrop",
                "We recorded 124 visits at dawn, up from 108 yesterday. The largest increase was in the north meadow.",
                date: .now.addingTimeInterval(-440)),
            Message(
                id: 33, from: Message.owner, to: "Dewdrop",
                "Please make a chart for the field guide.", date: .now.addingTimeInterval(-300)),
            Message(id: 34, from: "Dewdrop", question, date: .now.addingTimeInterval(-120)),
        ]
        static let comments: [Comment] = [
            Comment(
                id: 71, author: Message.owner, "Please use the meadow names on the chart.",
                date: .now.addingTimeInterval(-2400)),
            Comment(
                id: 72, author: "Dewdrop",
                "The chart now has a row for each meadow. I’m checking the dusk counts.",
                date: .now.addingTimeInterval(-240)),
        ]
        static let snapshot = Snapshot(
            agents: [
                Agent(id: "Dewdrop", teamID: 101, harness: "claude", activity: .init(.needsAttention)),
                Agent(
                    id: "Seedling", teamID: 101, harness: "codex", activity: .init(.working),
                    statusLine: .init("Checking weather records")),
                Agent(id: "Daybreak", teamID: 102, harness: "pi"),
                Agent(id: "Wisp", teamID: 102, harness: "agy", activity: .init(.working)),
            ],
            teams: [
                Team(id: 101, name: "Field notes", queen: "Dewdrop", members: ["Dewdrop", "Seedling"]),
                Team(id: 102, name: "Illustrations", queen: "Daybreak", members: ["Daybreak", "Wisp"]),
            ],
            messages: messages + [
                Message(
                    id: 35, from: "Daybreak", "The cover sketch is ready.", date: .now.addingTimeInterval(-80)
                )
            ],
            tasks: [
                BuzzTask(
                    id: 42, title: "Chart the meadow visits",
                    details: "Compare dawn observations across the three meadows. Add totals for each day.",
                    assignee: "Dewdrop", teamID: 101, status: .pickedUp, commentCount: 2),
                BuzzTask(id: 41, title: "Draw the wildflower index", assignee: "Wisp", teamID: 102),
                BuzzTask(
                    id: 40, title: "Check the rain gauge records", assignee: "Seedling", teamID: 101,
                    status: .pickedUp),
            ],
            questions: [
                Question(agent: "Dewdrop", text: question, message: messages[3], taskIDs: [42], listed: 7)
            ]
        )
    }
#endif
