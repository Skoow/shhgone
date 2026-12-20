import SwiftUI
import LocalAuthentication
@preconcurrency import Security        // CFDictionary / CFString are not Sendable in Swift 6
@preconcurrency import CoreFoundation

// MARK: - ConfidentialKeyStore
//
// Stores a random 32-byte sentinel per conversation in the iOS Keychain, protected
// by SecAccessControl with .biometryCurrentSet ONLY — no passcode fallback.
//
// Security model:
//   • The Keychain item is created once per conversation using the biometric
//     enrollment set that exists AT creation time (audited by the Secure Enclave).
//   • If someone later enrolls a new Face ID / fingerprint, the Secure Enclave
//     invalidates the biometric path → the item becomes inaccessible with any
//     biometrics. No passcode fallback: the new enrollee is permanently blocked.
//   • Only the original enrolled biometrics can ever unlock the item.

private final class ConfidentialKeyStore {
    static let shared = ConfidentialKeyStore()
    // biometryOnly.v1 — distinct from old v1 which allowed passcode fallback
    private let service = "app.privixa.confidential.biometryOnly.v1"
    private init() {}

    func authenticate(forConversation id: String, reason: String) async -> Bool {
        ensureItem(for: id)
        return await readItem(for: id, reason: reason)
    }

    func deleteItem(for id: String) {
        let q: [CFString: Any] = [
            kSecClass:       kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: account(for: id)
        ]
        SecItemDelete(q as CFDictionary)
    }

    private func account(for id: String) -> String {
        Data(id.utf8).base64EncodedString()
    }

    private func ensureItem(for id: String) {
        // Check existence without triggering auth UI. iOS 14+ replaces the
        // deprecated kSecUseAuthenticationUI flag with kSecUseAuthenticationContext
        // + LAContext.interactionNotAllowed.
        let probeCtx = LAContext()
        probeCtx.interactionNotAllowed = true
        let probe: [CFString: Any] = [
            kSecClass:                    kSecClassGenericPassword,
            kSecAttrService:              service,
            kSecAttrAccount:              account(for: id),
            kSecUseAuthenticationContext: probeCtx
        ]
        let status = SecItemCopyMatching(probe as CFDictionary, nil)
        // errSecSuccess = exists, errSecInteractionNotAllowed = exists but auth-protected
        guard status == errSecItemNotFound else { return }

        var raw = [UInt8](repeating: 0, count: 32)
        let rngStatus = SecRandomCopyBytes(kSecRandomDefault, raw.count, &raw)
        guard rngStatus == errSecSuccess else { return }

        var cfErr: Unmanaged<CFError>?
        // .biometryCurrentSet only — NO passcode fallback by design.
        // A new enrollee or a passcode-holder cannot access the item.
        guard let access = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault,
            kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
            .biometryCurrentSet,
            &cfErr
        ) else { return }

        let add: [CFString: Any] = [
            kSecClass:              kSecClassGenericPassword,
            kSecAttrService:        service,
            kSecAttrAccount:        account(for: id),
            kSecValueData:          Data(raw),
            kSecAttrAccessControl:  access,
            kSecAttrSynchronizable: kCFBooleanFalse as Any
        ]
        SecItemAdd(add as CFDictionary, nil)
    }

    private func readItem(for id: String, reason: String) async -> Bool {
        // iOS 14+: kSecUseOperationPrompt is deprecated. Set the prompt via
        // LAContext.localizedReason on the context passed in
        // kSecUseAuthenticationContext.
        let ctx = LAContext()
        ctx.localizedReason = reason
        let q: [CFString: Any] = [
            kSecClass:                    kSecClassGenericPassword,
            kSecAttrService:              service,
            kSecAttrAccount:              account(for: id),
            kSecReturnData:               kCFBooleanTrue as Any,
            kSecUseAuthenticationContext: ctx,
            kSecAttrSynchronizable:       kCFBooleanFalse as Any
        ]
        // Pre-serialise `q` to a CFDictionary so we don't capture the
        // non-Sendable [CFString: Any] in the @Sendable Task closure.
        let qCF = q as CFDictionary
        return await Task.detached(priority: .userInitiated) {
            var out: CFTypeRef?
            let status = SecItemCopyMatching(qCF, &out)
            return status == errSecSuccess
        }.value
    }
}

// MARK: - ConfidentialAuthManager
//
// Session window: after one successful auth, subsequent unlocks for the same
// conversation within 60 seconds skip biometrics. This lets the user read
// several confidential messages in a row without repeated Face ID prompts.
// Sessions are invalidated the instant the app leaves the foreground.

