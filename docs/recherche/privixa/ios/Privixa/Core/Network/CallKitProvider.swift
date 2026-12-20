import AVFoundation
import CallKit
import Foundation
import UIKit

// MARK: - CallKitProvider
//
// AUDIT INITIATIVE_AUDIT_PUSH_BACKGROUND_STORAGE — LAUNCH BLOCKER fix.
//
// Bridges Privixa's CallManager / GroupCallManager to the system CallKit UI so:
//   1. Incoming calls render the full-screen native call sheet (lock screen,
//      Apple Watch, CarPlay) — required for an App Store messenger product.
//   2. Outgoing call audio session priority is granted (CallKit boosts
//      AVAudioSession to system call class), enabling proper Bluetooth / Mute /
//      Speaker routing and CallKit-managed interrupt handling.
//   3. Active call survives backgrounding (combined with UIBackgroundModes:
//      voip + audio in project.yml).
//
// A single CXProvider instance is shared by VoIPPushManager (incoming) and
// CallManager / GroupCallManager (outgoing + control). One active CXCall at a
// time is tracked via a UUID issued at the call's first signaling event.
//
// Note: CallKit has no native group-call concept. For group calls we report
// the FIRST participant (the inviter for incoming, the local user for
// outgoing) as the remote endpoint; the rest are tracked by GroupCallManager
// but are invisible to CallKit's UI. This matches Signal's behavior.

@MainActor
final class CallKitProvider: NSObject {
    static let shared = CallKitProvider()

    /// The active CallKit call UUID. Non-nil between reportIncomingCall /
    /// startOutgoingCall and the corresponding endCall.
    private(set) var activeCallUUID: UUID?

    /// Peer username associated with the active CallKit call (used to bridge
    /// CXAnswerCallAction / CXEndCallAction back to CallManager which keys
    /// state by username).
    private(set) var activePeer: String?

    /// True when the active call is a group call — controls which manager we
    /// dispatch CallKit actions to.
    private(set) var activeIsGroup: Bool = false

    private let provider: CXProvider
    private let callController = CXCallController()

    private override init() {
        let cfg = CXProviderConfiguration()
        cfg.localizedName = "Privixa"
        cfg.supportsVideo = true
        cfg.maximumCallGroups = 1
        cfg.maximumCallsPerCallGroup = 1
        cfg.supportedHandleTypes = [.generic]
        cfg.includesCallsInRecents = false  // privacy: don't leak call peers to system Recents
        if let icon = UIImage(named: "AppIcon")?.pngData() {
            cfg.iconTemplateImageData = icon
        }
        self.provider = CXProvider(configuration: cfg)
        super.init()
        provider.setDelegate(self, queue: nil)
    }

    /// Called by AppDelegate / PrixivaApp at launch — forces lazy CXProvider
    /// construction so VoIP pushes arriving in the first seconds after launch
    /// can be reported synchronously (PushKit requires reportIncomingCall
    /// within ~5 s of pushRegistry didReceiveIncomingPushWith or iOS will
    /// terminate the app and disable the VoIP token).
    ///
    /// Audit V1.0 — China App Store : CallKit is banned by MIIT regulation
    /// (2017) ; building with -D PRIVIXA_REGION_CN flips FeatureFlags.callKitEnabled
    /// to false and warmUp() becomes a no-op. The CXProvider singleton was
    /// still constructed at init time above, which we keep so a same-binary
    /// runtime toggle remains possible, but no PushKit registration is wired.
    func warmUp() {
        guard FeatureFlags.callKitEnabled else { return }
        _ = self.provider
    }

    // MARK: - Incoming

    /// Reports an incoming 1:1 or group call to the system. Called by
    /// VoIPPushManager.didReceiveIncomingPushWith and also (defensively) by
    /// MessageRouter when a call_invite arrives over the WebSocket while the
    /// app is in foreground.
    ///
    /// Returns the CallKit UUID issued for this call so the caller can wire it
    /// to its own state and call endCall later.
    @discardableResult
    func reportIncomingCall(from peer: String, hasVideo: Bool, isGroup: Bool,
                            completion: ((Error?) -> Void)? = nil) -> UUID {
        // If an incoming UUID was already issued for this peer (e.g. push then
        // websocket race), reuse it so we don't double-ring.
        if let existing = activeCallUUID, activePeer == peer {
            completion?(nil)
            return existing
        }
        let uuid = UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: peer)
        update.hasVideo = hasVideo
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsHolding = false
        update.supportsDTMF = false
        // AUDIT P1 (2026-05-31) — iOS records `localizedCallerName` to
        // /var/mobile/Library/CallKit/CallHistory.storedata. Recording
        // the raw Privixa username leaks the social graph to anyone
        // with device forensics access. Surface a generic label : the
        // user already knows who they're calling because they tapped
        // the friend's row in the app a moment ago.
        update.localizedCallerName = NSLocalizedString(
            "callkit.caller.privixa_contact",
            comment: "Generic CallKit caller label — avoids username leak"
        )
        _ = peer  // intentionally unused : route this name through the
                  // in-app UI (CallView), not the system call log.

        activeCallUUID = uuid
        activePeer = peer
        activeIsGroup = isGroup

