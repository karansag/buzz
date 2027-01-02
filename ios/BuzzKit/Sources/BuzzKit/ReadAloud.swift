import Foundation
import Observation

/// One output for all the hub's windows. Stop must also finish a pending play.
@MainActor public protocol SpeechOutput: AnyObject {
    func play(_ audio: Data) async throws
    func stop()
}

extension Hub {
    public var reader: MessageReader { dictation.reader }

    /// Dictation owns the voice offer and has first call on the audio session.
    public func readAloud(_ message: Message, on speaker: any SpeechOutput) {
        guard let offer = dictation.offer, offer.tts, dictation.current == nil else { return }
        reader.read(message, limit: offer.maxText, on: speaker)
    }
}

@MainActor @Observable public final class MessageReader {
    public private(set) var reading: Int?
    public private(set) var recording: String?
    public private(set) var failedRecording: String?
    public private(set) var problem: (id: Int, text: String)?
    @ObservationIgnored private let client: HubClient
    @ObservationIgnored private var work: Task<Void, Never>?
    @ObservationIgnored private var output: (any SpeechOutput)?

    init(_ client: HubClient) { self.client = client }

    public func stop() {
        work?.cancel()
        work = nil
        output?.stop()
        output = nil
        reading = nil
        recording = nil
        failedRecording = nil
        problem = nil
    }

    func play(_ id: String, file: URL, on speaker: any SpeechOutput) {
        stop()
        recording = id
        output = speaker
        work = Task {
            do {
                try Task.checkCancellation()
                try await speaker.play(Data(contentsOf: file))
            } catch is CancellationError {
                // Interrupted or stopped.
            } catch {
                if !Task.isCancelled { failedRecording = id }
            }
            finish()
        }
    }

    func read(_ message: Message, limit: Int, on speaker: any SpeechOutput) {
        stop()
        guard limit > 0 else { return }
        reading = message.id
        output = speaker
        work = Task {
            do {
                let parts = await client.speechParts(message.text, limit: limit)
                try Task.checkCancellation()
                if parts.isEmpty { problem = (message.id, "Nothing to read aloud.") }
                for part in parts {
                    let reply = try await client.ask("POST", "/voice/speak", ["text": part], timeout: 75)
                    try Task.checkCancellation()
                    if reply.status == 429 {
                        problem = (message.id, "The hub is busy. Try again in a moment.")
                        break
                    }
                    guard reply.status == 200, !reply.body.isEmpty,
                          reply.headers["content-type"]?.split(separator: ";").first?.lowercased() == "audio/mpeg"
                    else { throw HubError.notBuzz(status: reply.status) }
                    try await speaker.play(reply.body)
                    try Task.checkCancellation()
                }
            } catch is CancellationError {
                // A phone call or the microphone ended the read.
            } catch {
                if !Task.isCancelled { problem = (message.id, "Could not read the message. Try again.") }
            }
            finish()
        }
    }

    private func finish() {
        // The next tap may already have started another sound.
        guard !Task.isCancelled else { return }
        output?.stop()
        output = nil
        reading = nil
        recording = nil
        work = nil
    }
}

extension HubClient {
    /// Speak prose and link labels. Leave code blocks and tables on the screen.
    func speechParts(_ text: String, limit: Int) -> [String] {
        func words(_ block: Markdown.Block) -> String {
            switch block {
            case .heading(_, let runs), .paragraph(let runs):
                let phrase = runs.plain.replacing(/\b[Hh][Tt][Tt][Pp][Ss]?:\/\/\S+/, with: "link")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                guard let last = phrase.last else { return "" }
                return ".?!:;".contains(last) ? phrase : phrase + "."
            case .code: return "There’s a code block on screen."
            case .math: return "There’s a formula on screen."
            case .table(_, let rows, _): return "There’s a table on screen with \(rows.count) \(rows.count == 1 ? "row" : "rows")."
            case .quote(let blocks): return blocks.map(words).joined(separator: " ")
            case .list(let items, _): return items.flatMap { $0 }.map(words).joined(separator: " ")
            case .rule: return ""
            }
        }

        let spoken = Markdown(text).blocks.map(words).joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
        // Pydantic counts Unicode code points, not Swift Characters.
        guard limit > 0 else { return [] }
        var scalars = Array(spoken.unicodeScalars.prefix(20_001))
        if scalars.count > 20_000 {
            scalars.removeLast(41)
            scalars.append(contentsOf: " The rest is cut short.".unicodeScalars)
        }
        var rest = scalars[...], result: [String] = []
        while !rest.isEmpty {
            let size = result.isEmpty && rest.count > 1500 ? min(600, limit) : limit
            var end = rest.startIndex + min(size, rest.count)
            if end < rest.endIndex, let space = rest[...end].lastIndex(of: " ") {
                end = rest[...space].indices.last(where: { i in
                    rest[i] == " " && ".?!".unicodeScalars.contains(rest[i - 1])
                }) ?? space
            }
            result.append(String(String.UnicodeScalarView(rest[..<end])))
            rest = rest[end...].drop(while: { $0 == " " })
        }
        return result
    }
}
