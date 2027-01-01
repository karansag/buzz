import BuzzKit
import SwiftUI

/// An agent's terminal. It only shows the screen; part C adds typing.
struct TerminalPage: View {
    let hub: Hub
    let name: String

    var body: some View { Terminal(hub: hub, agent: name) }
}
