import SwiftUI

/// What others made, and their terms.
private struct LicensesView: View {
    @Environment(\.buzz) private var palette

    private static let parts: [String] = {
        let text = Bundle.main.url(forResource: "Licenses", withExtension: "txt").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        return text.components(separatedBy: "\n\n" + String(repeating: "-", count: 30) + "\n\n")
    }()

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 32) {
                ForEach(Self.parts, id: \.self) { Text($0).font(.caption) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(24)
        }
        .buzzTitle("Licences")
        .buzzPage(palette)
    }
}

struct ConnectView<Settings: View>: View {
    @Environment(\.buzz) private var palette
    let previous: String
    let settings: Settings
    let connect: (String) async throws -> Void
    @State private var address: String
    @State private var checking = false
    @State private var error: String?
    @Environment(\.dismiss) private var dismiss

    init(previous: String = "", @ViewBuilder settings: () -> Settings = { EmptyView() }, connect: @escaping (String) async throws -> Void) {
        self.previous = previous
        self.settings = settings()
        self.connect = connect
        _address = State(initialValue: previous)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !previous.isEmpty { ThemePicker() }
                    Text("Use your Buzz HTTPS address with Tailscale on.")
                        .foregroundStyle(palette.textDim)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Hub address").font(.headline).accessibilityIdentifier("sample-connect")
                        TextField("https://", text: $address)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .accessibilityIdentifier("hub-address")
                            .submitLabel(.go)
                            .padding(14)
                            .inputSurface(palette, radius: 10)
                            .disabled(checking)
                            .onSubmit(check)
                    }
                    if let error { Notice(message: error) }
                    Button(action: check) {
                        HStack {
                            if checking { ProgressView().tint(.white) }
                            Text(checking ? "Connecting…" : "Connect").bold()
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(palette.onAccent)
                    .controlSize(.large)
                    .disabled(checking || address.isEmpty)
                    if !previous.isEmpty {
                        Text("Drafts and pending messages stay with their original hub.")
                            .font(.footnote).foregroundStyle(palette.textDim)
                        settings
                        NavigationLink("Licences") { LicensesView() }.font(.footnote)
                    }
                }
                .padding(24)
                .frame(maxWidth: 520)
            }
            .frame(maxWidth: .infinity)
            .buzzTitle(previous.isEmpty ? "Connect to Buzz" : "Settings")
            .buzzPage(palette)
            .interactiveDismissDisabled(checking)
            .toolbar {
                if !previous.isEmpty {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") { dismiss() }.disabled(checking)
                    }
                }
            }
        }
    }

    private func check() {
        guard !checking, !address.isEmpty else { return }
        checking = true
        error = nil
        Task {
            defer { checking = false }
            do {
                try await connect(address.trimmingCharacters(in: .whitespacesAndNewlines))
                if !previous.isEmpty { dismiss() }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
