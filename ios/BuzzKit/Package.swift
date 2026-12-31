// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "BuzzKit",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "BuzzKit", targets: ["BuzzKit"])],
    targets: [
        .target(name: "BuzzKit"),
        .testTarget(name: "BuzzKitTests", dependencies: ["BuzzKit"]),
    ]
)
