import Foundation
import Testing
@testable import BuzzKit

@MainActor @Test func lowDataUsesOneSnapshotAndManualUpdates() async {
    let fake = Fake()
    fake.on("/api/state") { _ in state() }
    fake.on("/api/peek/stoat") { _ in .json(["text": "first"]) }
    let hub = hub(fake, .fast), screen = hub.screen(of: "stoat")
    hub.lowData = true
    hub.start()
    screen.open()
    await eventually { screen.text?.plain == "first" && hub.connection == .live }
    try? await Task.sleep(for: .milliseconds(100))
    #expect(fake.requests("/api/peek").count == 1)
    #expect(fake.requests("/api/state").count == 1)
    fake.on("/api/peek/stoat") { _ in .json(["text": "second"]) }
    await screen.refresh()
    #expect(screen.text?.plain == "second")
    hub.lowData = false
    await eventually { fake.requests("/api/peek").count >= 4 }
    screen.close()
    await hub.pause()
    let count = fake.requests("/api/peek").count
    await screen.refresh()
    #expect(fake.requests("/api/peek").count == count)
}