@MainActor
final class ConfidentialAuthManager {
    static let shared = ConfidentialAuthManager()
    private var sessions: [String: Date] = [:]
    private let windowSeconds: TimeInterval = 60

    private init() {
        NotificationCenter.default.addObserver(
            self, selector: #selector(invalidateSessions),
            name: UIApplication.willResignActiveNotification, object: nil)
    }

    @objc private func invalidateSessions() { sessions.removeAll() }

    /// Authenticate for a conversation. Returns `true` immediately when within
    /// the session window; otherwise delegates to the Keychain biometric gate.
    func authenticate(forConversation convID: String, reason: String) async -> Bool {
        if let exp = sessions[convID], exp > Date() { return true }
        let ok = await ConfidentialKeyStore.shared.authenticate(
            forConversation: convID, reason: reason)
        if ok { sessions[convID] = Date().addingTimeInterval(windowSeconds) }
        return ok
    }
}

// MARK: - ConfidentialBubble
//
// Shown inline in the chat message list.
// States: locked → (auth) → reveal full-screen viewer → seen placeholder
// After 3 failed attempts: message is destroyed immediately.

struct ConfidentialBubble: View {
    @Binding var message: StoredMessage
    let partnerUsername: String
    let onReveal:  () -> Void   // auth succeeded → open full-screen viewer
    let onDestroy: () -> Void   // 3 auth failures → secure-delete message

    @State private var isAuthenticating = false
    @State private var failureCount     = 0
    @State private var destroyed        = false

    var body: some View {
        Group {
            if destroyed {
                destroyedPlaceholder
            } else if message.viewOnceSeen {
                seenPlaceholder
            } else {
                lockedBubble
            }
        }
        .frame(maxWidth: 300, alignment: message.fromMe ? .trailing : .leading)
    }

    // MARK: Locked bubble

    private var lockedBubble: some View {
        HStack(spacing: 10) {
            Image(systemName: "lock.shield.fill")
                .font(.title3)
                .foregroundStyle(message.fromMe ? .white : Color.purple)

            VStack(alignment: .leading, spacing: 3) {
                Text(LocalizedStringKey("confidential.title"))
                    .font(.subheadline.bold())
                    .foregroundStyle(.white)
                Text(isAuthenticating
                     ? LocalizedStringKey("confidential.authenticating")
                     : LocalizedStringKey("confidential.tap_to_unlock"))
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.65))
            }

            Spacer(minLength: 0)

            Image(systemName: isAuthenticating ? "faceid" : "lock.fill")
                .font(.subheadline)
                .foregroundStyle(message.fromMe ? .white.opacity(0.6) : Color.purple.opacity(0.8))
                .symbolEffect(.pulse, isActive: isAuthenticating)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: 18)
                .fill(message.fromMe
                      ? Color.purple.opacity(0.55)
                      : Color.privixaCard)
                .overlay(
                    RoundedRectangle(cornerRadius: 18)
                        .stroke(Color.purple.opacity(0.55), lineWidth: 1.5)
                )
        )
        .contentShape(RoundedRectangle(cornerRadius: 18))
        .onTapGesture { Task { await unlock() } }
        .disabled(isAuthenticating)
    }

    // MARK: Post-view placeholder

    private var seenPlaceholder: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.open.fill")
                .foregroundStyle(.white.opacity(0.25))
            Text(LocalizedStringKey("confidential.viewed"))
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.25))
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Color.white.opacity(0.04))
        .clipShape(RoundedRectangle(cornerRadius: 18))
    }

    // MARK: Destroyed placeholder

    private var destroyedPlaceholder: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.slash.fill")
                .foregroundStyle(.red.opacity(0.45))
            Text(LocalizedStringKey("confidential.destroyed"))
                .font(.subheadline)
                .foregroundStyle(.red.opacity(0.45))
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Color.red.opacity(0.07))
        .clipShape(RoundedRectangle(cornerRadius: 18))
    }

    // MARK: Auth flow

    private func unlock() async {
        guard !isAuthenticating else { return }
        isAuthenticating = true
        let success = await ConfidentialAuthManager.shared.authenticate(
            forConversation: partnerUsername,
            reason: NSLocalizedString("confidential.auth_reason", comment: "LocalAuthentication reason — unlock confidential message"))
        isAuthenticating = false

        if success {
            failureCount = 0
            onReveal()
        } else {
            failureCount += 1
            if failureCount >= 3 {
                // Audit A20 / P6-060: destruction animation honours Reduce
                // Motion — still destroys the message immediately.
                withMotionAwareAnimation {
                    destroyed = true
                    message.viewOnceSeen = true
                }
                onDestroy()
            }
        }
    }
}

