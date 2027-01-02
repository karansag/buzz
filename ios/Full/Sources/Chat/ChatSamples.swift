#if DEBUG
    import BuzzKit
    import Foundation

    extension Snapshot {
        /// More invented data for the tests and pictures of this part.
        mutating func addChatSamples() {
            messages.append(Message(id: 90, from: "Seedling", """
                ## Rain at dawn
                The **west gauge** is *fixed* (#42). Numbers in mm, from [the weather station](https://weather.example/meadow):

                | Meadow | Mon | Tue | Note |
                |---|--:|--:|---|
                | North | 4.1 | 0.0 | Dry since noon, so the second reading was left out of the sum |
                | West | 12.5 | **3.2** | |

                1. Read the gauge at six
                   - write it down
                2. Empty it

                ```sh
                gauge read --meadow west --unit mm --since yesterday --format table
                ```
                > Shall we keep the old one?

                I asked in PR #12.
                """, date: .now.addingTimeInterval(-30)))
            messages.append(Message(id: 91, from: "Daybreak", to: "Dewdrop", "Is the garden open?"))
            pins = messages.filter { [90, 33].contains($0.id) }.sorted { $0.id > $1.id }
        }
    }
#endif
