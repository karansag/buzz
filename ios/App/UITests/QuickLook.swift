import UIKit
import XCTest

/// Apple's viewer for a file, for the tests of both apps.
extension XCTestCase {
    /// Its button has another name in other versions.
    @MainActor private func closeButton(_ app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN {'Done', 'Close'} OR (identifier BEGINSWITH 'QL' AND identifier CONTAINS 'Done')")).firstMatch
    }

    /// The sky of the invented picture is on the screen. The buttons come
    /// first, over an empty page, so they alone say nothing.
    @MainActor func quickLookShowsPicture(_ app: XCUIApplication) -> Bool {
        guard closeButton(app).waitForExistence(timeout: 20) else { return explain(app) }
        for second in 0..<30 {
            if let screen = XCUIScreen.main.screenshot().image.cgImage, hasSky(screen) {
                print("Quick Look: the picture is there after \(second) looks")
                pause() // it may still grow to its place
                return true
            }
            pause()
        }
        return explain(app)
    }

    @MainActor func quickLookShows(_ text: String, in app: XCUIApplication) -> Bool {
        guard closeButton(app).waitForExistence(timeout: 20) else { return explain(app) }
        let words = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", text, text)).firstMatch
        return words.waitForExistence(timeout: 30) || explain(app)
    }

    @MainActor func closeQuickLook(_ app: XCUIApplication) {
        let button = closeButton(app)
        button.tap()
        XCTAssertTrue(button.waitForNonExistence(timeout: 12), "Quick Look did not close")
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
