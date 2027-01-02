import BuzzKit
import QuickLook
import SwiftUI

/// The files that wait on this device, in a draft or in the outbox.
struct WaitingFiles: View {
    let hub: Hub
    let files: [AttachedFile]
    var remove: ((AttachedFile) -> Void)?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) { ForEach(files) { WaitingFile(hub: hub, file: $0, remove: remove) } }
        }
        .scrollIndicators(.hidden)
        .fixedSize(horizontal: false, vertical: true)
    }
}

private struct WaitingFile: View {
    let hub: Hub
    let file: AttachedFile
    let remove: ((AttachedFile) -> Void)?
    @State private var image: CGImage?
    @Environment(\.buzz) private var palette

    var body: some View {
        HStack(spacing: 4) {
            Group {
                if let image {
                    Image(decorative: image, scale: 1).resizable().scaledToFill().frame(width: 56, height: 56).clipped()
                } else {
                    Label(file.name, systemImage: file.isPicture ? "photo" : "doc")
                        .font(.footnote).lineLimit(2).frame(maxWidth: 160).padding(.leading, 10).frame(minHeight: 56)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(file.name), \(file.size.formatted(.byteCount(style: .file)))")
            .accessibilityIdentifier("waiting-\(file.name)")
            if let remove {
                Button("Remove \(file.name)", systemImage: "xmark.circle.fill") { remove(file) }
                    .labelStyle(.iconOnly).foregroundStyle(palette.textDim)
                    .frame(width: 44, height: 44).contentShape(.rect)
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("remove-\(file.name)")
            }
        }
        .background(palette.panel, in: RoundedRectangle(cornerRadius: 8))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .task(id: file.id) {
            guard file.isPicture, let data = await hub.data(of: file) else { return }
            image = await Picture.small(data, most: Picture.mostOfOwner)
        }
    }
}

/// The files of a message that the hub has. A tap opens one in Quick Look;
/// its page needs `opensFiles`.
struct HubFiles: View {
    let hub: Hub
    let names: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(names.map(HubFile.init)) { OneHubFile(hub: hub, file: $0) }
        }
    }
}

private struct OneHubFile: View {
    let hub: Hub
    let file: HubFile
    @AppStorage("lowData") private var low = false
    @Environment(\.buzz) private var palette
    @Environment(\.openFile) private var openFile
    @State private var image: CGImage?
    @State private var wanted = false
    @State private var isOpening = false
    @State private var problem: String?

    /// Pictures that were on the screen, so that scrolling back asks nothing.
    private static let seen = NSCache<NSString, CGImage>()
    private var known: CGImage? { image ?? Self.seen.object(forKey: file.id as NSString) }
    private var waits: Bool { file.isPicture && low && !wanted && known == nil }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button { if waits { wanted = true } else { open() } } label: { label }
                .buttonStyle(.plain)
                .disabled(isOpening)
                .accessibilityLabel(waits ? "Load picture" : file.isPicture ? "Picture" : file.label)
                .accessibilityIdentifier("file-\(file.label)")
            if let problem { Text(problem).font(.caption).foregroundStyle(palette.alert) }
        }
        .task(id: waits) {
            guard file.isPicture, !waits, known == nil else { return }
            do {
                let data = try await hub.data(of: file, small: true)
                guard let small = await Picture.small(data) else { problem = "No preview of this picture."; return }
                Self.seen.setObject(small, forKey: file.id as NSString)
                image = small
                problem = nil
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }

    @ViewBuilder private var label: some View {
        if let known {
            let shape = CGFloat(known.width) / CGFloat(max(1, known.height))
            Image(decorative: known, scale: 1).resizable()
                .aspectRatio(min(4, max(0.4, shape)), contentMode: .fit)
                .frame(maxWidth: 280, maxHeight: 200, alignment: .leading)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay { if isOpening { ProgressView() } }
                .background { Color.clear.accessibilityElement().accessibilityIdentifier("picture-shown") }
        } else {
            HStack(spacing: 8) {
                if isOpening || (file.isPicture && !waits && problem == nil) { ProgressView() } else {
                    Image(systemName: file.isPicture ? "photo" : "doc")
                }
                Text(waits ? "Load picture" : file.label).lineLimit(2)
            }
            .font(.callout).padding(.horizontal, 10).frame(minHeight: 44)
            .background(palette.well, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func open() {
        isOpening = true
        problem = nil
        Task {
            defer { isOpening = false }
            do {
                let data = try await hub.data(of: file)
                let folder = FileManager.default.temporaryDirectory.appending(path: "Seen-" + UUID().uuidString, directoryHint: .isDirectory)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let place = folder.appending(path: URL(filePath: file.fileName).lastPathComponent)
                try data.write(to: place)
                openFile(place)
            } catch { problem = error.localizedDescription }
        }
    }
}

/// Show a file, and delete this copy of it when it closes.
struct OpenFile {
    var show: (URL) -> Void = { _ in assertionFailure("This page needs opensFiles()") }
    func callAsFunction(_ file: URL) { show(file) }
}

extension EnvironmentValues {
    @Entry var openFile = OpenFile()
}

extension View {
    /// The files of its rows open from here. A row is made anew when a newer
    /// message comes, and would take the open file with it.
    func opensFiles() -> some View { modifier(OpensFiles()) }
}

private struct OpensFiles: ViewModifier {
    @State private var shown: URL?

    func body(content: Content) -> some View {
        content
            .environment(\.openFile, OpenFile { shown = $0 })
            .quickLookPreview($shown)
            .onChange(of: shown) { old, _ in if let old { try? FileManager.default.removeItem(at: old.deletingLastPathComponent()) } }
    }
}
