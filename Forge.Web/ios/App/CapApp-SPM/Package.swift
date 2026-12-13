// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", exact: "8.5.3"),
        .package(name: "CapacitorFilesystem", path: "../../../node_modules/@capacitor/filesystem"),
        .package(name: "CapacitorHaptics", path: "../../../node_modules/@capacitor/haptics"),
        .package(name: "CapacitorLocalNotifications", path: "../../../node_modules/@capacitor/local-notifications"),
        .package(name: "CapacitorShare", path: "../../../node_modules/@capacitor/share"),
        .package(name: "ForgeAppleSignIn", path: "../../../plugins/apple-sign-in"),
        .package(name: "ForgeBarcodeScanner", path: "../../../plugins/barcode-scanner"),
        .package(name: "ForgeHealth", path: "../../../plugins/health"),
        .package(name: "ForgeScreenTime", path: "../../../plugins/screen-time"),
        .package(name: "ForgeSecureKey", path: "../../../plugins/secure-key")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "CapacitorFilesystem", package: "CapacitorFilesystem"),
                .product(name: "CapacitorHaptics", package: "CapacitorHaptics"),
                .product(name: "CapacitorLocalNotifications", package: "CapacitorLocalNotifications"),
                .product(name: "CapacitorShare", package: "CapacitorShare"),
                .product(name: "ForgeAppleSignIn", package: "ForgeAppleSignIn"),
                .product(name: "ForgeBarcodeScanner", package: "ForgeBarcodeScanner"),
                .product(name: "ForgeHealth", package: "ForgeHealth"),
                .product(name: "ForgeScreenTime", package: "ForgeScreenTime"),
                .product(name: "ForgeSecureKey", package: "ForgeSecureKey")
            ]
        )
    ]
)
