import AVFAudio
import BuzzKit
import SwiftUI
import UIKit

/// Play one response from the hub in memory. A phone call ends the read.
@MainActor final class Speaker: NSObject, SpeechOutput, AVAudioPlayerDelegate {
    private var player: AVAudioPlayer?
    private var waiting: CheckedContinuation<Void, any Error>?
    private var calls: Task<Void, Never>?
    private var active = false

    func play(_ audio: Data) async throws {
        let next = try AVAudioPlayer(data: audio)
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
        active = true
        UIApplication.shared.isIdleTimerDisabled = true
        next.delegate = self
        player = next
        calls = Task { [weak self] in
            let notes = NotificationCenter.default.notifications(named: AVAudioSession.interruptionNotification)
                .map { $0.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt }
            for await kind in notes where kind == AVAudioSession.InterruptionType.began.rawValue {
                self?.stop()
            }
        }
        try await withCheckedThrowingContinuation { continuation in
            waiting = continuation
            if !next.play() { finish(ok: false) }
        }
    }

    func stop() {
        waiting?.resume(throwing: CancellationError())
        waiting = nil
        finish(ok: false)
        if active {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            active = false
            UIApplication.shared.isIdleTimerDisabled = false
        }
    }

    private enum PlaybackError: Error { case failed }

    private func finish(ok: Bool) {
        calls?.cancel()
        calls = nil
        player?.delegate = nil
        player?.stop()
        player = nil
        if ok { waiting?.resume() } else { waiting?.resume(throwing: PlaybackError.failed) }
        waiting = nil
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        ended(ObjectIdentifier(player), ok: flag)
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        ended(ObjectIdentifier(player), ok: false)
    }

    private nonisolated func ended(_ id: ObjectIdentifier, ok: Bool) {
        Task { @MainActor in
            if player.map(ObjectIdentifier.init) == id { finish(ok: ok) }
        }
    }
}

#if DEBUG

/// The simulator checks that the end of one part actually starts the next.
struct PlaybackSample: View {
    @State private var status = "Playing"

    var body: some View {
        Text(status).task {
            let player = Speaker()
            defer { player.stop() }
            do {
                for _ in 0..<2 { try await player.play(Self.silence) }
                status = "Both parts finished"
            } catch { status = "Playback failed" }
        }
    }

    /// A tenth of a second of silent mono PCM, 8000 Hz, 8 bits, WAV.
    private static let silence: Data = {
        var wave = Data("RIFF".utf8)
        wave.append(contentsOf: [0x44, 3, 0, 0])
        wave.append(Data("WAVEfmt ".utf8))
        wave.append(contentsOf: [16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0])
        wave.append(Data("data".utf8))
        wave.append(contentsOf: [32, 3, 0, 0])
        wave.append(Data(repeating: 128, count: 800))
        return wave
    }()
}
#endif
