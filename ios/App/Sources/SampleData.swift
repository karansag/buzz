#if DEBUG
    import BuzzKit
    import Foundation

    /// Synthetic field observations shared by previews and simulator screenshots.
    enum SampleData {
        static let screen = """
            \u{1B}[30mPreparing field notes\u{1B}[0m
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
                "Please make a chart for the field guide.", date: .now.addingTimeInterval(-300),
                replyTo: Message.Quote(id: 32, sender: "Dewdrop", text: "We recorded 124 visits at dawn, up from 108 yesterday.")),
            Message(id: 34, from: "Dewdrop", question, date: .now.addingTimeInterval(-120)),
        ]
        static let comments: [Comment] = [
            Comment(
                id: 71, author: Message.owner, "Please use the meadow names on the chart.",
                date: .now.addingTimeInterval(-2400)),
            Comment(
                id: 72, author: "Dewdrop",
                "The chart now has a row for each meadow. I’m checking the dusk counts.",
                date: .now.addingTimeInterval(-240), replyTo: 71),
        ]
        private static let starting = Snapshot(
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

        static let snapshot: Snapshot = {
            var data = starting
            let teams = [
                (
                    "Field notes",
                    ["Dewdrop", "Seedling", "Rainfall", "North-meadow-station", "Bluebell", "Bramble"]
                ),
                (
                    "Illustrations",
                    ["Daybreak", "Wisp", "Fresco", "Sketchbook", "Wildflower-illustrations", "Marigold"]
                ),
                ("Publishing", ["Pollen", "Binder", "Indigo", "Cotton", "Brushwork", "Typesetter"]),
                (
                    "Weather and seasonal observations from the upper valley",
                    ["Sleet", "Cumulus", "Mizzle", "Sunbeam", "Almanac", "Windrose"]
                ),
                (
                    "Paths",
                    [
                        "Trailhead", "Riverbend", "Prairie", "North-ridge-observation-station", "Footbridge",
                        "Campfire",
                    ]
                ),
                ("Gardens", ["Sapling", "Watering-can", "Mulch", "Greenhouse", "Lupine"]),
                ("Archive", ["Folios", "Bookplate", "Postmark", "Catalog", "Press"]),
            ]
            let lines = [
                question, "Checked the rain gauge. All clear.", "The last storm missed the west slope.",
                "This morning’s temperature reading is higher than yesterday’s before sunrise.",
                "I counted 124 visits at dawn.", "Check the wind readings too.",
                "The cover sketch is ready.", "Working on the wildflower index",
                "Let’s use the smaller caption.", "Page eight is ready for proofing.",
                "The missing petals are back on the cover.", "Which plate goes first?",
            ]
            let ages = [2, 4, 9, 21, 29, 34, 1, 6, 12, 25, 34, 38]
            data.teams = []
            data.agents = []
            data.supervisor = "Almanac"
            for (index, group) in teams.enumerated() {
                let (title, names) = group
                data.teams.append(Team(id: 101 + index, name: title, queen: names[0], members: names))
                for name in names {
                    let i = data.agents.count
                    let active: Agent.Status =
                        [0, 11, 21].contains(i)
                        ? .needsAttention : ([1, 3, 7].contains(i % 12) ? .working : .idle)
                    data.agents.append(
                        Agent(
                            id: name, teamID: 101 + index,
                            harness: ["claude", "codex", "pi", "claude", "codex", "agy"][i % 6],
                            model: i == 0 ? "Opus" : nil, machine: "studio",
                            activity: .init(active, detail: active == .needsAttention ? "Continue with the next batch? [y/n]" : nil)))
                    if i == 0 || i == 6 { continue }
                    let mine = i == 5 || i == 8
                    let text =
                        i < lines.count
                        ? lines[i]
                        : (i == 21 ? "Which path needs a sign?" : "The field guide now includes entry \(i).")
                    let ago = i < ages.count ? ages[i] : i * 18
                    let message = Message(
                        id: 36 + i, from: mine ? Message.owner : name, to: mine ? name : Message.owner,
                        text, date: .now.addingTimeInterval(-60 * Double(ago)))
                    data.messages.append(message)
                    if active == .needsAttention {
                        data.questions.append(
                            Question(
                                agent: name, text: text, message: message,
                                taskIDs: [41], listed: 7 + i))
                    }
                }
            }
            return data
        }()

        /// Every form of Markdown, at the end of a long chat.
        static let texts: Snapshot = {
            var data = snapshot
            data.messages.removeAll { $0.sender == "Seedling" }
            let long = (1...40).map { "\($0). Gauge **\($0)** gave `\($0 * 3) mm` at *dawn*. See [the log](https://weather.example/\($0)) for the hour before." }
                .joined(separator: "\n")
            for i in 0..<300 {
                let mine = i % 3 == 0
                data.messages.append(Message(
                    id: 1000 + i, from: mine ? Message.owner : "Seedling", to: mine ? "Seedling" : Message.owner,
                    i == 280 ? "The full log:\n\n" + long + "\n\n" + code + "\n\n" + table : mine ? "And gauge \(i)?" : "Gauge \(i) is **clear**.\n\n- North: `\(i) mm`\n- West: dry",
                    date: .now.addingTimeInterval(-60 * Double(400 - i))))
            }
            data.messages.append(Message(id: 1300, from: "Seedling", forms, date: .now.addingTimeInterval(-50)))
            data.messages.append(Message(id: 1301, from: "Seedling", code + "\n\n" + table, date: .now.addingTimeInterval(-30)))
            data.tasks[0].details = forms
            data.questions = [Question(agent: "Seedling", text: "Which reading counts?\n\n1. The **dawn** one\n2. The `dusk` one\n\n" + table,
                                       message: data.messages[data.messages.count - 1], taskIDs: [42], listed: 7)]
            return data
        }()
        static let formulas = chat(#"""
            ## The rain of a day, $\bar{x} = 4.1$
            The mean $\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i$ and its spread $\sigma^2 \le 0.3$ are in [the log](https://weather.example/meadow), so $x_1 \neq x_2$.

            $$\int_0^{24} r(t)\,dt = \sqrt{\frac{a^2 + b^2}{2}}$$

            - West: $w \approx 12.5$, $\sqrt[3]{x}$ of H\(_2\)O
            - A long one $S = a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + a_{10} + a_{11}$ inside

            | Meadow | Mean |
            |---|---|
            | North | $\mu_N = 4.1$ |

            $$\begin{pmatrix} 1 & 0 \\ 0 & 1 \end{pmatrix} \vec{v} = \vec{v}$$
            """#)
        /// Each of these could end the app or lose a sign, if the library got it as it is.
        static let limits = chat(([
            #"\left(\rule{1em}{999em}\right)"#,
            // Too many pixels, though it is short enough: high, and one row is wide.
            #"\begin{matrix}"# + Array(repeating: "a", count: 45).joined(separator: #"\\"#) + #"\\b"# + String(repeating: #"\qquad"#, count: 22) + #" c\end{matrix}"#,
            String(repeating: "y", count: 301),
            #"z = \text{雨}"#, // not in the font
            "a=\u{338}b",
            "x\u{304} + k", // the library drops the x
            String(repeating: #"\sqrt{"#, count: 25) + "q" + String(repeating: "}", count: 25),
            String(repeating: #"\hat"#, count: 74) + " h",
        ]).map { "$$\($0)$$" }.joined(separator: "\n\n") + "\n\n" + (1...60).map { "$m_{\($0)}$" }.joined(separator: " ") + "\n\nThe last line")

        private static func chat(_ text: String) -> Snapshot {
            var data = snapshot
            data.messages.append(Message(id: 1302, from: "Seedling", text, date: .now.addingTimeInterval(-20)))
            return data
        }
        private static let forms = """
            ## Rain at dawn
            The **west gauge** is *fixed*, the ~~old~~ one is out. Set `unit=mm` and read [the station page](https://weather.example/meadow). It is for #41, so $\\bar{x} = 4.1$.

            1. Read the gauge at six
               - write it down
               - empty it
            2. Close the lid

            > Shall we keep the old one?
            """
        private static let code = """
            ```sh
            gauge read --meadow west --unit mm --since yesterday --format table
            for day in mon tue; do echo "$day"; done  # both
            ```

            ```diff
            @@ -1 +1 @@
            -unit: inch
            +unit: mm
            ```
            """
        private static let table = """
            | Meadow | Mon | Tue | Note |
            |---|--:|--:|---|
            | North | 4.1 | 0.0 | Dry since noon, so the second reading was left out of the sum |
            | West | 12.5 | **3.2** | |
            """
    }
#endif
