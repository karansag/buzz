import BuzzKit
import SwiftUI

@main
struct FullApp: App {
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
        .commands { PageCommands() }
    }

    private var window: some View {
        HubWindow(session: session) { Shell(hub: $0, address: session.address, connect: session.connect) }
    }
}
