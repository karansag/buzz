import BuzzKit
import CoreText
import SwiftMath
import SwiftUI
import UIKit

/// Pictures of formulas. `Markdown.Formula.drawable` keeps out what could harm
/// the library; the rest of its limits are here.
actor Formulas {
    static let shared = Formulas()
    /// The formula's letters are smaller than the text's at the same size.
    static let toText: CGFloat = 1.2

    struct Key: Hashable, Sendable {
        let formula: Markdown.Formula
        let size: CGFloat
        /// Only for a formula with its own colours. All others take the text's.
        let color: UIColor?

        init(_ formula: Markdown.Formula, size: CGFloat, color: UIColor) {
            self.formula = formula
            self.size = size
            self.color = formula.tex.contains("color") ? color : nil
        }
    }

    /// A finished CGImage never changes, so each thread may read it.
    struct Picture: @unchecked Sendable {
        let image: CGImage
        let scale: CGFloat
        let width: CGFloat
        /// From the lower edge up to the line that the text stands on.
        let baseline: CGFloat
        let takesColor: Bool

        /// VoiceOver reads how the formula was written.
        func view(_ label: String) -> Image {
            Image(image, scale: scale, label: Text(label)).renderingMode(takesColor ? .template : .original)
        }
    }

    /// A formula that cannot be drawn is kept, too, so that it is tried once.
    private final class Box: Sendable {
        let picture: Picture?
        init(_ picture: Picture?) { self.picture = picture }
    }
    /// NSCache may be used from every thread.
    nonisolated(unsafe) private static let done: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 500
        cache.totalCostLimit = 48 << 20
        return cache
    }()
    private var last: Task<Void, Never>?

    /// A finished picture. Nil: not drawn yet, or it cannot be drawn.
    nonisolated static func known(_ key: Key) -> Picture? { done.object(forKey: key.name)?.picture }

    func picture(_ key: Key) async -> Picture? {
        if let box = Self.done.object(forKey: key.name) { return box.picture }
        // One after the other: the library's store of fonts has no lock.
        let before = last
        let job = Task {
            await before?.value
            // Nobody waits for it any more.
            guard !Task.isCancelled else { return }
            guard Self.done.object(forKey: key.name) == nil else { return }
            let picture = await Self.onItsOwnThread { Self.draw(key) }
            Self.done.setObject(Box(picture), forKey: key.name, cost: picture.map { $0.image.bytesPerRow * $0.image.height } ?? 0)
        }
        last = job
        await withTaskCancellationHandler { await job.value } onCancel: { job.cancel() }
        return Self.done.object(forKey: key.name)?.picture
    }

    /// The library calls itself for each level of a formula. The small stack of
    /// a usual background thread is too short for a deep one.
    private static func onItsOwnThread(_ work: @escaping @Sendable () -> Picture?) async -> Picture? {
        await withCheckedContinuation { done in
            let thread = Thread { done.resume(returning: work()) }
            thread.stackSize = 8 << 20
            thread.qualityOfService = .userInitiated
            thread.start()
        }
    }

    private static let mostPixels: CGFloat = 4_000_000
    /// For the graphics chip.
    private static let longestSide: CGFloat = 16_000
    /// The library draws no sign below 6 points. A smaller trial would count
    /// its roots and raised signs as too large.
    private static let trialSize: CGFloat = 6

    private nonisolated static func draw(_ key: Key) -> Picture? {
        guard let tex = key.formula.drawable, hasSigns(for: tex), key.size.isFinite, key.size > 0 else { return nil }
        // The library makes its picture without a look at the size, so a tiny one comes first.
        guard let trial = make(key, tex, trialSize) else { return nil }
        let times = key.size / trialSize, width = trial.image.size.width * times, height = trial.image.size.height * times
        guard width.isFinite, height.isFinite, width > 0, height > 0,
              // A point has at most 3 pixels each way.
              width * height * 9 <= mostPixels, max(width, height) * 3 <= longestSide else { return nil }
        guard let (image, layout, edge) = make(key, tex, key.size), let pixels = image.cgImage else { return nil }
        // As the library places it: in the middle, and never lower than half a letter.
        // Its numbers leave out some ink, such as the 3 of a third root.
        let inside = image.size.height - 2 * edge, drawn = max(layout.ascent + layout.descent, key.size / 2)
        let baseline = (inside - drawn) / 2 + layout.descent + edge
        // Without the room around it, which would push the lines of a text apart.
        guard let rows = inkRows(pixels),
              let cut = pixels.cropping(to: CGRect(x: 0, y: rows.lowerBound, width: pixels.width, height: rows.count)) else { return nil }
        return Picture(image: cut, scale: image.scale, width: image.size.width,
                       baseline: baseline - CGFloat(pixels.height - rows.upperBound) / image.scale, takesColor: key.color == nil)
    }

    /// The rows from the first to the last that are not empty, from the top.
    private nonisolated static func inkRows(_ image: CGImage) -> Range<Int>? {
        let (width, height) = (image.width, image.height)
        guard let canvas = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                     space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue) else { return nil }
        canvas.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let data = canvas.data else { return nil }
        let bytes = UnsafeRawBufferPointer(start: data, count: width * height)
        func hasInk(_ row: Int) -> Bool { bytes[(row * width)..<((row + 1) * width)].contains { $0 != 0 } }
        guard let first = (0..<height).first(where: hasInk), let last = (0..<height).last(where: hasInk) else { return nil }
        return first..<(last + 1)
    }

    private nonisolated static func make(_ key: Key, _ tex: String, _ size: CGFloat) -> (image: UIImage, layout: MathImage.LayoutInfo, edge: CGFloat)? {
        var math = MathImage(latex: tex, fontSize: size, textColor: key.color ?? .black, labelMode: key.formula.display ? .display : .text, textAlignment: .left)
        // Room for a slanted letter, and for a low sign that the library moves down.
        let edge = size / 2
        math.contentInsets = UIEdgeInsets(top: edge, left: 1, bottom: edge, right: 1)
        let (error, image, layout) = math.asImage()
        guard error == nil, let image, let layout, layout.ascent.isFinite, layout.descent.isFinite,
              layout.ascent + layout.descent > 0, image.size.width > 2 else { return nil }
        return (image, layout, edge)
    }

    /// A sign that the font does not have would be missing without a word.
    private nonisolated static func hasSigns(for tex: String) -> Bool {
        let signs = Array(tex.filter { !$0.isASCII && !$0.isWhitespace }.utf16)
        guard !signs.isEmpty else { return true }
        var glyphs = [CGGlyph](repeating: 0, count: signs.count)
        return CTFontGetGlyphsForCharacters(MathFont.latinModernFont.ctFont(withSize: 12), signs, &glyphs, signs.count)
    }
}

extension Formulas.Key {
    fileprivate var name: NSString {
        "\(size) \(formula.display) \(color.map { "\($0)" } ?? "") \(formula.tex)" as NSString
    }
}
