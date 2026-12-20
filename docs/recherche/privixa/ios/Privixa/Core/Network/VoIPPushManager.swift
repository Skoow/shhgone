import CallKit
import Foundation
import PushKit

// MARK: - VoIPPushManager
//
// AUDIT INITIATIVE_AUDIT_PUSH_BACKGROUND_STORAGE — LAUNCH BLOCKER fix.
//
// Registers a PKPushRegistry of type .voIP so APNS can wake the app on an
// incoming call ENVELOPE even when the app is killed/backgrounded — without
// this, call_invite envelopes only arrive when the WebSocket is connected,
// which iOS suspends ~30 s after backgrounding. Calls would silently fail to
// ring for offline users.
//
// VoIP push class characteristics (vs. regular APNS alert pushes):
//   - Delivered directly to PKPushRegistry, bypassing NotificationService and
//     UNUserNotificationCenter entirely. The NotificationService extension
//     therefore CANNOT intercept call_invite payloads — they are routed here.
//   - The app is launched (if killed) into the background and given ~5 s of
//     CPU to reportNewIncomingCall on a CXProvider; failure to do so causes
//     iOS to terminate the app and revoke the VoIP push token.
//   - Payload size limit is 5 KB. We keep the payload to:
//        { "type": "call_invite", "from": <username>, "msgID": <uuid>,
//          "hasVideo": <bool>, "encryptedPayload": <opaque base64> }
//     The encrypted SDP/key envelope is fetched separately via the WebSocket
//     once the app re-connects post-wake — keeping payload < 5 KB.
//
// TODO server: send VoIP push (cert subject "voip") for call_invite, fallback
//              to standard alert push for offline message delivery. The server
//              push.go currently has no VoIP class handling (see
//              /home/user/Privixa/server/internal/push/push.go). Required
//              header: `apns-push-type: voip`. APNS topic must be
//              `<bundle-id>.voip`. Without this server-side change the
//              PKPushRegistry never receives anything and incoming calls do
//              not ring when the app is backgrounded.

@MainActor
final class VoIPPushManager: NSObject {
    static let shared = VoIPPushManager()

    private var registry: PKPushRegistry?

    /// The most-recently-issued VoIP token. Forwarded to the server alongside
    /// the regular APNS token via WebSocketClient.updatePushToken; the server
    /// must store BOTH and pick the .voip cert when the envelope type is
    /// call_invite.
    private(set) var voipToken: String?

    private override init() {
        super.init()
    }

    /// Called from PrixivaApp / AppDelegate at launch. Idempotent — calling
    /// twice does not double-register. PKPushRegistry retains the token
    /// across app launches; the credential delegate callback fires
    /// immediately if a token already exists.
    ///
    /// Audit V1.0 — China App Store : CallKit + PushKit VoIP are banned by
    /// MIIT regulation (2017). When the build is configured with the
    /// PRIVIXA_REGION_CN flag, we skip PKPushRegistry registration entirely
    /// so the app never holds a VoIP entitlement on Chinese devices.
    func register() {
        guard FeatureFlags.callKitEnabled else { return }
        guard registry == nil else { return }
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
    }

    // MARK: - Token handling

    private func handle(token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        voipToken = hex
        // Forward to server. We piggy-back on the same updatePushToken path
        // used by the regular APNS token — the server will distinguish by
        // cert subject when it relays. WebSocketClient.updatePushToken is
        // idempotent and de-dups on identical strings.
        // We prefix with "voip:" so the server schema knows which cert to use.
        WebSocketClient.shared.updatePushToken("voip:" + hex)
    }

    private func handleInvalidatedToken() {
        voipToken = nil
        // Tell the server to invalidate the previous VoIP token so it stops
        // attempting VoIP pushes (which would burn our APNS budget). We send a
        // sentinel that the server side recognises as "drop my voip token".
        WebSocketClient.shared.updatePushToken("voip:")
    }