// MARK: - ConfidentialContentView
//
// Full-screen viewer shown after successful biometric auth.
//
// UX model:
//   • 6-minute visible countdown in header — no reading pressure but a clear
//     safety deadline.
//   • Swipe left anywhere on screen → close and delete.
//   • Tap the black background (areas outside the content) → close and delete.
//   • X button in header → close and delete.
//   • App enters background / multitasking → 30-second background grace period,
//     then message is securely deleted. If the user returns within 30 s the
//     viewer closes WITHOUT deleting (re-authentication required to reopen).
//
// Security:
//   • Wrapped in SecureContentView (UITextField screenshot-prevention trick).
//   • Background task ensures deletion even when the app is suspended.

struct ConfidentialContentView: View {
    let message: StoredMessage
    let partnerUsername: String
    /// `shouldDelete` = true → delete from storage; false → just close (re-auth needed)
    let onClose: (_ shouldDelete: Bool) -> Void

    private let totalSeconds = 360  // 6-minute viewer window

    @State private var secondsRemaining: Int         = 360
    @State private var countdownTask:    Task<Void, Never>? = nil
    @State private var backgroundTask:   Task<Void, Never>? = nil
    @State private var bgTaskID: UIBackgroundTaskIdentifier = .invalid
    @State private var isInBackground    = false
    @State private var forcedClosed      = false
    @State private var isScreenCaptured  = UIScreen.main.isCaptured

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            SecureContentView {
                ZStack {
                    Color.black.ignoresSafeArea()

                    VStack(spacing: 0) {
                        headerBar
                        Spacer()
                        contentView
                            .contextMenu {}
                        Spacer()
                            .frame(height: 36)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                    // Capture guard: overlay black screen if screen is being mirrored/recorded.
                    // SecureContentView already blocks screenshots via UITextField trick,
                    // but screen recording and AirPlay mirroring bypass that mechanism.
                    if isScreenCaptured {
                        Color.black.ignoresSafeArea()
                            .overlay {
                                VStack(spacing: 12) {
                                    Image(systemName: "eye.slash.fill")
                                        .font(.system(size: 44))
                                        .foregroundStyle(.white.opacity(0.4))
                                    Text(LocalizedStringKey("confidential.capture_detected"))
                                        .font(.subheadline)
                                        .foregroundStyle(.white.opacity(0.4))
                                        .multilineTextAlignment(.center)
                                }
                            }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ignoresSafeArea()
        }
        .onReceive(NotificationCenter.default.publisher(
            for: UIScreen.capturedDidChangeNotification)) { _ in
            isScreenCaptured = UIScreen.main.isCaptured
        }
        .statusBarHidden()
        // Swipe left at least half the screen width → close + delete
        .simultaneousGesture(
            DragGesture(minimumDistance: 40)
                .onEnded { val in
                    let halfScreen = UIScreen.main.bounds.width / 2
                    if val.translation.width < -halfScreen { triggerClose(delete: true) }
                }
        )
        .onAppear { startCountdown(from: totalSeconds) }
        .onDisappear {
            countdownTask?.cancel()
            cancelBackgroundTask()
        }
        .onReceive(NotificationCenter.default.publisher(
            for: UIApplication.willResignActiveNotification)) { _ in
            guard !forcedClosed else { return }
            isInBackground = true
            countdownTask?.cancel()
            // Request background execution for 30 s then delete.
            // The expiry handler fires when iOS is about to suspend/kill the process.
            // We perform the deletion synchronously in the expiry handler so the
            // message is wiped from storage even if the 30-s Task never completes.
            bgTaskID = UIApplication.shared.beginBackgroundTask(withName: "privixa.confidential.delete") {
                // iOS expiry handler: we have only a few milliseconds here.
                // Delete the message from persistent storage immediately.
                MessageStore.shared.delete(msgID: self.message.id, from: self.partnerUsername)
                if self.bgTaskID != .invalid {
                    UIApplication.shared.endBackgroundTask(self.bgTaskID)
                }
            }
            backgroundTask = Task {
                try? await Task.sleep(for: .seconds(30))
                guard !Task.isCancelled else { return }
                await MainActor.run {
                    triggerClose(delete: true)
                    UIApplication.shared.endBackgroundTask(bgTaskID)
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(
            for: UIApplication.didBecomeActiveNotification)) { _ in
            guard isInBackground else { return }
            isInBackground = false
            cancelBackgroundTask()
            triggerClose(delete: false)   // re-auth required to reopen
        }
    }

    // MARK: Header

    private var headerBar: some View {
        HStack {
            HStack(spacing: 6) {
                Image(systemName: "lock.shield.fill").foregroundStyle(.purple)
                Text(LocalizedStringKey("confidential.short"))
                    .font(.caption.bold())
                    .foregroundStyle(.purple)
                Text("· \(formattedTime)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(secondsRemaining <= 30 ? .red : Color.purple.opacity(0.8))
                    .contentTransition(.numericText(countsDown: true))
                    // Audit A20 / P6-060: countdown crossfade honours
                    // Reduce Motion; the number still updates.
                    .motionAwareAnimation(.easeInOut(duration: 0.3), value: secondsRemaining)
            }
            Spacer()
            Button { triggerClose(delete: true) } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.title2)
                    .foregroundStyle(.white.opacity(0.7))
            }
        }
        .padding()
    }

    private var formattedTime: String {
        let m = secondsRemaining / 60
        let s = secondsRemaining % 60
        return String(format: "%d:%02d", m, s)
    }

    // MARK: Content

    @ViewBuilder
    private var contentView: some View {
        // Audit P1-037: confidential content MUST NOT be read aloud by
        // VoiceOver. The whole point of this view is that the content is
        // visible at the screen and nowhere else — sending it to the speaker
        // defeats the threat model. Wrap every branch in a generic label that
        // describes the *kind* of content without exposing the value.
        switch message.content {
        case .text(let t):
            ScrollView {
                Text(t)
                    .font(.title3)
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 32)
                    .textSelection(.disabled)
            }
            .frame(maxHeight: UIScreen.main.bounds.height * 0.6)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("confidential.a11y.message"))

        case .image(let mediaID, let key, _, _, _):
            SecureImageView(mediaID: mediaID, mediaKey: key)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("confidential.a11y.image"))

        case .video(let mediaID, let key, _, _):
            SecureVideoView(mediaID: mediaID, mediaKey: key)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("confidential.a11y.video"))

        case .voice(let mediaID, let key, let dur, let wf):
            VoicePlayerView(mediaID: mediaID, mediaKey: key,
                            duration: dur, waveform: wf, fromMe: false)
                .padding(.horizontal, 32)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("confidential.a11y.voice"))

