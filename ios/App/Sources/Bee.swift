import SwiftUI

/// Dashboard design 1. Body marks distinguish harnesses without colour.
struct Bee: View {
    var harness = "generic"
    var machine = ""
    var working = false

    var body: some View {
        let ink = Color(hex: 0x16120c)
        let fill = BuzzTheme.bodies[harness] ?? BuzzTheme.bodies["generic"]!
        let wing = BuzzTheme.wing(machine)
        Canvas { canvas, size in
            canvas.scaleBy(x: size.width / 56, y: size.height / 46)
            for sign in [-1.0, 1.0] {
                var wings = canvas
                wings.translateBy(x: 21, y: 23 + sign * 15.5)
                wings.rotate(by: .degrees(-sign * (working ? 8 : 22)))
                wings.fill(
                    Path(ellipseIn: CGRect(x: -12, y: -6.5, width: 24, height: 13)),
                    with: .color(wing.opacity(0.95)))
            }
            let body = Path(ellipseIn: CGRect(x: 5, y: 10.5, width: 40, height: 25))
            canvas.fill(body, with: .color(fill))
            var marks = canvas
            marks.clip(to: body)
            func stroke(_ points: [CGPoint], width: CGFloat = 4) {
                var path = Path()
                path.addLines(points)
                marks.stroke(path, with: .color(ink), lineWidth: width)
            }
            switch harness {
            case "claude":
                for x: CGFloat in [15, 24, 33] { stroke([CGPoint(x: x, y: 9), CGPoint(x: x, y: 37)]) }
            case "codex":
                var diamond = Path()
                diamond.addLines([
                    CGPoint(x: 23, y: 11), CGPoint(x: 35, y: 23), CGPoint(x: 23, y: 35),
                    CGPoint(x: 11, y: 23),
                ])
                marks.fill(diamond, with: .color(ink))
            case "pi":
                stroke([CGPoint(x: 9, y: 17.5), CGPoint(x: 38, y: 17.5)], width: 4.6)
                for x: CGFloat in [18, 29] {
                    stroke([CGPoint(x: x, y: 17), CGPoint(x: x, y: 39)], width: 4.6)
                }
            case "agy":
                for x: CGFloat in [11, 21] {
                    stroke([CGPoint(x: x, y: 9), CGPoint(x: x + 9, y: 23), CGPoint(x: x, y: 37)], width: 4.6)
                }
            case "hermes":
                for pt in [
                    CGPoint(x: 14, y: 23), CGPoint(x: 25, y: 17), CGPoint(x: 25, y: 29),
                    CGPoint(x: 34, y: 23),
                ] {
                    marks.fill(
                        Path(ellipseIn: CGRect(x: pt.x - 4, y: pt.y - 4, width: 8, height: 8)),
                        with: .color(ink))
                }
            default: marks.fill(Path(CGRect(x: 17, y: 17, width: 12, height: 12)), with: .color(ink))
            }
            let head = Path(ellipseIn: CGRect(x: 39.5, y: 16.5, width: 13, height: 13))
            canvas.fill(head, with: .color(fill))
            canvas.fill(head, with: .color(ink.opacity(0.5)))
            canvas.fill(Path(ellipseIn: CGRect(x: 46, y: 18.5, width: 4, height: 4)), with: .color(.white))
            canvas.fill(Path(ellipseIn: CGRect(x: 47.6, y: 19.5, width: 2, height: 2)), with: .color(ink))
        }
        .frame(width: 31, height: 26)
        .accessibilityHidden(true)
    }
}
