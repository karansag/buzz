import Foundation
import Testing
@testable import BuzzKit

/// A microphone that hears the same words each time: "Count the dusk visits",
/// spoken by a machine, as the app records it.
@MainActor final class SavedSound: SoundRecorder {
    nonisolated static let sound = Data(base64Encoded: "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")!

    var problem: RecorderProblem?
    var sound = SavedSound.sound
    /// The phone asks the owner first.
    var asks: AsyncStream<Void>?
    private(set) var isOpen = false
    private(set) var file: URL?
    private(set) var ended: (@MainActor () -> Void)?

    func start(_ file: URL, ended: @escaping @MainActor () -> Void) async throws(RecorderProblem) {
        if let asks { for await _ in asks { break } }
        if let problem { throw problem }
        (self.file, self.ended, isOpen) = (file, ended, true)
        try! sound.write(to: file)
    }

    func stop() { isOpen = false }
}
