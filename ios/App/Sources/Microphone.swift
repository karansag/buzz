import AVFAudio
import BuzzKit
import UIKit

/// The phone's microphone. iOS asks the owner at the first `start`.
@MainActor final class Microphone: NSObject, SoundRecorder {
    private var recorder: AVAudioRecorder?
    private var ended: (@MainActor () -> Void)?
    private var calls: Task<Void, Never>?

    func start(_ file: URL, ended: @escaping @MainActor () -> Void) async throws(RecorderProblem) {
        guard await AVAudioApplication.requestRecordPermission() else { throw .denied }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record)
            try session.setActive(true)
            let next = try AVAudioRecorder(url: file, settings: Dictation.soundSettings)
            next.delegate = self
            recorder = next
            guard next.record() else { throw RecorderProblem.failed }
        } catch {
            stop()
            throw .failed
        }
        self.ended = ended
        // Without a touch the phone would lock, and that ends the recording.
        UIApplication.shared.isIdleTimerDisabled = true
        calls = Task { [weak self] in
            let notes = NotificationCenter.default.notifications(named: AVAudioSession.interruptionNotification)
                .map { $0.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt }
            for await kind in notes where kind == AVAudioSession.InterruptionType.began.rawValue { self?.ended?() }
        }
    }

    func stop() {
        ended = nil
        calls?.cancel()
        calls = nil
        recorder?.delegate = nil
        recorder?.stop()
        recorder = nil
        UIApplication.shared.isIdleTimerDisabled = false
        // Music of another app goes on.
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

extension Microphone: AVAudioRecorderDelegate {
    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully: Bool) { stopped(ObjectIdentifier(recorder)) }
    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: (any Error)?) { stopped(ObjectIdentifier(recorder)) }

    private nonisolated func stopped(_ which: ObjectIdentifier) {
        Task { @MainActor in if recorder.map(ObjectIdentifier.init) == which { ended?() } }
    }
}
