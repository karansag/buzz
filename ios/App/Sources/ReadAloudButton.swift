import BuzzKit
import SwiftUI

/// Shared by the message menu in Lite and the speaker menu in Full.
struct ReadAloudAction: View {
    let hub: Hub
    let message: Message

    var playing: Bool { hub.reader.reading == message.id }
    var available: Bool { playing || (hub.dictation.offer?.tts == true && !message.text.isEmpty) }

    var body: some View {
        if available {
            let stop = playing
            Button(stop ? "Stop reading" : "Read aloud", systemImage: stop ? "stop.fill" : "speaker.wave.2") {
                if stop {
                    if playing { hub.reader.stop() }
                } else {
                    hub.readAloud(message, on: Speaker())
                }
            }
            .disabled(hub.dictation.current != nil)
        }
    }
}

struct ReadAloudButton: View {
    let hub: Hub
    let message: Message

    var body: some View {
        let action = ReadAloudAction(hub: hub, message: message)
        if action.available {
            Menu {
                action
            } label: {
                Label(action.playing ? "Reading aloud" : "Message audio", systemImage: action.playing ? "speaker.wave.2.fill" : "speaker.wave.2")
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
            }
            .disabled(hub.dictation.current != nil)
            .accessibilityIdentifier("listen-\(message.id)")
            if let problem = hub.reader.problem, problem.id == message.id {
                Text(problem.text).font(.caption)
            }
        }
    }
}
