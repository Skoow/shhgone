import UIKit
import UniformTypeIdentifiers

// ClipboardGuard — clears sensitive content from clipboard after a short window.
//
// Audit P1-019:
//   The previous implementation relied on `DispatchQueue.main.asyncAfter(... 90s)`
//   to clear the clipboard. iOS suspends app processes within ~30 s of
//   backgrounding, so the timer routinely never fires — the secret remained
//   on the system pasteboard (and was synced to other Apple devices via
//   Universal Clipboard) until something else displaced it.
//
//   Switching to `UIPasteboard.setItems(..., options: [.expirationDate])`
//   delegates the timer to iOS itself: the system enforces the expiry even
//   while the Privixa process is suspended or killed.
//
//   `.localOnly = true` additionally suppresses Universal Clipboard sync so
//   the secret never leaves the device it was copied on.
//
//   A 90-second TTL is preserved for parity with the prior behaviour.
//   The fallback `cancelPending()` path is kept so callers can wipe the
//   clipboard immediately on duress / security wipes — that path uses a
//   synchronous mutate that runs while the app is foreground.
enum ClipboardGuard {

    // AUDIT B20 — réduction TTL pasteboard de 90s → 60s. 90s était la
    // valeur "parité avec ancien code" qui était lui-même trop laxe.
    // Signal utilise 30s pour les contenus sensibles, banques 60s pour
    // les codes OTP. On s'aligne sur 60s par défaut. Les call-sites
    // sensibles (recovery code, wallet seed) peuvent passer leur propre
    // TTL via setItems direct s'ils ont besoin de plus court.
    private static let lifetime: TimeInterval = 60

    /// Copy `content` to the system pasteboard and have iOS auto-clear it
    /// after `lifetime` seconds, even if the app is suspended.
    /// Marked `localOnly` so the secret is not synced across Apple devices.
    static func scheduleClear(for content: String) {
        let item: [String: Any] = [UTType.utf8PlainText.identifier: content]
        let options: [UIPasteboard.OptionsKey: Any] = [
            .expirationDate: Date().addingTimeInterval(lifetime),
            .localOnly:      true,
        ]
        UIPasteboard.general.setItems([item], options: options)
    }

    /// Wipe the pasteboard immediately. Used by duress / security-wipe flows.
    static func cancelPending() {
        UIPasteboard.general.items = []
    }
}
