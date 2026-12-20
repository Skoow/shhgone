import SwiftUI
import UIKit
import AVKit

// MARK: - Flash Message (View Once)
// Displayed as a sealed envelope. Tap to reveal once. Auto-deletes after closing.

struct FlashMessageBubble: View {
    let message: StoredMessage
    let fromMe: Bool
    let partnerUsername: String
    let onViewed: () -> Void

    @State private var showContent = false

    var body: some View {
        if message.viewOnceSeen {
            seenPlaceholder
        } else if showContent {
            FlashContentView(
                message: message,
                partnerUsername: partnerUsername,
                onClose: {
                    // Clear showContent first so SwiftUI tears down FlashContentView
                    // (and all its child views) before calling onViewed().
                    // This ensures SecureImageView/SecureVideoView .onDisappear fires —
                    // wiping the decoded media from memory — before the parent marks
                    // the message as seen and potentially re-renders the bubble.
                    showContent = false
                    onViewed()
                }
            )
            .transition(.opacity)
        } else {
            tapToViewBubble
        }
    }

    private var tapToViewBubble: some View {
        HStack(spacing: 10) {
            Image(systemName: contentIcon)
                .font(.title3)
                .foregroundStyle(fromMe ? .white : .privixaAccent)

            VStack(alignment: .leading, spacing: 2) {
                Text(contentTitle)
                    .font(.subheadline.bold())
                    .foregroundStyle(.white)
                Text("flash.tap_to_view")
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.6))
            }

            Spacer()

            Image(systemName: "eye.fill")
                .foregroundStyle(fromMe ? .white.opacity(0.6) : .privixaAccent.opacity(0.8))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: 18)
                .fill(fromMe ? Color.privixaAccent : Color.privixaCard)
                .overlay(
                    RoundedRectangle(cornerRadius: 18)
                        .stroke(fromMe ? Color.white.opacity(0.2) : Color.privixaAccent.opacity(0.4), lineWidth: 1.5)
                )
        )
        // Audit A20 / P6-060: flash-message reveal honours Reduce Motion.
        .onTapGesture { withMotionAwareAnimation { showContent = true } }
    }

    private var seenPlaceholder: some View {
        HStack(spacing: 8) {
            Image(systemName: contentIcon)
                .foregroundStyle(.white.opacity(0.25))
            Text("\(contentTitle) · vu")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.25))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Color.white.opacity(0.04))
        .clipShape(RoundedRectangle(cornerRadius: 18))
    }

    private var contentIcon: String {
        switch message.content {
        case .image:    return "camera.fill"
        case .video:    return "video.fill"
        case .voice:    return "waveform"
        case .file:     return "doc.badge.clock.fill"
        case .location: return "location.fill"
        default:        return "bolt.fill"
        }
    }

    private var contentTitle: String {
        switch message.content {
        case .image:    return NSLocalizedString("flash.title.image",    comment: "View-once photo title")
        case .video:    return NSLocalizedString("flash.title.video",    comment: "View-once video title")
        case .voice:    return NSLocalizedString("flash.title.voice",    comment: "View-once voice title")
        case .file:     return NSLocalizedString("flash.title.file",     comment: "View-once file title")
        case .location: return NSLocalizedString("flash.title.location", comment: "View-once location title")
        default:        return NSLocalizedString("flash.title.message",  comment: "View-once message generic title")
        }
    }
}

// MARK: - Flash Content Viewer
// Full-screen, screenshot-protected viewer.
// - SecureContentView wraps all content (UITextField secure layer trick)
// - Screenshot detected → instant close + delete + partner notification
// - Screen recording → immediate close
// - No share sheet, no save button, no context menu
// - Drag/swipe gestures on images disabled

struct FlashContentView: View {
    let message: StoredMessage
    let partnerUsername: String
    let onClose: () -> Void

    @State private var forcedClosed = false
    @State private var closeReason: CloseReason = .manual
    @Environment(\.dismiss) private var dismiss

