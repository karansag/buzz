import BuzzKit
import SwiftUI

/// Part B fills this page: chats with search, and the pins.
struct ChatsPage: View {
    let hub: Hub

    var body: some View { ComingPage(title: "Chats", symbol: Navigator.Page.chats.symbol) }
}

/// A page that one of the parts in ../../../Full.org still has to fill.
struct ComingPage: View {
    let title: String
    let symbol: String
    @Environment(\.buzz) private var palette

    var body: some View {
        ContentUnavailableView(title, systemImage: symbol, description: Text("This page is not built yet."))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.bg)
            .buzzTitle(title)
            .buzzPage(palette)
    }
}
