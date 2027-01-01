import BuzzKit
import SwiftUI

/// A website tab over the whole window. Part D puts the web view here, by the
/// rules in ../../../Full.org ("Website tabs"), and trogon reviews it alone.
struct WebTabPage: View {
    let hub: Hub
    let name: String
    let close: () -> Void

    var body: some View {
        NavigationStack {
            ComingPage(title: name, symbol: "globe")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", action: close) } }
        }
    }
}
