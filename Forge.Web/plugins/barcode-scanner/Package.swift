// swift-tools-version: 5.9
import PackageDescription

// Capacitor's sync adds this to ios/App/CapApp-SPM by its npm name, camel-cased: ForgeBarcodeScanner.
let package = Package(
    name: "ForgeBarcodeScanner",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "ForgeBarcodeScanner", targets: ["ForgeBarcodeScanner"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "ForgeBarcodeScanner",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/ForgeBarcodeScanner")
    ]
)
