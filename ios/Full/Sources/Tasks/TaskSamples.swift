#if DEBUG
    import BuzzKit
    import Foundation

    extension Snapshot {
        /// More invented data for the tests and pictures of this part.
        mutating func addTaskSamples() {
            tasks += [
                BuzzTask(
                    id: 39, title: "Label the seed trays", assignee: "Sapling", teamID: 106, status: .pickedUp,
                    created: .now.addingTimeInterval(-40000), updated: .now.addingTimeInterval(-25000)),
                BuzzTask(
                    id: 38, title: "Count the nest boxes", note: "All 18 boxes are on the map. Compare it with the list in the shed.",
                    assignee: "Seedling", teamID: 101, status: .done, commentCount: 3),
                BuzzTask(id: 37, title: "Order more field notebooks", details: "Waterproof paper, lined."),
            ]
            tasks[0].dependsOn = [38]
        }
    }
#endif