    // MARK: - Incoming VoIP push routing
    //
    // Called by the delegate callback below. Parses the minimal envelope and
    // ALWAYS reports a CallKit incoming call within the 5 s deadline — even
    // if the payload is malformed, otherwise iOS will kill the app and
    // revoke the VoIP push entitlement. If parsing fails we report a
    // generic "Unknown caller" and immediately end it.
    private func handleIncomingPush(payload: PKPushPayload,
                                    completion: @escaping () -> Void) {
        // V1.0.1 audit pass 6 — 4.5-second deadline. Apple's strict VoIP
        // contract gives us 5 s to invoke reportIncomingCall(); missing
        // it revokes the VoIP push entitlement permanently. We set a
        // 4.5 s safety budget so the placeholder-report path fires
        // before the OS kills us, even under slow crypto or DB pressure.
        let deadline = Date().addingTimeInterval(4.5)
        let dict = payload.dictionaryPayload
        // V1.0.1 audit pass 6 — APNS hard cap is 5 KiB. Anything larger
        // is rejected at the APNS gateway and never reaches the device,
        // but if a future code path inlines SDP the local-side check
        // saves us from spending budget parsing garbage.
        if let raw = try? JSONSerialization.data(withJSONObject: dict), raw.count > 5000 {
            let _ = CallKitProvider.shared.reportIncomingCall(
                from: "Unknown", hasVideo: false, isGroup: false) { _ in
                Task { @MainActor in completion() }
            }
            return
        }
        // AUDIT B25 — P1 : valider longueur/format des champs server-controlled
        // avant de les passer à CallManager.
        let rawFrom = (dict["from"] as? String) ?? "?"
        let from = String(rawFrom.prefix(64))  // cap username à 64 chars
        let rawMsgID = (dict["msgID"] as? String) ?? UUID().uuidString
        let msgID = String(rawMsgID.prefix(64))
        let hasVideo = (dict["hasVideo"] as? Bool) ?? false
        let type = (dict["type"] as? String) ?? ""
        let isGroup = (dict["groupCallID"] as? String) != nil
        let encrypted = (dict["encryptedPayload"] as? String).map { String($0.prefix(8192)) }
        let sdp = String((dict["sdp"] as? String ?? "").prefix(65536))

        // Deadline guard : if parsing alone burned the budget (shouldn't
        // happen for normal pushes but defends against pathological JSON),
        // fall through to the safe placeholder path.
        if Date() > deadline {
            let _ = CallKitProvider.shared.reportIncomingCall(
                from: "Unknown", hasVideo: false, isGroup: false) { _ in
                Task { @MainActor in completion() }
            }
            return
        }

        guard type == "call_invite" || type == "group_call_invite" else {
            // Unknown push class — report a placeholder to satisfy the 5 s
            // deadline, then immediately end. The CXProvider completion fires
            // on a non-MainActor queue so we hop back via Task @MainActor.
            let _ = CallKitProvider.shared.reportIncomingCall(
                from: "Unknown", hasVideo: false, isGroup: false) { _ in
                Task { @MainActor in
                    CallKitProvider.shared.reportCallEnded(reason: .failed)
                    completion()
                }
            }
            return
        }

        // Audit Cycle C item #15 : duress-mode check BEFORE reportIncomingCall.
        // In duress mode with .hideContacts action, an incoming call from
        // a hidden contact must NOT reveal the contact's identity through
        // the CallKit OS-level UI (lock screen, banner, recent calls).
        // VoIPPushManager is @MainActor so AppLockManager + ContactStore
        // are accessible synchronously here — no Task hop required.
        let lock = AppLockManager.shared

        // AUDIT V1.0.1 duress-fix D6 : COLD-LAUNCH FAIL-SAFE. À froid sur
        // appareil verrouillé, `AppLockManager` n'a pas pu lire le flag
        // duress (classe WhenUnlocked) → `lock.isDuressMode` vaut false et
        // la liste des contacts cachés (ContactStore, WhenUnlocked) est
        // vide. Sans garde, CallKit révélerait le vrai appelant. On lit le
        // compagnon lock-readable : s'il indique un duress-hide actif mais
        // qu'on NE PEUT PAS confirmer que l'appelant n'est pas caché
        // (isDuressMode encore false = état non chargé), on masque TOUS les
        // appelants par précaution.
        let duressHideActiveLocked = AppLockManager.duressHideActiveWhenLocked()
        let stateLoaded = lock.isDuressMode  // true ⇒ état duress bien chargé
        let coldLaunchUncertain = duressHideActiveLocked && !stateLoaded

        let isHidden = (lock.isDuressMode
            && lock.duressAction == .hideContacts
            && (ContactStore.shared.get(username: from)?.isHiddenInDuress == true))
            || coldLaunchUncertain
        if isHidden {
            if coldLaunchUncertain {
                SecureLogger.security.warning("[VoIPPush] duress active + cold-launch locked — masking ALL callers (fail-safe)")
            } else {
                SecureLogger.security.warning("[VoIPPush] duress-hidden caller — reporting placeholder and ending")
            }
            let _ = CallKitProvider.shared.reportIncomingCall(
                from: "Unknown", hasVideo: false, isGroup: false) { _ in
                Task { @MainActor in
                    CallKitProvider.shared.reportCallEnded(reason: .failed)
                    completion()
                }
            }
            return
        }
        reportAndDispatchCall(
            from: from, hasVideo: hasVideo, isGroup: isGroup,
            msgID: msgID, encrypted: encrypted, sdp: sdp, dict: dict,
            completion: completion)
    }

