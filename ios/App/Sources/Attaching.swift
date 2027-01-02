import BuzzKit
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// A text field with its files above it, and the button to add more.
struct WithFiles<Content: View>: View {
    let hub: Hub
    let destination: Destination
    @ViewBuilder let content: Content
    @State private var work = AttachWork()
    @State private var isOver = false
    @Environment(\.buzz) private var palette

    var body: some View {
        let files = hub.drafts[destination].attached, isAdding = hub.drafts.adding[destination] != nil
        VStack(alignment: .leading, spacing: 4) {
            if let problem = work.problem { Notice(message: problem) }
            if !files.isEmpty || isAdding {
                HStack {
                    WaitingFiles(hub: hub, files: files) { hub.detach($0, from: destination) }
                    if isAdding {
                        ProgressView().accessibilityLabel("Adding files")
                        Button("Stop adding files", systemImage: "xmark.circle.fill") { work.giveUp(hub, destination) }
                            .labelStyle(.iconOnly).foregroundStyle(palette.textDim)
                            .frame(width: 44, height: 44).contentShape(.rect)
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("stop-adding")
                    }
                }
            }
            Group { content }.environment(\.attachPlace, AttachPlace(hub: hub, destination: destination, work: work))
        }
        .overlay {
            if isOver { RoundedRectangle(cornerRadius: 12).strokeBorder(palette.accent, style: StrokeStyle(lineWidth: 2, dash: [6])).allowsHitTesting(false) }
        }
        .onDrop(of: [.item], isTargeted: $isOver) { work.take($0, hub, destination) }
        .onChange(of: destination) { work.problem = nil }
    }
}

struct AttachPlace: Equatable {
    let hub: Hub
    let destination: Destination
    let work: AttachWork

    static func == (a: Self, b: Self) -> Bool { a.hub === b.hub && a.destination == b.destination && a.work === b.work }
}

struct AttachButton: View {
    let place: AttachPlace
    private var hub: Hub { place.hub }
    private var destination: Destination { place.destination }
    private var work: AttachWork { place.work }
    @State private var picksPhotos = false
    @State private var picksFiles = false
    @State private var takesPhoto = false
    @State private var photos: [PhotosPickerItem] = []

    var body: some View {
        Menu {
            Button("Photos", systemImage: "photo.on.rectangle") { picksPhotos = true }
            if UIImagePickerController.isSourceTypeAvailable(.camera) { Button("Camera", systemImage: "camera") { takesPhoto = true } }
            Button { picksFiles = true } label: {
                Label("Files", systemImage: "folder")
                // A picture from the photo library loses its place; this does not.
                Text("Sent as they are, with all they contain")
            }
            Button("Paste picture", systemImage: "doc.on.clipboard") {
                let clipboard = UIPasteboard.general
                if !clipboard.hasImages || !work.take(clipboard.itemProviders, hub, destination) { work.problem = "There is no picture on the clipboard." }
            }
        } label: {
            Image(systemName: "plus").font(.system(size: 20, weight: .medium)).frame(width: 36, height: 44).contentShape(.rect)
        }
        .accessibilityLabel("Attach")
        .accessibilityIdentifier("attach")
        .photosPicker(isPresented: $picksPhotos, selection: $photos, maxSelectionCount: AttachedFile.mostFiles, matching: .images)
        .fileImporter(isPresented: $picksFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let places): for place in places { work.add(file: place, hub, destination) }
            case .failure(let error): work.problem = error.localizedDescription
            }
        }
        .fullScreenCover(isPresented: $takesPhoto) {
            Camera { image in work.add(image, hub, destination) }.ignoresSafeArea()
        }
        .onChange(of: photos) { _, picked in
            guard !picked.isEmpty else { return }
            photos = []
            for photo in picked { work.add(photo, hub, destination) }
        }
    }
}

/// Files on their way into a draft.
@MainActor @Observable final class AttachWork {
    var problem: String?
    /// One after the other: the order stays, and only one big picture is open.
    @ObservationIgnored private var last: [Destination: Task<Void, Never>] = [:]

    private func run(_ hub: Hub, _ destination: Destination, _ load: @escaping @MainActor () async throws -> Loaded) {
        problem = nil
        // Nothing waits behind a file that was given up.
        let before = hub.drafts.adding[destination] == nil ? nil : last[destination]
        let mark = hub.drafts.startAdding(to: destination)
        last[destination] = Task {
            await before?.value
            defer { hub.drafts.endAdding(mark, to: destination) }
            guard hub.drafts.isAdding(mark, to: destination) else { return }
            do {
                let file = try await load()
                try await hub.attach(file.data, name: file.name, to: destination, mark: mark)
            } catch { if hub.drafts.isAdding(mark, to: destination) { problem = "Not added. " + error.localizedDescription } }
        }
    }

    func giveUp(_ hub: Hub, _ destination: Destination) {
        hub.drafts.giveUpAdding(to: destination)
        last.removeValue(forKey: destination)?.cancel()
        problem = nil
    }

    func add(_ photo: PhotosPickerItem, _ hub: Hub, _ destination: Destination) {
        run(hub, destination) {
            guard let data = try await photo.loadTransferable(type: Data.self) else { throw Loaded.Problem.unreadable }
            return try await Loaded.picture(data)
        }
    }

    func add(_ image: UIImage, _ hub: Hub, _ destination: Destination) {
        run(hub, destination) {
            try await Loaded.picture(image)
        }
    }

    func add(file place: URL, _ hub: Hub, _ destination: Destination) {
        run(hub, destination) {
            let opened = place.startAccessingSecurityScopedResource()
            defer { if opened { place.stopAccessingSecurityScopedResource() } }
            return try await Loaded.file(place)
        }
    }

