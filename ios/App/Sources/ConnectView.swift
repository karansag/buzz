import SwiftUI

struct ConnectView: View {
    let previous: String
    let connect: (String) async throws -> Void
    @State private var address: String
    @State private var checking = false
    @State private var error: String?
    @Environment(\.dismiss) private var dismiss

    init(previous: String = "", connect: @escaping (String) async throws -> Void) {
        self.previous = previous
        self.connect = connect
        _address = State(initialValue: previous)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    Bee().scaleEffect(1.6).frame(width: 70, height: 65)
                    Text(previous.isEmpty ? "Connect to Buzz" : "Change hub")
                        .font(.largeTitle.bold())
                        .accessibilityIdentifier("sample-connect")
                    Text("Turn on Tailscale and enter the same HTTPS address you use to open Buzz in Safari.")
                        .foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Hub address").font(.headline)
                        TextField("https://", text: $address)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .submitLabel(.go)
                            .padding(14)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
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
                    .controlSize(.large)
                    .disabled(checking || address.isEmpty)
                    if !previous.isEmpty {
                        Text("Drafts and pending messages stay with their original hub.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .padding(24)
                .frame(maxWidth: 520)
            }
            .interactiveDismissDisabled(checking)
            .toolbar {
                if !previous.isEmpty {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }.disabled(checking)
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
