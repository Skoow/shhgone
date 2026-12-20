import SwiftUI
import AVFoundation

// MARK: - SecureCameraView
// AVFoundation-based camera: captures photos in-memory, never writes to camera roll.
// EXIF/GPS stripped explicitly: we render via cgImageRepresentation() (raw pixels only)
// and re-encode to JPEG ourselves — no metadata dictionary is carried through.

struct SecureCameraView: View {
    /// Called with JPEG data when the user takes a photo. Caller handles upload/display.
    let onCapture: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    @StateObject private var camera = CameraSession()
    @State private var capturedImage: UIImage?
    @State private var showPreview = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if showPreview, let img = capturedImage {
                // Preview before sending
                previewPane(img)
            } else {
                // Live viewfinder
                CameraPreviewLayer(session: camera.session)
                    .ignoresSafeArea()

                VStack {
                    Spacer()
                    HStack {
                        Button { dismiss() } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 32))
                                .dynamicTypeClamped()
                                .foregroundStyle(.white.opacity(0.8))
                        }
                        .accessibilityLabel(Text("camera.a11y.close"))

                        Spacer()

                        Button { camera.capture { img in capturedImage = img; showPreview = img != nil } } label: {
                            Circle()
                                .strokeBorder(.white, lineWidth: 4)
                                .frame(width: 72, height: 72)
                                .overlay(Circle().fill(.white).frame(width: 58, height: 58))
                        }
                        .accessibilityLabel(Text("camera.a11y.capture"))

                        Spacer()

                        Button { camera.flipCamera() } label: {
                            Image(systemName: "arrow.triangle.2.circlepath.camera")
                                .font(.system(size: 28))
                                .dynamicTypeClamped()
                                .foregroundStyle(.white.opacity(0.8))
                        }
                        .accessibilityLabel(Text("camera.a11y.flip"))
                    }
                    .padding(.horizontal, 40)
                    .padding(.bottom, 50)
                }
            }
        }
        .onAppear  { camera.start() }
        .onDisappear { camera.stop() }
    }

    @ViewBuilder
    private func previewPane(_ img: UIImage) -> some View {
        ZStack {
            Color.black.ignoresSafeArea()
            Image(uiImage: img).resizable().scaledToFit()
            VStack {
                Spacer()
                HStack(spacing: 40) {
                    Button {
                        capturedImage = nil
                        showPreview = false
                    } label: {
                        Label(LocalizedStringKey("camera.retake"), systemImage: "arrow.counterclockwise")
                            .foregroundStyle(.white)
                            .padding(.horizontal, 20).padding(.vertical, 12)
                            .background(Color.white.opacity(0.15))
                            .clipShape(Capsule())
                    }

                    Button {
                        // UIImage never stores EXIF; re-encode at quality 1.0 (no resize, no metadata).
                        if let jpeg = img.jpegData(compressionQuality: 1.0) {
                            onCapture(jpeg)
                        }
                        dismiss()
                    } label: {
                        Label {
                            Text("camera.send")
                        } icon: {
                            Image(systemName: "paperplane.fill").flipsForRTL()
                        }
                        .font(.subheadline.bold())
                        .foregroundStyle(.black)
                        .padding(.horizontal, 24).padding(.vertical, 12)
                        .background(Color.privixaAccent)
                        .clipShape(Capsule())
                    }
                }
                .padding(.bottom, 50)
            }
        }
    }
}

// MARK: - Camera Session

@MainActor
final class CameraSession: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    let session = AVCaptureSession()
    private var output = AVCapturePhotoOutput()
    private var currentPosition: AVCaptureDevice.Position = .back
    private var captureCallback: ((UIImage?) -> Void)?

    func start() {
        // CameraSession is @MainActor; both `session` access and the call to
        // startRunning() stay on the MainActor. configure() is awaited so the
        // device/input wiring completes before we ask the session to run.
        Task { @MainActor [weak self] in
            guard let self else { return }
            await self.configure(position: .back)
            if !self.session.isRunning { self.session.startRunning() }
        }
    }

    func stop() {
        session.stopRunning()
    }

    func capture(completion: @escaping (UIImage?) -> Void) {
        captureCallback = completion
        let settings = AVCapturePhotoSettings()
        output.capturePhoto(with: settings, delegate: self)
    }

    func flipCamera() {
        let newPos: AVCaptureDevice.Position = currentPosition == .back ? .front : .back
        Task.detached { [weak self] in
            await self?.configure(position: newPos)
        }
    }

    // MARK: AVCapturePhotoCaptureDelegate

    nonisolated func photoOutput(_ output: AVCapturePhotoOutput,
                                  didFinishProcessingPhoto photo: AVCapturePhoto,
                                  error: Error?) {
        // SECURITY: Do NOT use fileDataRepresentation() — it returns the full JPEG with
        // embedded EXIF, GPS, camera model and other metadata intact.
        // Instead we extract only the raw pixel data via cgImageRepresentation() and
        // re-encode to JPEG ourselves.  This guarantees zero metadata leakage.
        guard error == nil,
              let cgImage = photo.cgImageRepresentation()
        else {
            Task { @MainActor [weak self] in self?.captureCallback?(nil) }
            return
        }
        // Respect the capture orientation so the image is right-side up.
        let orientation: UIImage.Orientation
        switch photo.metadata[kCGImagePropertyOrientation as String] as? UInt32 {
        case 1:  orientation = .up
        case 3:  orientation = .down
        case 6:  orientation = .right
        case 8:  orientation = .left
        default: orientation = .up
        }
        let image = UIImage(cgImage: cgImage, scale: 1.0, orientation: orientation)
        Task { @MainActor [weak self] in self?.captureCallback?(image) }
    }

    // MARK: - Private

    private func configure(position: AVCaptureDevice.Position) async {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position) else { return }
        let input: AVCaptureDeviceInput
        do {
            input = try AVCaptureDeviceInput(device: device)
        } catch {
            SecureLogger.net.error("[CameraSession] failed to create device input: \(error, privacy: .private)")
            return
        }

        session.beginConfiguration()
        session.inputs.forEach { session.removeInput($0) }
        if session.canAddInput(input) { session.addInput(input) }
        // Only add the photo output once — canAddOutput returns false if it was already added.
        if !session.outputs.contains(output), session.canAddOutput(output) {
            session.addOutput(output)
        }
        session.sessionPreset = .photo
        session.commitConfiguration()
        currentPosition = position
    }
}

// MARK: - Camera Preview (UIKit bridge)

struct CameraPreviewLayer: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.videoPreviewLayer.session = session
        view.videoPreviewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        // Audit hardening: `layerClass` override guarantees the cast succeeds
        // today, but a future subclass that forgets to forward layerClass
        // would crash. Fail loudly with a diagnostic instead of `as!`.
        var videoPreviewLayer: AVCaptureVideoPreviewLayer {
            guard let l = layer as? AVCaptureVideoPreviewLayer else {
                preconditionFailure("PreviewView layer must be AVCaptureVideoPreviewLayer — did a subclass forget layerClass?")
            }
            return l
        }
    }
}