    /// What was dropped or pasted. Text without a file is not for us.
    func take(_ items: [NSItemProvider], _ hub: Hub, _ destination: Destination) -> Bool {
        let files = items.filter { $0.suggestedName != nil || !$0.canLoadObject(ofClass: NSString.self) }
        let free = AttachedFile.mostFiles - hub.drafts[destination].attached.count - (hub.drafts.adding[destination]?.count ?? 0)
        for item in files.prefix(max(0, free)) {
            let isPicture = item.hasItemConformingToTypeIdentifier(UTType.image.identifier)
            let (answers, answer) = AsyncThrowingStream.makeStream(of: URL.self)
            // iOS wants the start now, and takes its file away after this call.
            // So each gets a copy, and they are read one after the other.
            _ = item.loadFileRepresentation(for: isPicture ? .image : .item) { place, _, error in
                do {
                    guard let place else { throw error ?? Loaded.Problem.unreadable }
                    let folder = FileManager.default.temporaryDirectory.appending(path: "Dropped-" + UUID().uuidString, directoryHint: .isDirectory)
                    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    let copy = folder.appending(path: place.lastPathComponent)
                    try FileManager.default.copyItem(at: place, to: copy)
                    answer.yield(copy)
                    answer.finish()
                } catch { answer.finish(throwing: error) }
            }
            run(hub, destination) {
                for try await copy in answers {
                    defer { try? FileManager.default.removeItem(at: copy.deletingLastPathComponent()) }
                    guard isPicture else { return try await Loaded.file(copy) }
                    return try await Loaded.picture(try await Loaded.file(copy, limit: Loaded.mostToShrink).data)
                }
                throw Loaded.Problem.unreadable
            }
        }
        if files.count > max(0, free) { problem = AttachProblem.tooMany.localizedDescription }
        return !files.isEmpty
    }
}

/// The bytes of a file before it goes into a draft.
struct Loaded: Sendable {
    var data: Data
    var name: String

    enum Problem: LocalizedError {
        case unreadable
        var errorDescription: String? { "This device could not read it." }
    }

    /// A picture may be larger: it is made smaller.
    static let mostToShrink = 200 * 1024 * 1024

    @concurrent static func file(_ place: URL, limit: Int = AttachedFile.mostBytes) async throws -> Loaded {
        let name = place.lastPathComponent
        // Before all of it is in memory.
        if let size = try place.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > limit { throw AttachProblem.tooLarge(name) }
        return Loaded(data: try Data(contentsOf: place), name: name)
    }

    /// Drawn anew, without the place, the camera and everything else a photo
    /// carries along, and in a form that the hub shows. A GIF stays as it is,
    /// because it may move.
    @concurrent static func picture(_ data: Data) async throws -> Loaded {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let type = CGImageSourceGetType(source) as String? else { throw Problem.unreadable }
        if type == UTType.gif.identifier { return Loaded(data: data, name: "Photo.gif") }
        let isPNG = type == UTType.png.identifier
        guard let size = Picture.pixels(source), size.width > 0, size.height > 0 else { throw Problem.unreadable }
        let area = Double(size.width) * Double(size.height), longest = max(size.width, size.height)
        let full = area <= Picture.mostDrawn ? longest : Int(Double(longest) * (Picture.mostDrawn / area).squareRoot())
        for (side, asPNG) in [(full, isPNG), (full, false), (4096, false), (2048, false)] where side <= full {
            guard let image = Picture.draw(source, side: side, most: Picture.mostOfOwner) else { throw Problem.unreadable }
            let result = NSMutableData()
            guard let target = CGImageDestinationCreateWithData(result, (asPNG ? UTType.png : .jpeg).identifier as CFString, 1, nil) else { throw Problem.unreadable }
            CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
            guard CGImageDestinationFinalize(target) else { throw Problem.unreadable }
            if result.length <= AttachedFile.mostBytes { return Loaded(data: result as Data, name: asPNG ? "Photo.png" : "Photo.jpg") }
        }
        throw AttachProblem.tooLarge("The picture")
    }

    /// From the camera.
    @concurrent static func picture(_ image: UIImage) async throws -> Loaded {
        guard let data = image.jpegData(compressionQuality: 0.95) else { throw Problem.unreadable }
        return try await picture(data)
    }
}

/// Reading pictures without opening more pixels than needed.
enum Picture {
    /// The hub makes no preview above this, and sends the picture itself.
    static let mostOfHub = 30_000_000.0
    static let mostOfOwner = 100_000_000.0
    /// A new picture is never larger, whatever it is made from.
    static let mostDrawn = 50_000_000.0

    static func pixels(_ source: CGImageSource) -> (width: Int, height: Int)? {
        guard let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = facts[kCGImagePropertyPixelWidth] as? Int, let height = facts[kCGImagePropertyPixelHeight] as? Int else { return nil }
        return (width, height)
    }

    static func draw(_ source: CGImageSource, side: Int, most: Double) -> CGImage? {
        // A small file can claim billions of them.
        guard let size = pixels(source), size.width > 0, size.height > 0, Double(size.width) * Double(size.height) <= most else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: side,
        ] as CFDictionary)
    }

    @concurrent static func small(_ data: Data, most: Double = mostOfHub) async -> CGImage? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { draw($0, side: 720, most: most) }
    }
}

/// Apple's own camera screen. It asks for the permission by itself.
private struct Camera: UIViewControllerRepresentable {
    let taken: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(taken: taken, close: { dismiss() }) }

    @MainActor final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let taken: (UIImage) -> Void, close: () -> Void

        init(taken: @escaping (UIImage) -> Void, close: @escaping () -> Void) {
            self.taken = taken
            self.close = close
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { taken(image) }
            close()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { close() }
    }
}
