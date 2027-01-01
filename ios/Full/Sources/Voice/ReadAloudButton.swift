import BuzzKit
import SwiftUI

struct ReadAloudButton: View {
    let hub: Hub
    let message: Message

    var body: some View {
        let reader = hub.reader
        let playing = reader.reading == message.id
        if playing || (hub.dictation.offer?.tts == true && !message.text.isEmpty) {
            Menu {
                Button(playing ? "Stop reading" : "Read aloud", systemImage: playing ? "stop.fill" : "speaker.wave.2") {
                    if playing {
                        if reader.reading == message.id { reader.stop() }
                    } else {
                        hub.readAloud(message, on: Speaker())
                    }
                }
            } label: {
                Label(playing ? "Reading aloud" : "Message audio", systemImage: playing ? "speaker.wave.2.fill" : "speaker.wave.2")
                    .labelStyle(.iconOnly)
            }
            .disabled(hub.dictation.current != nil)
            .accessibilityIdentifier("listen-\(message.id)")
            if let problem = reader.problem, problem.id == message.id {
                Text(problem.text).font(.caption)
            }
        }
    }
}
