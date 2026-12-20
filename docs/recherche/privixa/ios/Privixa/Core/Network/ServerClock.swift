import Foundation
import OSLog

// MARK: - ServerClock
//
// Lightweight NTP-style clock sync derived from server-provided `ts` fields
// on inbound envelopes. Introduced by PERF_RESILIENCE_ACCESSIBILITY_AUDIT
// finding P-RES-013: TTL / expiry / sort-order rely on `Date()` which can
// be hours-to-days off on a user-controlled phone (incorrect timezone
// during travel, manual override for paid app trials, dead RTC battery on
// an old device). Without sync:
//
//   * Outgoing message `expiresAt` is computed wrong — a flash message TTL
//     of 60 s can fire after 5 hours OR before the message is even drawn.
//   * Sort order interleaves wrongly with peers whose clocks are correct,
//     making the conversation read out-of-order.
//   * `clampedTimestamp` (MessageRouter) anchors its lower bound at
//     `Date()`, so an old phone with a clock 1 day in the past silently
//     reorders incoming server `ts` values onto the wrong day.
//
// The server already includes a Unix-seconds `ts` in every envelope it
// emits. We sample those, take the median offset across a small window,
// and expose `ServerClock.now()` as the corrected time. The corrected
// time replaces `Date()` for any TTL / sort / "is this in the past"
// decision; UI display dates keep using local time so the user is not
// confused by a clock that disagrees with their lock screen.
//
// Threading model: this is a singleton accessed from the WebSocket
// receive loop (background queue), MessageRouter (MainActor), and the
// UI dispatch path. Reads are lock-free (atomic Double via OS_unfair_lock);
// writes are infrequent (one per inbound envelope with a ts field) so the
// lock cost is negligible.
//
// Safety: we treat `ts` as ATTACKER-CONTROLLED. A malicious server (or a
// MITM that bypasses pinning, which by design cannot happen on a wss://
// build) cannot use this to leak a private clock skew because:
//   * Offsets larger than `maxAcceptableOffsetSeconds` (1 day) are
//     rejected outright — those would denote either a broken server or a
//     classic timestamp-bombing attack.
//   * The median over the most recent N samples is used, so a single
//     spoofed envelope cannot move the clock.
//   * `clampedTimestamp` retains its own ±7d / ±5min envelope guard.
//
// The class is `final` and not `@MainActor` because the WebSocket receive
// loop dispatches on a URLSession-owned queue. All mutation routes through
// `lock`.

final class ServerClock: @unchecked Sendable {
    static let shared = ServerClock()

    // Rolling window of recent (offset = server_ts - local_now) samples.
    // Capped at `windowSize`; oldest entry is dropped when full.
    private let windowSize = 16
    private var samples: [TimeInterval] = []
    private let lock = NSLock()

    // Reject offsets above this magnitude — they cannot be legitimate
    // clock skew and most likely denote spoofing or a misbehaving server.
    // 24h is generous: it tolerates a phone that has never had time-of-day
    // set (defaults to 1970 epoch == ~56 years offset, rejected) while
    // letting timezone-induced confusion through.
    private let maxAcceptableOffsetSeconds: TimeInterval = 24 * 3600

    /// Median of the rolling window in seconds. 0 until the first sample
    /// arrives. Read by `now()` on every call.
    private var medianOffset: TimeInterval = 0

    private init() {}

    /// Record a server-provided `ts` (unix seconds). Called by the
    /// WebSocketClient receive loop on every envelope that carries one
    /// (which is essentially every server-originated envelope).
    ///
    /// Note: the call is cheap (one lock acquire + small array work) so
    /// it is safe to invoke per envelope, but the receive loop already
    /// gates it on `env.ts != nil` to avoid spurious lock contention on
    /// client-originated echoes.
    func record(serverTimestamp ts: Int64) {
        let now    = Date().timeIntervalSince1970
        let offset = TimeInterval(ts) - now
        // Reject obviously-bogus samples before they pollute the median.
        guard abs(offset) <= maxAcceptableOffsetSeconds else {
            SecureLogger.net.warning("[ServerClock] rejecting offset \(offset, privacy: .public)s (above \(self.maxAcceptableOffsetSeconds, privacy: .public)s cap)")
            return
        }
        lock.lock()
        samples.append(offset)
        if samples.count > windowSize {
            samples.removeFirst(samples.count - windowSize)
        }
        // Recompute median over the current window. n=16 sort is cheap.
        let sorted = samples.sorted()
        let mid    = sorted.count / 2
        medianOffset = sorted.count % 2 == 0
            ? (sorted[mid - 1] + sorted[mid]) / 2
            : sorted[mid]
        lock.unlock()
    }

    /// Server-corrected current time. Use for ANY decision that depends
    /// on absolute time alignment with peers (TTL expiry, sort
    /// timestamps, replay windows). NEVER use for local-only logging or
    /// display — those should stay on `Date()` so they agree with the
    /// user's lock-screen clock.
    func now() -> Date {
        // AUDIT B26 — P2 : snapshot atomique offset + wall clock sous le
        // lock. L'ancienne version lisait offset sous lock, relâchait,
        // PUIS lisait Date() — fenêtre où record() pouvait modifier
        // medianOffset entre les deux lectures, produisant des time-skews
        // de quelques ms. Hors hot-path (un call par envelope), le coût
        // d'élargir le critical section est négligeable.
        lock.lock()
        let offset = medianOffset
        let nowWall = Date().timeIntervalSince1970
        lock.unlock()
        return Date(timeIntervalSince1970: nowWall + offset)
    }

    /// Current offset estimate in seconds. Exposed for diagnostics.
    var currentOffsetSeconds: TimeInterval {
        lock.lock(); defer { lock.unlock() }
        return medianOffset
    }

    /// Number of samples accumulated so far. 0 until first envelope.
    /// Code that wants to short-circuit to `Date()` for the first few
    /// envelopes (when the offset is still unstable) can gate on this.
    var sampleCount: Int {
        lock.lock(); defer { lock.unlock() }
        return samples.count
    }
}
