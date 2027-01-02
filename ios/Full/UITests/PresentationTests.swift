import XCTest

final class PresentationTests: XCTestCase {
    @MainActor func testMissingDismissCallback() async throws {
        let queued = Navigator(), normal = Navigator()
        for window in [queued, normal] {
            window.openWebsite("garden")
            window.showsWebsite = false
            window.showsSettings = true
            window.websiteDisappeared()
            XCTAssertFalse(window.showsSettings)
        }

        normal.websiteDismissed()
        XCTAssertTrue(normal.showsSettings)
        normal.showsSettings = false
        normal.openWebsite("second")
        normal.showsWebsite = false

        // Only the first window lost its dismissal callback. The cancelled
        // fallback in the other must not dismiss the next website.
        try await Task.sleep(for: .seconds(3))
        XCTAssertTrue(queued.showsSettings)
        XCTAssertEqual(normal.web, "second")
        normal.websiteDismissed()
        XCTAssertNil(normal.web)
    }
}
