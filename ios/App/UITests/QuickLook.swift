import UIKit
import XCTest

/// For the tests of both apps: the distance of two rows, and Apple's viewer for a file.
extension XCTestCase {
    /// The hub has the text: its waiting row is gone, and nothing is between these two.
    @MainActor func checkNoGap(from upper: String, to lower: String, in app: XCUIApplication, line: UInt = #line) {
        let all = app.descendants(matching: .any)
        XCTAssertTrue(app.buttons["Discard from outbox"].firstMatch.waitForNonExistence(timeout: 12), line: line)
        var gap = CGFloat.nan
        for _ in 0..<8 {
            pause()
            gap = all[lower].firstMatch.frame.minY - all[upper].firstMatch.frame.maxY
            if 0...20 ~= gap { break }
        }
        print("GAP \(upper) to \(lower): \(gap)")
        XCTAssertTrue(0...20 ~= gap, "\(gap) points between \(upper) and \(lower)", line: line)
    }

    /// Its button has another name in other versions.
    @MainActor private func closeButton(_ app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN {'Done', 'Close'} OR (identifier BEGINSWITH 'QL' AND identifier CONTAINS 'Done')")).firstMatch
    }

    /// The chat, with its small copy of the picture, is covered.
    @MainActor private func coversChat(_ app: XCUIApplication) -> Bool {
        let field = app.descendants(matching: .any)["composer"].firstMatch
        return !field.exists || !field.isHittable
    }

    /// The sky of the invented picture is on the screen. iOS 26 shows the
    /// buttons first, over an empty page; iOS 27 shows the picture without them.
    @MainActor func quickLookShowsPicture(_ app: XCUIApplication) -> Bool {
        for second in 0..<40 {
            if let screen = XCUIScreen.main.screenshot().image.cgImage, hasSky(screen), coversChat(app) {
                print("Quick Look: the picture is there after \(second) looks")
                pause() // it may still grow to its place
                return true
            }
            pause()
        }
        return explain(app)
    }

    @MainActor func quickLookShows(_ text: String, in app: XCUIApplication) -> Bool {
        let words = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", text, text)).firstMatch
        return (words.waitForExistence(timeout: 40) && coversChat(app)) || explain(app)
    }

    /// As the owner would: a tap in the middle brings the buttons back.
    @MainActor func closeQuickLook(_ app: XCUIApplication) {
        let button = closeButton(app)
        if !button.waitForExistence(timeout: 3) || !button.isHittable {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        if !button.waitForExistence(timeout: 12) { _ = explain(app) }
        button.tap()
        for _ in 0..<12 where coversChat(app) { pause() }
        XCTAssertFalse(coversChat(app), "The chat is not back")
    }

    /// What is there instead. All of it is invented.
    @MainActor private func explain(_ app: XCUIApplication) -> Bool {
        print(app.debugDescription)
        return false
    }

    @MainActor private func pause() { RunLoop.current.run(until: .now + 1) }

    private func hasSky(_ screen: CGImage) -> Bool {
        let side = 48
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let drawn = pixels.withUnsafeMutableBytes { bytes in
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                let context = CGContext(data: bytes.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            context.draw(screen, in: CGRect(x: 0, y: 0, width: side, height: side))
            return true
        }
        guard drawn else { return false }
        let sky = [140, 191, 230]
        let count = stride(from: 0, to: pixels.count, by: 4).filter { start in
            (0..<3).allSatisfy { abs(Int(pixels[start + $0]) - sky[$0]) < 30 }
        }.count
        return count > 40
    }
}