        case .file(_, _, let name, let size, _):
            VStack(spacing: 16) {
                Image(systemName: "doc.badge.lock.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(.purple)
                Text(name)
                    .font(.headline).foregroundStyle(.white)
                Text(ByteCountFormatter.string(fromByteCount: size, countStyle: .file))
                    .font(.caption).foregroundStyle(.white.opacity(0.5))
            }.padding()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("confidential.a11y.file"))

        default:
            EmptyView()
        }
    }

    // MARK: Countdown

    private func startCountdown(from seconds: Int) {
        countdownTask = Task {
            // Update display immediately, then tick every second.
            // The previous implementation called `Task.sleep` after detecting
            // `remaining == 0`, which caused a spurious extra one-second delay
            // before closing and left secondsRemaining showing "0:00" for a full
            // second before the close action fired.
            for remaining in stride(from: seconds, through: 0, by: -1) {
                guard !Task.isCancelled else { return }
                await MainActor.run { secondsRemaining = remaining }
                if remaining == 0 {
                    await MainActor.run { triggerClose(delete: true) }
                    return
                }
                do {
                    try await Task.sleep(for: .seconds(1))
                } catch {
                    // Task was cancelled (e.g. view disappeared) — exit cleanly.
                    return
                }
            }
        }
    }

    private func cancelBackgroundTask() {
        backgroundTask?.cancel()
        backgroundTask = nil
        if bgTaskID != .invalid {
            UIApplication.shared.endBackgroundTask(bgTaskID)
            bgTaskID = .invalid
        }
    }

    private func triggerClose(delete: Bool) {
        guard !forcedClosed else { return }
        forcedClosed = true
        countdownTask?.cancel()
        cancelBackgroundTask()
        onClose(delete)
    }
}

// MARK: - Confidential mode banner (reused in ChatView input bar)

struct ConfidentialModeBanner: View {
    let onCancel: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "lock.shield.fill")
                .foregroundStyle(.purple)
                .font(.caption)
            Text(LocalizedStringKey("confidential.banner.faceid"))
                .font(.caption)
                .foregroundStyle(Color.purple.opacity(0.9))
            Spacer()
            Button(LocalizedStringKey("common.cancel"), action: onCancel)
                .font(.caption)
                .foregroundStyle(.purple)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(Color.purple.opacity(0.1))
    }
}
