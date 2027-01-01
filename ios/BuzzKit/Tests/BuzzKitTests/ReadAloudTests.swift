import Foundation
import Testing
@testable import BuzzKit

@MainActor private final class Speaker: SpeechOutput {
    var played: [Data] = []
    var interrupted = false
    func play(_ audio: Data) async throws {
        played.append(audio)
        if interrupted { throw CancellationError() }
    }
    func stop() {}
}

@MainActor struct ReadAloudTests {
    @Test func proseInOrderWithinTheHubsLimit() async {
        let fake = Fake(), speaker = Speaker()
        fake.on("/voice/speak") { _ in HubReply(status: 200, headers: ["content-type": "audio/mpeg"], body: Data([1])) }
        let hub = hub(fake)
        let body = """
        # Hello
        See [flowers](https://example.org/path) and **trees**.

        ~~~
        omit this
        ~~~

        🌲🌲🌲🌲🌲🌲🌲🌲🌲🌲🌲🌲🌲🌲
        """
        hub.reader.read(Message(id: 1, from: "Dusk", body), limit: 12, on: speaker)
        await eventually { hub.reader.reading == nil }
        let calls = fake.requests("/voice/speak")
        let text = calls.compactMap { $0.json["text"] as? String }
        #expect(calls.allSatisfy { $0.method == "POST" })
        #expect(text.allSatisfy { !$0.isEmpty && $0.unicodeScalars.count <= 12 })
        #expect(text.joined(separator: " ").hasPrefix("Hello. See flowers and trees. There’s a code block on screen."))
        #expect(text.joined().filter { $0 == "🌲" }.count == 14)
        #expect(speaker.played.count == calls.count)
        #expect(hub.reader.problem == nil)
    }

    @Test func stoppedOrReplacedAudioDoesNotStartLate() async {
        let fake = Fake(), speaker = Speaker()
        fake.on("/voice/speak") { _ in
            try? await Task.sleep(for: .seconds(10))
            return HubReply(status: 200, headers: ["content-type": "audio/mpeg"], body: Data([1]))
        }
        let hub = hub(fake)
        let message = Message(id: 6, from: "Breeze", "Word")
        hub.reader.read(message, limit: 5000, on: speaker)
        await eventually { fake.requests("/voice/speak").count == 1 }
        hub.reader.stop()
        fake.on("/voice/speak") { _ in HubReply(status: 429) }
        hub.reader.read(message, limit: 5000, on: speaker)
        await eventually { hub.reader.reading == nil }
        #expect(speaker.played.isEmpty)
        #expect(hub.reader.problem?.text.contains("busy") == true)
        #expect(fake.requests("/voice/speak").count == 2)
    }
}

@MainActor @Test func microphoneStopsAReadAndBlocksPlaybackUntilReleased() async {
    let fake = Fake(), folder = Folder(), speaker = Speaker()
    fake.on("/voice") { _ in .json(["stt": true, "tts": true, "max_text": 50]) }
    fake.on("/voice/speak") { _ in
        try? await Task.sleep(for: .seconds(10))
        return HubReply(status: 200, headers: ["content-type": "audio/mpeg"], body: Data([1]))
    }
    let hub = hub(fake, folder: folder.url), voice = hub.dictation
    voice.recorder = SavedSound()
    await voice.look()
    let message = Message(id: 1, from: "Breeze", "Morning")
    hub.readAloud(message, on: speaker)
    await eventually { fake.requests("/voice/speak").count == 1 }
    await voice.start(for: .agent("Breeze"))
    #expect(voice.current != nil)
    #expect(hub.reader.reading == nil)
    hub.readAloud(message, on: speaker)
    #expect(hub.reader.reading == nil)
    voice.stop()
    #expect(speaker.played.isEmpty)
    #expect(fake.requests("/voice/speak").count == 1)
}

@MainActor @Test func interruptionStopsTheNextPartWithoutShowingAnError() async {
    let fake = Fake(), speaker = Speaker()
    fake.on("/voice/speak") { _ in HubReply(status: 200, headers: ["content-type": "audio/mpeg"], body: Data([1])) }
    let hub = hub(fake)
    speaker.interrupted = true
    hub.reader.read(Message(id: 3, from: "Breeze", "One. Two."), limit: 4, on: speaker)
    await eventually { hub.reader.reading == nil }
    #expect(fake.requests("/voice/speak").count == 1)
    #expect(hub.reader.problem == nil)
}
