import Foundation
import AudioToolbox

// MARK: - ContactNotificationSound
//
// Sons de notification personnalisables par contact. Stockes localement
// (ConversationSettings.notificationSoundRaw). Joues UNIQUEMENT quand
// l'app est ouverte et qu'un message arrive dans une conversation autre
// que celle actuellement consultee.
//
// PRIVACY NOTE :
//   - Sur ecran de verrouillage / app fermee, le son reste generique car
//     l'extension NotificationService ne sait pas qui envoie le message
//     (sealed sender). C'est volontaire — joue un son perso reviendrait
//     a leaker l'identite du sender via l'audio.
//   - Pour V1.1 on pourra ajouter un "sound bucket" derivable cote client
//     a partir d'un hash rotatif sender_pubkey || user_secret, qui groupe
//     les contacts en 16 buckets — assez d'entropie pour personaliser sans
//     fuiter individuellement.
//
// IMPLEMENTATION :
//   - Utilise AudioServicesPlaySystemSoundID avec les SystemSoundID iOS
//     embarques (pas de fichier asset a maintenir).
//   - Liste de 8 sons distincts + silent + default.

enum ContactNotificationSound: String, Codable, CaseIterable, Identifiable {
    case `default` = "default"
    case bell      = "bell"
    case chime     = "chime"
    case glass     = "glass"
    case popcorn   = "popcorn"
    case tritone   = "tritone"
    case anticipate = "anticipate"
    case suspense  = "suspense"
    case silent    = "silent"

    var id: String { rawValue }

    /// Nom affiche dans le picker. Localisable via la cle returned.
    var localizedKey: String {
        "notif.sound.\(rawValue)"
    }

    /// SystemSoundID iOS — defini dans /System/Library/Audio/UISounds/.
    /// Liste : https://github.com/TUNER88/iOSSystemSoundsLibrary
    var systemSoundID: SystemSoundID? {
        switch self {
        case .default:   return 1007   // SMS recu 1
        case .bell:      return 1013   // Tritone
        case .chime:     return 1015   // Voicemail
        case .glass:     return 1057   // Glass
        case .popcorn:   return 1306   // Popcorn
        case .tritone:   return 1023   // Bell
        case .anticipate: return 1030  // Anticipate
        case .suspense:  return 1314   // Suspense
        case .silent:    return nil    // pas de son
        }
    }

    /// Joue le son en foreground. No-op si silent.
    func play() {
        guard let id = systemSoundID else { return }
        AudioServicesPlaySystemSound(id)
    }
}

// MARK: - ContactSoundManager
//
// Petit helper pour jouer le son personalise associe a un contact / groupe.

enum ContactSoundManager {

    /// Joue le son configure pour `partner`. Si aucun son custom, ne joue
    /// rien (le systeme jouera son banner default).
    @MainActor
    static func playSound(for partner: String) {
        let settings = ConversationSettingsStore.shared.settings(for: partner)
        guard let raw = settings.notificationSoundRaw,
              let sound = ContactNotificationSound(rawValue: raw) else {
            return
        }
        sound.play()
    }
}