    enum CloseReason { case manual, screenshot, recording }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            // Secure wrapper — content is blanked in screenshots via UITextField trick
            SecureContentView {
                ZStack {
                    Color.black.ignoresSafeArea()

                    VStack(spacing: 0) {
                        // Top bar — close only, no share
                        HStack {
                            HStack(spacing: 6) {
                                Image(systemName: "bolt.fill").foregroundStyle(.orange)
                                Text(LocalizedStringKey("flash.banner.single_read"))
                                    .font(.caption.bold())
                                    .foregroundStyle(.orange)
                            }
                            Spacer()
                            Button(action: { closeReason = .manual; triggerClose() }) {
                                Image(systemName: "xmark.circle.fill")
                                    .font(.title2)
                                    .foregroundStyle(.white.opacity(0.7))
                            }
                        }
                        .padding()

                        Spacer()

                        // Content — all interaction that could lead to saving is blocked
                        secureContentView
                            .contextMenu {}  // empty = no "Save Image" etc.
                            .allowsHitTesting(true)

                        Spacer()

                        Text(LocalizedStringKey("flash.banner.no_record"))
                            .font(.caption2)
                            .foregroundStyle(.white.opacity(0.35))
                            .padding(.bottom, 32)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ignoresSafeArea()
        }
        .statusBarHidden()
        .onAppear { installScreenProtection() }
        .onDisappear { removeScreenProtection() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
            // App going to background while flash content is open — close immediately
            closeReason = .manual
            triggerClose()
        }
    }

    // MARK: - Secure Content (no save, no share, no context menu)

    @ViewBuilder
    private var secureContentView: some View {
        // Audit P1-038 / P1-040: VoiceOver MUST NOT read the message body
        // out loud — flash messages are designed to be visible at the screen
        // only. Same threat model as ConfidentialMessageView.
        switch message.content {
        case .text(let t):
            Text(t)
                .font(.title2)
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .textSelection(.disabled) // prevent text copy
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("flash.a11y.message"))

        case .image(let mediaID, let key, _, _, _):
            SecureImageView(mediaID: mediaID, mediaKey: key)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("flash.a11y.image"))

        case .voice(let mediaID, let key, let dur, let wf):
            VoicePlayerView(mediaID: mediaID, mediaKey: key, duration: dur, waveform: wf, fromMe: false)
                .padding(.horizontal, 32)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("flash.a11y.voice"))

