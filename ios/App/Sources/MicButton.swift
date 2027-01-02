import BuzzKit
import SwiftUI
import UIKit

/// Tap, speak, tap again. The words come into the draft; nothing is sent. Send
/// does both: it ends the recording, and the message goes out with its words.
struct MicButton: View {
    let dictation: Dictation
    let destination: Destination
    /// Those a comment's field shows.
    var readers: CommentReaders? = nil
    @Environment(\.buzz) private var palette

    var body: some View {
        let recording = dictation.isRecording(for: destination), began = dictation.current?.began
        Button {
            if recording { dictation.stop() } else { Task { await dictation.start(for: destination, showing: readers) } }
        } label: {
            Group {
                if recording, let began {
                    HStack(spacing: 4) {
                        Image(systemName: "stop.circle.fill").font(.system(size: 30))
                        Text(began, style: .timer).font(.system(.caption, design: .monospaced)).fixedSize()
                    }
                    .foregroundStyle(palette.danger)
                } else if recording || dictation.isBusy(for: destination) {
                    ProgressView()
                } else {
                    Image(systemName: "mic").font(.system(size: 22))
                }
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.borderless)
        .disabled(recording ? began == nil : dictation.isBusy(for: destination))
        .accessibilityLabel(recording ? "Stop dictation" : dictation.isBusy(for: destination) ? "Writing down what you said" : "Dictate")
        .accessibilityIdentifier("dictate")
        .task { await dictation.look() }
        .onDisappear { dictation.leave(destination) }
    }
}

/// Above the field: why the microphone did not start, and recordings that have
/// no words yet.
struct DictationNotes: View {
    let dictation: Dictation
    let destination: Destination
    @Environment(\.openURL) private var openURL
    @Environment(\.buzz) private var palette
    @State private var deleting: Recording?

    var body: some View {
        if let problem = dictation.problem, problem.destination == destination {
            VStack(alignment: .leading, spacing: 4) {
                Label(problem.why.localizedDescription, systemImage: "mic.slash").fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 16) {
                    if problem.why == .denied, let settings = URL(string: UIApplication.openSettingsURLString) {
                        Button("Open Settings") { openURL(settings) }
                    }
                    Button("OK") { dictation.dismissProblem() }
                }
                .frame(minHeight: 44)
            }
            .font(.footnote)
            .buttonStyle(.borderless)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("dictation-problem")
        }
        ForEach(dictation.failed(for: destination)) { recording in
            VStack(alignment: .leading, spacing: 4) {
                Label {
                    Text("Recording of \(recording.date, format: .dateTime.hour().minute()), not written down yet: \(recording.problem ?? "")")
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "waveform")
                }
                if dictation.reader.failedRecording == recording.id {
                    Text("Could not play this recording.").foregroundStyle(palette.danger)
                }
                if recording.goesOn { Text("Buzz tries again by itself.").foregroundStyle(palette.textDim) }
                HStack(spacing: 16) {
                    let playing = dictation.reader.recording == recording.id
                    Button(playing ? "Stop" : "Play") {
                        if playing { dictation.reader.stop() }
                        else { dictation.play(recording, on: Speaker()) }
                    }
                    .disabled(dictation.current != nil)
                    .accessibilityLabel(playing ? "Stop recording playback" : "Play recording")
                    Button("Try again") { dictation.tryAgain(recording) }
                    Button("Delete…", role: .destructive) { deleting = recording }
                }
                .frame(minHeight: 44)
            }
            .onDisappear {
                if dictation.reader.recording == recording.id { dictation.reader.stop() }
            }
            .font(.footnote)
            .buttonStyle(.borderless)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("recording")
            .confirmationDialog(
                "Delete this recording?", isPresented: Binding(get: { deleting?.id == recording.id }, set: { if !$0 { deleting = nil } }),
                titleVisibility: .visible
            ) {
                Button("Delete recording", role: .destructive) { dictation.delete(recording) }
            } message: {
                Text("What you said is not written down yet.")
            }
        }
    }
}
