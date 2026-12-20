import UserNotifications

// NotificationServiceExtension — runs when a push arrives before display.
//
// Privacy model (sealed-sender):
//   The server does NOT know who sent what — message envelopes are encrypted
//   and the server only sees the recipient.  Notifications must NEVER reveal:
//     • sender username
//     • message preview / body text
//     • group name
//
//   We unconditionally overwrite title/subtitle/body with generic strings,
//   regardless of what the server payload contains.  A compromised or rogue
//   server cannot leak identity or content through push notifications.
//
// Key retrieval:
//   Rich-notification decryption (if ever added) MUST fetch keys from the
//   shared Keychain App Group — never from the notification payload itself.

final class NotificationService: UNNotificationServiceExtension {

    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttemptContent: UNMutableNotificationContent?

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        self.contentHandler = contentHandler

        guard let mutable = request.content.mutableCopy() as? UNMutableNotificationContent else {
            // Fallback: build a blank mutable copy rather than passing server content through
            let blank = UNMutableNotificationContent()
            blank.title = NSLocalizedString("app.name", bundle: .main, comment: "App name")
            blank.body  = NSLocalizedString("notification.new_message", bundle: .main,
                                            comment: "Lock-screen body — intentionally vague")
            contentHandler(blank)
            return
        }
        bestAttemptContent = mutable

        // Determine notification type from the opaque data field (never from title/body)
        let notifType = request.content.userInfo["type"] as? String ?? "message"

        // ALWAYS overwrite title, subtitle, body — never trust server-supplied strings.
        // Strings are looked up in the main bundle so the user's chosen language is
        // honoured even though this extension runs in a separate process.
        mutable.title    = NSLocalizedString("app.name", bundle: .main, comment: "App name")
        mutable.subtitle = ""

        // AUDIT B19 — clear ALL leak-prone fields. Le serveur n'utilise
        // pas ces champs aujourd'hui mais un fork ou un attaquant
        // compromettant le serveur pourrait y mettre :
        // - threadIdentifier : ID stable utilisé par iOS pour grouper
        //   les notifs — révélerait l'expéditeur dans le centre de
        //   notifs (deux notifs du même sender groupées).
        // - categoryIdentifier : actions personnalisées dérivées du
        //   contenu.
        // - attachments : URLs ou data inline (image preview, etc.).
        // - targetContentIdentifier : pour app handoff entre vues —
        //   pourrait contenir un msgID.
        // - filterCriteria (iOS 15+) : règles Focus Mode.
        // On nuke tout — pas besoin de ces métadonnées pour la notif
        // générique qu'on affiche.
        mutable.threadIdentifier = ""
        mutable.categoryIdentifier = ""
        mutable.attachments = []
        mutable.targetContentIdentifier = nil
        if #available(iOS 15.0, *) {
            mutable.filterCriteria = nil
        }

        switch notifType {
        case "call_invite":
            // No caller name on the lock screen — just alert the user to an incoming call
            mutable.body  = NSLocalizedString("notification.incoming_call", bundle: .main,
                                              comment: "Lock-screen body — incoming call")
            mutable.sound = .defaultCritical
        case "message":
            mutable.body = NSLocalizedString("notification.new_message", bundle: .main,
                                             comment: "Lock-screen body — generic new message")
        case "identity_rotation":
            // V1.0 audit V2 — ghost-device alert. The server fires this push
            // type when our account's identity key just rotated on a NEW
            // device. The user MUST see this on the lock screen so they
            // notice an unauthorized rotation (the red-team audit's
            // "operator-forced ghost device" vector) ; for a legitimate
            // recovery they confirmed themselves, the notice is harmless
            // — they know they just registered the new device.
            mutable.body  = NSLocalizedString("notification.identity_rotation", bundle: .main,
                                              comment: "Lock-screen body — new device registered, action required")
            mutable.sound = .defaultCritical
        default:
            mutable.body = NSLocalizedString("notification.generic", bundle: .main,
                                             comment: "Lock-screen body — generic notification")
        }

        contentHandler(mutable)
    }

    override func serviceExtensionTimeWillExpire() {
        guard let handler = contentHandler, let content = bestAttemptContent else { return }
        content.title    = NSLocalizedString("app.name", bundle: .main, comment: "App name")
        content.subtitle = ""
        content.body     = NSLocalizedString("notification.new_message", bundle: .main,
                                             comment: "Lock-screen body — generic new message")
        handler(content)
    }
}
