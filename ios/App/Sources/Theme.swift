import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB, red: Double(hex >> 16) / 255, green: Double((hex >> 8) & 255) / 255,
            blue: Double(hex & 255) / 255)
    }
}

extension EnvironmentValues {
    @Entry var buzz = BuzzTheme.all[0]
}

extension BuzzTheme {
    static func chosen(_ key: String) -> Self {
        all.first { $0.id == key } ?? all[0]
    }

    static func wing(_ machine: String) -> Color {
        // machines.js hashes the Unicode code points with FNV-1a.
        let name = machine.isEmpty ? "Unknown machine" : machine
        let hash = name.unicodeScalars.reduce(UInt32(2_166_136_261)) { ($0 ^ $1.value) &* 16_777_619 }
        return wings[Int(hash) % wings.count]
    }
}

extension View {
    func buzzTheme(_ palette: BuzzTheme) -> some View {
        environment(\.buzz, palette)
            .tint(palette.accent)
            .foregroundStyle(palette.text)
            .font(.system(.body, design: .monospaced))
            .preferredColorScheme(palette.light ? .light : .dark)
    }

    /// Text is hard to read over the whole width of an iPad.
    func readingWidth(_ most: CGFloat = 780) -> some View {
        // Short rows start at the left edge of the column, as the long ones do.
        frame(maxWidth: most, alignment: .leading).frame(maxWidth: .infinity)
    }

    func buzzTitle(_ title: String) -> some View {
        navigationTitle(title)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text(title).font(.teamTitle).lineLimit(1).accessibilityAddTraits(.isHeader)
                }
            }
    }

    func buzzPage(_ palette: BuzzTheme) -> some View {
        scrollContentBackground(.hidden)
            .background(palette.bg)
            .toolbarBackground(palette.bg2, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .navigationBarTitleDisplayMode(.inline)
    }

    func buzzRow(_ palette: BuzzTheme) -> some View {
        listRowBackground(palette.bg)
            .listRowInsets(EdgeInsets(top: 3, leading: 14, bottom: 3, trailing: 14))
            .listRowSeparatorTint(palette.line)
    }
}

extension Font {
    static var teamTitle: Font {
        let face = "IowanOldStyle-Italic"
        if UIFont(name: face, size: 17) != nil { return .custom(face, size: 17, relativeTo: .body) }
        return .system(.body, design: .serif).italic()
    }
}

struct ThemePicker: View {
    @AppStorage("buzz-theme") private var key = BuzzTheme.all[0].id

    var body: some View {
        Picker("Theme", selection: $key) {
            ForEach(BuzzTheme.all) { theme in
                Text(theme.name).tag(theme.id)
            }
        }
        .frame(minHeight: 44)
    }
}