        case .video(let mediaID, let key, _, _):
            // Video shown without player controls that allow saving
            SecureVideoView(mediaID: mediaID, mediaKey: key)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("flash.a11y.video"))

        case .file(_, _, let name, let size, _):
            // Files in flash mode: preview only, no download button
            VStack(spacing: 16) {
                Image(systemName: "doc.badge.clock.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(.orange)
                Text(name).font(.headline).foregroundStyle(.white)
                Text(formatSize(size)).font(.caption).foregroundStyle(.white.opacity(0.5))
                Text(LocalizedStringKey("flash.file.notice"))
                    .font(.caption2)
                    .foregroundStyle(.orange.opacity(0.8))
                    .multilineTextAlignment(.center)
            }
            .padding()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("flash.a11y.file"))

        case .location(let lat, let lon, let label):
            VStack(spacing: 12) {
                Image(systemName: "location.fill")
                    .font(.system(size: 48))
                    .foregroundStyle(.privixaAccent)
                Text(label ?? NSLocalizedString("chat.bubble.location.shared", comment: "Location shared default label"))
                    .font(.headline).foregroundStyle(.white)
                // Affiche uniquement la précision ~100 m (3 décimales) pour ne pas
                // révéler une localisation plus précise que ce qui a été partagé.
                Text(String(format: "%.3f, %.3f (~100 m)", lat, lon))
                    .font(.caption2.monospaced())
                    .foregroundStyle(.white.opacity(0.5))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("flash.a11y.location"))

        case .systemAlert, .payment, .paymentRequest, .poll:
            // Flash mode is for content that should appear briefly and disappear;
            // payment/poll/system messages are stateful and out of scope for
            // flashing — render nothing rather than showing partial UI.
            EmptyView()
        }
    }

    // MARK: - Screenshot protection lifecycle

    private func installScreenProtection() {
        let protection = ScreenProtection.shared
        protection.onScreenshotInFlashViewer = {
            closeReason = .screenshot
            triggerClose()
        }
        // Dedicated recording handler — does NOT overwrite ChatViewModel's onRecordingStarted
        protection.onRecordingInFlashViewer = {
            closeReason = .recording
            triggerClose()
        }
    }

    private func removeScreenProtection() {
        ScreenProtection.shared.onScreenshotInFlashViewer = nil
        ScreenProtection.shared.onRecordingInFlashViewer = nil
        // onRecordingStarted belongs to ChatViewModel — intentionally not cleared here
    }

    private func triggerClose() {
        guard !forcedClosed else { return }
        forcedClosed = true

        // Notify partner when screenshot was attempted
        if closeReason == .screenshot, let pubKeyData = ContactStore.shared.get(username: partnerUsername)?.publicKeyData {
            sendAlertToPartner(type: .screenshot, pubKeyData: pubKeyData)
        }
        if closeReason == .recording, let pubKeyData = ContactStore.shared.get(username: partnerUsername)?.publicKeyData {
            sendAlertToPartner(type: .recording, pubKeyData: pubKeyData)
        }

        onClose()
    }

    private func sendAlertToPartner(type: ScreenAlertType, pubKeyData: Data) {
        let alertMsgID = UUID().uuidString
        let payload = MessagePayload(contentType: "system_alert", text: type.rawValue)
        let x25519KeyData = ContactStore.shared.get(username: partnerUsername)?.x25519PublicKeyData
        do {
            let json = try JSONEncoder().encode(payload)
            guard let jsonStr = String(data: json, encoding: .utf8) else { return }
            let ciphertext = try CryptoManager.shared.encrypt(
                jsonStr, for: partnerUsername, msgID: alertMsgID,
                contactPublicKeyData: pubKeyData,
                contactX25519PublicKeyData: x25519KeyData)
            WebSocketClient.shared.sendScreenshotAlert(
                to: partnerUsername,
                encryptedPayload: ciphertext,
                msgID: alertMsgID
            )
        } catch {
            SecureLogger.net.error("[FlashViewer] screenshot alert encryption failed: \(error, privacy: .private)")
        }
    }

    // Audit P6-079 / I15: ByteCountFormatter is locale-aware and emits the
    // correct unit suffix per language (Ko/Mo/Go in French, KB/MB/GB in
    // English, etc.) instead of the hardcoded French "Mo".
    private func formatSize(_ bytes: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)
    }
}

// MARK: - Secure Image (no save on long press)

struct SecureImageView: View {
    let mediaID: String
    let mediaKey: String
    @State private var image: UIImage?
    @State private var loadFailed = false

    var body: some View {
        Group {
            if let img = image {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFit()
                    .contextMenu {}            // override system "Save Image"
                    .onLongPressGesture {}     // consume long press
                    .allowsHitTesting(false)   // disable drag-to-save
            } else if loadFailed {
                VStack(spacing: 8) {
                    Image(systemName: "exclamationmark.lock.fill")
                        .font(.system(size: 36))
                        .foregroundStyle(.red.opacity(0.6))
                    Text(LocalizedStringKey("media.decrypt_failed"))
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.5))
                }
            } else {
                ProgressView().tint(.white)
            }
        }
        .task {
            do {
                image = try await MediaDownloader.shared.image(for: mediaID, key: mediaKey)
            } catch {
                SecureLogger.net.error("[SecureImageView] decrypt failed: \(error, privacy: .private)")
                loadFailed = true
            }
        }
        // Wipe the decoded bitmap from memory when the secure viewer closes.
        // Without this the UIImage stays in the heap until ARC deallocs the view —
        // which may not happen until the next GC cycle, leaving plaintext media
        // accessible to memory inspection tools.
        .onDisappear { image = nil }
    }
}

// MARK: - Secure Video (no download, no AirPlay)

struct SecureVideoView: View {
    let mediaID: String
    let mediaKey: String
    @State private var videoURL: URL?
    @State private var loading = true