    /// Helper extracted from handleIncomingPush so the duress branch can
    /// short-circuit BEFORE reportIncomingCall while sharing the normal-path
    /// post-report dispatch logic with the legitimate-call branch.
    @MainActor
    private func reportAndDispatchCall(
        from: String,
        hasVideo: Bool,
        isGroup: Bool,
        msgID: String,
        encrypted: String?,
        sdp: String,
        dict: [AnyHashable: Any],
        completion: @escaping () -> Void
    ) {
        // Report to CallKit FIRST so we hit the deadline, then drive the
        // CallManager state machine. CallKitProvider tracks the UUID;
        // VoIPPushManager does not own call state.
        _ = CallKitProvider.shared.reportIncomingCall(
            from: from, hasVideo: hasVideo, isGroup: isGroup) { error in
            if error != nil {
                // Reporting failed (DND, Focus Mode rejecting, etc.) — record
                // a missed-call entry and stop.
                completion()
                return
            }

            Task { @MainActor in
                // Bridge the envelope to the existing call signaling path
                // exactly like MessageRouter.case .callInvite would do. We do
                // NOT duplicate the call setup logic — CallManager owns it.
                if isGroup, let groupCallID = dict["groupCallID"] as? String {
                    CallManager.shared.handleGroupCallInvite(
                        from: from,
                        msgID: msgID,
                        groupCallID: groupCallID,
                        callGroupID: dict["callGroupID"] as? String,
                        encryptedPayload: encrypted,
                        participants: (dict["participants"] as? [String]) ?? [],
                        hasVideo: hasVideo)
                } else {
                    CallManager.shared.handleCallInvite(
                        from: from,
                        sdp: sdp,
                        msgID: msgID,
                        encryptedPayload: encrypted,
                        hasVideo: hasVideo)
                }
                // CallKit's CXAnswerCallAction will route through to
                // CallManager.acceptCall once the user taps the green button;
                // CXEndCallAction routes to CallManager.hangUp / decline.
                completion()
            }
        }
    }
}

// MARK: - PKPushRegistryDelegate

extension VoIPPushManager: @preconcurrency PKPushRegistryDelegate {

    nonisolated func pushRegistry(_ registry: PKPushRegistry,
                                  didUpdate pushCredentials: PKPushCredentials,
                                  for type: PKPushType) {
        guard type == .voIP else { return }
        let token = pushCredentials.token
        Task { @MainActor [weak self] in self?.handle(token: token) }
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry,
                                  didInvalidatePushTokenFor type: PKPushType) {
        guard type == .voIP else { return }
        Task { @MainActor [weak self] in self?.handleInvalidatedToken() }
    }

    nonisolated func pushRegistry(_ registry: PKPushRegistry,
                                  didReceiveIncomingPushWith payload: PKPushPayload,
                                  for type: PKPushType,
                                  completion: @escaping () -> Void) {
        guard type == .voIP else { completion(); return }
        // Hop to MainActor — the call managers, CallKitProvider, WebSocket
        // and stores are all @MainActor isolated.
        Task { @MainActor [weak self] in
            guard let self else { completion(); return }
            self.handleIncomingPush(payload: payload, completion: completion)
        }
    }
}
