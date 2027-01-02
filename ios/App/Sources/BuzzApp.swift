import BuzzKit
import SwiftUI

@main
struct BuzzApp: App {
    @State private var session = Session()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            #if DEBUG
                if let sampleName { Sample(name: sampleName) } else { window }
            #else
                window
            #endif
        }
        // Here the phase is that of all windows together.
        .onChange(of: phase, initial: true) { _, next in session.follow(next) }
    }

    private var window: some View {
        HubWindow(session: session) { HubHome(hub: $0, session: session) }
    }
}

private struct HubHome: View {
    let hub: Hub
    let session: Session
    @State private var changing = false
    @AppStorage("buzz-theme") private var theme = BuzzTheme.all[0].id

    var body: some View {
        Home(hub: hub) { changing = true }
            .safeAreaInset(edge: .top, spacing: 0) { ConnectionBar(hub: hub) }
            .sheet(isPresented: $changing) {
                ConnectView(previous: session.address, settings: { DataSettings(hub: hub) }, connect: session.connect)
                    .buzzTheme(.chosen(theme))
            }
    }
}
