import BuzzKit
import SwiftUI

/// Part A fills this page: all tasks with search and filters.
struct TasksPage: View {
    let hub: Hub

    var body: some View { ComingPage(title: "Tasks", symbol: Navigator.Page.tasks.symbol) }
}