        provider.reportNewIncomingCall(with: uuid, update: update) { error in
            // reportNewIncomingCall's completion fires on the CXProvider's
            // queue (passed as nil in init → system-managed) NOT on the
            // MainActor. Hop back so mutations stay actor-safe.
            Task { @MainActor in
                if error != nil {
                    // CallKit refused (DND, Focus, etc.) — clear state so a
                    // retry doesn't hit the "already active" guard.
                    CallKitProvider.shared.activeCallUUID = nil
                    CallKitProvider.shared.activePeer = nil
                    CallKitProvider.shared.activeIsGroup = false
                }
                completion?(error)
            }
        }
        return uuid
    }

    // MARK: - Outgoing

    /// Reports the start of an outgoing call to CallKit. Called by
    /// CallManager.startCall / GroupCallManager.startCall.
    func reportOutgoingCall(to peer: String, hasVideo: Bool, isGroup: Bool) -> UUID {
        let uuid = UUID()
        activeCallUUID = uuid
        activePeer = peer
        activeIsGroup = isGroup

        let handle = CXHandle(type: .generic, value: peer)
        let startAction = CXStartCallAction(call: uuid, handle: handle)
        startAction.isVideo = hasVideo
        startAction.contactIdentifier = peer

        let transaction = CXTransaction(action: startAction)
        callController.request(transaction) { _ in
            // Even if the request fails (rare — typically only if another VoIP
            // app holds the call session) we still track the UUID so endCall
            // teardown works.
        }
        // CallKit expects the host app to drive the "connecting" and
        // "connected" timestamps; we report connecting immediately, and
        // CallManager will call reportOutgoingConnected when the remote
        // answers.
        provider.reportOutgoingCall(with: uuid, startedConnectingAt: Date())
        return uuid
    }

    /// Notify CallKit that the remote side answered — flips the system UI
    /// from "Connecting…" to "Connected" with the running call duration.
    func reportOutgoingConnected() {
        guard let uuid = activeCallUUID else { return }
        provider.reportOutgoingCall(with: uuid, connectedAt: Date())
    }

    // MARK: - End

    /// Reports the end of the active call (remote hung up, network error, ICE
    /// failure, or user hang-up after CallKit answer). Called by CallManager /
    /// GroupCallManager whenever they tear down state.
    func reportCallEnded(reason: CXCallEndedReason = .remoteEnded) {
        guard let uuid = activeCallUUID else { return }
        provider.reportCall(with: uuid, endedAt: Date(), reason: reason)
        activeCallUUID = nil
        activePeer = nil
        activeIsGroup = false
    }

    /// Programmatically end the active call via the CallController (e.g.
    /// user taps in-app hang-up). The provider delegate's
    /// performEndCallAction will fire and tear down the managers.
    func endActiveCallViaController() {
        guard let uuid = activeCallUUID else { return }
        let endAction = CXEndCallAction(call: uuid)
        callController.request(CXTransaction(action: endAction)) { _ in }
    }
}

// MARK: - CXProviderDelegate

extension CallKitProvider: CXProviderDelegate {

    nonisolated func providerDidReset(_ provider: CXProvider) {
        // System reset (rare — e.g. CallKit daemon crash). Tear down both
        // managers from the main actor so any active call cleans up.
        Task { @MainActor [weak self] in
            guard let self else { return }
            if self.activeIsGroup {
                GroupCallManager.shared.leaveCall()
            } else {
                CallManager.shared.hangUp()
            }
            self.activeCallUUID = nil
            self.activePeer = nil
            self.activeIsGroup = false
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        // Outgoing call confirmed by CallKit. Audio session activation happens
        // in didActivate audioSession below — that's the moment WebRTC must
        // start capture/playback to be granted system call class priority.
        action.fulfill()
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        // User tapped Accept on the CallKit UI. Bridge to CallManager /
        // GroupCallManager without duplicating any of their state machines —
        // they own the WebRTC PeerConnection, the call key, signaling.
        Task { @MainActor [weak self] in
            guard let self else { action.fail(); return }
            if self.activeIsGroup {
                if let invite = GroupCallManager.shared.incomingInvite {
                    GroupCallManager.shared.acceptInvite(invite)
                    action.fulfill()
                } else {
                    action.fail()
                }
            } else if let peer = self.activePeer {
                CallManager.shared.acceptCall(from: peer)
                action.fulfill()
            } else {
                action.fail()
            }
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        // Either user tapped Decline on the incoming sheet, or user tapped
        // Hang Up during an active call. Both flow through CallManager.hangUp
        // / declineCall which sends the call_end envelope and tears down WebRTC.
        Task { @MainActor [weak self] in
            guard let self else { action.fail(); return }
            if self.activeIsGroup {
                if let invite = GroupCallManager.shared.incomingInvite {
                    GroupCallManager.shared.decline(invite)
                } else if GroupCallManager.shared.activeCall != nil {
                    GroupCallManager.shared.leaveCall()
                }
            } else {
                CallManager.shared.hangUp()
            }
            self.activeCallUUID = nil
            self.activePeer = nil
            self.activeIsGroup = false
            action.fulfill()
        }
    }

    nonisolated func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        Task { @MainActor [weak self] in
            guard let self else { action.fail(); return }
            if self.activeIsGroup {
                GroupCallManager.shared.isMuted = action.isMuted
            } else {
                CallManager.shared.isMuted = action.isMuted
            }
            action.fulfill()
        }
    }

    nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        // CallKit grants the app the system call audio session here. WebRTC's
        // AudioUnit will pick up the activated session automatically because
        // RTCAudioSession observes AVAudioSession notifications.
        // We still configure category/mode for completeness — if no manager has
        // had a chance to (e.g. very early VoIP push -> CallKit before our
        // configureAudioSession ran), this guarantees the correct routing.
        try? audioSession.setCategory(.playAndRecord,
                                      mode: .voiceChat,
                                      options: [.allowBluetoothHFP,
                                                .allowBluetoothA2DP,
                                                .mixWithOthers])
    }

    nonisolated func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        // Audio session returned to the system. CallManager / GroupCallManager
        // already deactivate in their endCall path so nothing to do here.
    }
}