    var body: some View {
        Group {
            if let url = videoURL {
                // AVPlayer without controls that expose saving
                SecureAVPlayerView(url: url)
                    .contextMenu {}
            } else if loading {
                ProgressView().tint(.white)
            } else {
                Image(systemName: "video.slash").foregroundStyle(.white.opacity(0.4))
            }
        }
        .task {
            do {
                videoURL = try await MediaDownloader.shared.videoURL(for: mediaID, key: mediaKey)
            } catch {
                SecureLogger.net.error("[SecureVideoView] decrypt failed: \(error, privacy: .private)")
            }
            loading = false
        }
        .onDisappear {
            // Delete the decrypted temp file and clear the reference so it cannot
            // be re-opened from the filesystem after the secure viewer closes.
            if let url = videoURL {
                try? FileManager.default.removeItem(at: url)
            }
            videoURL = nil
        }
    }
}

// AVPlayer wrapped without system controls that allow sharing
struct SecureAVPlayerView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let vc = AVPlayerViewController()
        vc.player = AVPlayer(url: url)
        vc.showsPlaybackControls = true
        vc.allowsVideoFrameAnalysis = false  // prevents Live Text on frames
        vc.player?.play()
        // Prevent AirPlay (streaming to external screen)
        vc.player?.allowsExternalPlayback = false
        return vc
    }
    func updateUIViewController(_ vc: AVPlayerViewController, context: Context) {}
}

// MARK: - Async Image Loader

struct AsyncMediaImageView: View {
    let mediaID: String
    let key: String
    @State private var image: UIImage?
    @State private var loading = true

    var body: some View {
        Group {
            if let img = image {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFit()
            } else if loading {
                ProgressView().tint(.white)
            } else {
                Image(systemName: "photo.slash").foregroundStyle(.white.opacity(0.4))
            }
        }
        .task {
            image = try? await MediaDownloader.shared.image(for: mediaID, key: key)
            loading = false
        }
    }
}

// MARK: - Video Placeholder (full implementation needs AVKit)

struct AsyncMediaVideoView: View {
    let mediaID: String
    let key: String
    @State private var videoURL: URL?
    @State private var loading = true

    var body: some View {
        Group {
            if let url = videoURL {
                VideoPlayerView(url: url)
            } else if loading {
                ProgressView().tint(.white)
            } else {
                Image(systemName: "video.slash").foregroundStyle(.white.opacity(0.4))
            }
        }
        .task {
            videoURL = try? await MediaDownloader.shared.videoURL(for: mediaID, key: key)
            loading = false
        }
    }
}

struct VideoPlayerView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let vc = AVPlayerViewController()
        vc.player = AVPlayer(url: url)
        vc.player?.play()
        return vc
    }
    func updateUIViewController(_ vc: AVPlayerViewController, context: Context) {}
}

import AVKit

// MARK: - File Content View

struct FileContentView: View {
    let mediaID: String
    let key: String
    let name: String
    let size: Int64
    let mimeType: String
    @State private var fileURL: URL?
    @State private var showShare = false

    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: fileIcon(for: mimeType))
                .font(.system(size: 64))
                .foregroundStyle(.white.opacity(0.7))

            VStack(spacing: 6) {
                Text(name).font(.headline).foregroundStyle(.white)
                Text(formatSize(size)).font(.caption).foregroundStyle(.white.opacity(0.5))
            }

            if let url = fileURL {
                Button(LocalizedStringKey("media.open")) { showShare = true }
                    .tint(.privixaAccent)
                    .sheet(isPresented: $showShare) {
                        ShareSheet(items: [url])
                    }
            } else {
                Button(LocalizedStringKey("media.download")) {
                    Task {
                        fileURL = try? await MediaDownloader.shared.fileURL(
                            for: mediaID, key: key, name: name)
                    }
                }
                .tint(.privixaAccent)
            }
        }
        .padding()
    }

    private func fileIcon(for mime: String) -> String {
        if mime.hasPrefix("image/") { return "photo" }
        if mime.hasPrefix("video/") { return "film" }
        if mime.hasPrefix("audio/") { return "music.note" }
        if mime.contains("pdf")     { return "doc.richtext" }
        if mime.contains("zip") || mime.contains("compressed") { return "archivebox" }
        return "doc"
    }

    // Audit P6-079 / I15: same locale-aware ByteCountFormatter as above.
    private func formatSize(_ bytes: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
