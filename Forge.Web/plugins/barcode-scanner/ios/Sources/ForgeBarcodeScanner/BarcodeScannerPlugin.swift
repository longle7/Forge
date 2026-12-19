import AVFoundation
import Capacitor
import UIKit
import Vision

/// Scan a food's barcode: a full-screen camera that closes on the first barcode it sees and answers with its digits.
/// Cancel rejects with the code "CANCELED"; no camera access rejects with "DENIED".
/// Also reads the text in a photo on the phone (Apple Vision), so Scan a Label can read a label without Claude.
@objc(BarcodeScannerPlugin)
public class BarcodeScannerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BarcodeScannerPlugin"
    public let jsName = "BarcodeScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readText", returnType: CAPPluginReturnPromise)
    ]

    @objc func scan(_ call: CAPPluginCall) {
        // Asks the first time; after that, answers at once with what you chose.
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async {
                guard granted else {
                    call.reject("Forge can't use the camera. Turn it on in Settings > Apps > Forge > Camera.", "DENIED")
                    return
                }
                guard let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera) else {
                    call.reject("The camera isn't available right now.")
                    return
                }
                let scanner = ScannerViewController(input: input, call: call)
                scanner.modalPresentationStyle = .fullScreen
                self.bridge?.viewController?.present(scanner, animated: true)
            }
        }
    }

    /// The text in `image` (an upright JPEG, base64): each run of text with its box's left edge, middle and height, as
    /// fractions of the photo, y up from the bottom.
    @objc func readText(_ call: CAPPluginCall) {
        guard let base64 = call.getString("image"), let data = Data(base64Encoded: base64), let image = UIImage(data: data)?.cgImage else {
            call.reject("Couldn't open that photo.")
            return
        }
        // Reading takes a moment, so not on the main thread.
        DispatchQueue.global(qos: .userInitiated).async {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = false // it "corrects" numbers and units into words
            request.minimumTextHeight = 0.01 // a label's rows can be a fiftieth of the photo's height
            do {
                try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
                let boxes: [[String: Any]] = (request.results ?? []).compactMap { (observation) -> [String: Any]? in
                    guard let text = observation.topCandidates(1).first?.string else { return nil }
                    let box = observation.boundingBox
                    return ["text": text, "x": Double(box.minX), "y": Double(box.midY), "height": Double(box.height)]
                }
                call.resolve(["boxes": boxes])
            } catch {
                call.reject("Couldn't read the text in that photo.")
            }
        }
    }
}

/// The camera, with a frame to aim at and a Cancel button. Answers `call` once: the barcode, or cancelled.
final class ScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let session = AVCaptureSession()
    private let preview: AVCaptureVideoPreviewLayer
    private var call: CAPPluginCall?

    init(input: AVCaptureDeviceInput, call: CAPPluginCall) {
        self.call = call
        preview = AVCaptureVideoPreviewLayer(session: session)
        super.init(nibName: nil, bundle: nil)

        let output = AVCaptureMetadataOutput()
        session.addInput(input)
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        // The barcodes on food: UPC-A (which the camera reads as a 13-digit EAN), EAN-13, EAN-8, and UPC-E.
        output.metadataObjectTypes = [.ean13, .ean8, .upce]
    }

    required init?(coder: NSCoder) { fatalError("Made in code only") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)

        let frame = UIView()
        frame.layer.borderColor = UIColor.white.cgColor
        frame.layer.borderWidth = 3
        frame.layer.cornerRadius = 16

        let hint = UILabel()
        hint.text = "Point at the barcode"
        hint.textColor = .white
        hint.font = .preferredFont(forTextStyle: .headline)

        var style = UIButton.Configuration.filled()
        style.title = "Cancel"
        style.baseBackgroundColor = UIColor.white.withAlphaComponent(0.2)
        style.cornerStyle = .capsule
        style.buttonSize = .large
        let cancel = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in self?.finish(nil) })

        for subview in [frame, hint, cancel] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        NSLayoutConstraint.activate([
            frame.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            frame.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            frame.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.8),
            frame.heightAnchor.constraint(equalTo: frame.widthAnchor, multiplier: 0.55),
            hint.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            hint.bottomAnchor.constraint(equalTo: frame.topAnchor, constant: -20),
            cancel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            cancel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
        ])

        // startRunning blocks while the camera starts, so not on the main thread.
        DispatchQueue.global(qos: .userInitiated).async { [session] in session.startRunning() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard let code = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        finish(code)
    }

    // The camera keeps reporting the barcode until it stops, so only the first answer counts.
    private func finish(_ code: String?) {
        guard let call else { return }
        self.call = nil
        DispatchQueue.global(qos: .userInitiated).async { [session] in session.stopRunning() }
        dismiss(animated: true) {
            if let code {
                call.resolve(["code": code])
            } else {
                call.reject("Scanning was cancelled.", "CANCELED")
            }
        }
    }
}
