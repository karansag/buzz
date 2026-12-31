import XCTest

final class Screens: XCTestCase {
    @MainActor
    func testSampleScreens() throws {
        let app = XCUIApplication()
        for screen in ["connect", "agents", "waiting", "tasks", "chat", "thread", "screen"] {
            app.launchArguments = ["-buzz-sample", screen]
            app.launch()
            let anchor = app.descendants(matching: .any)["sample-\(screen)"]
            guard anchor.waitForExistence(timeout: 10) else {
                XCTFail("Missing sample-\(screen)")
                return
            }
            let picture = XCTAttachment(
                data: XCUIScreen.main.screenshot().pngRepresentation,
                uniformTypeIdentifier: "public.png"
            )
            picture.name = "buzz-\(screen)"
            picture.lifetime = .keepAlways
            add(picture)
            app.terminate()
        }
    }
}
