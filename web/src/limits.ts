// Constantes uniques des chiffres affichés par les écrans (benchmark M5) : les textes (fr.ts,
// en.ts) n'écrivent jamais ces nombres en dur, ils les reçoivent d'ici. Les mêmes valeurs
// sont imposées par le serveur ; limits.test.ts les compare au code Go.
import { CONTENT_MAX, MAX_ITEMS, TEXT_MAX, contentMaxOf, type Palier } from "./engine/pure";

/** CONTENT_MAX : exactement 2 Gio de données (spec §29.3) ; TEXT_MAX en points de code. */
export { CONTENT_MAX, MAX_ITEMS, TEXT_MAX };
/** Durées proposées, en heures, comptées à partir de la fin de l'envoi (spec §4). */
export const TTL_HOURS = [1, 6, 12, 24] as const;
export type TtlHours = (typeof TTL_HOURS)[number];
export const TTL_MAX_HOURS = 24;
/** Valeurs par défaut des options (UI §9.3). */
export const TTL_DEFAULT: TtlHours = 12;
export const OPENS_DEFAULT = 1;
/** Ouvertures au choix, de 1 à MAX_OPENS (spec §4), les mêmes pour toutes les offres depuis le
 * 3 décembre (D42-90 ; avant : gratuit 5, Plus 10, Pro 20). Le serveur refuse au-delà
 * (share.MaxOpens, même valeur). */
export const MAX_OPENS = 10;
/** Plus grand nombre d'ouvertures qu'un partage existant peut avoir : 10, l'ancienne limite. Sert seulement à vérifier les réponses du serveur, pour qu'un partage créé
 *  avant ce changement s'ouvre encore ; jamais pour en créer un. (D42-90 : 10 est aussi la
 *  limite de toutes les offres depuis le 3 décembre ; un partage Pro créé avant, à plus de
 *  10 ouvertures restantes, reste refusé ici : signalé au registre.) */
export const OPENS_SEEN_MAX = 20; // partages Pro créés à 20 ouvertures avant D42-90
/**
 * Mots de passe faux par connexion et par partage, avant que cette connexion soit bloquée pour lui
 * pendant PW_BLOCK_HOURS (décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 22 ;
 * server/internal/share/essais.go). Le partage n'est plus supprimé au 5ᵉ essai faux.
 */
export const PW_TRIES = 5;
/** Durée du blocage d'une connexion après PW_TRIES essais faux sur un partage (heures). */
export const PW_BLOCK_HOURS = 24;
/** Filet : au-delà de ce nombre d'essais faux au total, toutes connexions confondues, le partage est supprimé. */
export const PW_TRIES_TOTAL = 50;
/** Images plus grosses : non lues en mémoire pour le nettoyage des métadonnées (UI §9.2.6). */
export const STRIP_MAX = 50 * 1048576;
/** Longueur maximale d'un nom, en points de code (UI §9.2.4, même borne que cleanName). */
export const NAME_MAX = 120;
/** Nom du partage : longueur maximale en points de code après nettoyage, celle du
 *  moteur (manifest::TITLE_MAX, prouvée par engine/vectors/v2-titre.json). */
export const TITLE_MAX = 80;
/** Volume gratuit du jour, en Go (Gio), par connexion (D42-104 du 5 décembre : 4 Go par jour au
 *  lieu de 3 partages par jour ; limits.BytesPer64 du serveur), remis à zéro à minuit à Paris.
 *  Plus aucun nombre de partages par jour. */
export const GO_PAR_JOUR = 4;
/** Même plafond pour tout un réseau (limits.BytesPer48 du serveur : bloc IPv6 /48, 12 Go). Le
 *  serveur ne dit pas lequel des deux a refusé : le message cite les deux. */
export const GO_PAR_JOUR_RESEAU = 12;
/** Chaque partage gratuit compte au moins 10 Mo (Mio) dans le volume du jour, à la création comme
 *  après l'envoi (D42-104, 5 décembre ; limits.PartageMin du serveur) : au plus 409 partages
 *  gratuits par jour et par connexion. Ni les partages payants ni les pièces jointes des salons. */
export const PARTAGE_MIN = 10 * 1048576;
/** Envois en préparation (non finalisés) à la fois par connexion (spec §29.5 ; limits.PendingPer64). */
export const PENDING_MAX = 5;

/**
 * Formules payantes (spec §38.8.1, prix proposés de §38.8.2, sans TVA : franchise en base, D42-53 ; en euros) : présentées par une
 * seule ligne discrète du composeur et une feuille « Bientôt disponible » ; rien n'est en
 * vente tant que le paiement n'est pas ouvert. Le nombre d'éléments n'en fait pas
 * partie : MAX_ITEMS vaut pour toutes (D41-17). Aucune n'apporte de sécurité de plus (§38.9.0).
 * Ouvertures et tailles : voir la table ci-dessous.
 */
export type PaidTier = "plus" | "pro";
export const PAID: Readonly<Record<PaidTier, { bytes: number; ttlDays: readonly number[]; goMois: number; month: number; year: number }>> = {
  // Durées : Plus jusqu'à 3 jours, Pro 7 jours ; ouvertures : MAX_OPENS pour toutes les offres
  // (D42-90) ; Pro 20 Go par partage (30 avant D42-81).
  // goMois (D42-81) : Go par mois, de date à date, sans report ; D42-97 : comptés en jetons de
  // 10 Mo envoyés (offres.go, JetonsPeriod = goMois × 1 024 / 10) ; plus de nombre de partages.
  // D42-103 (5 décembre) : Plus 10 € le mois, 100 € l'an, 150 Go ; Pro 25 € le mois, 250 € l'an,
  // 300 Go (avant : Plus 15 € / 150 €, 100 Go ; Pro 25 € / 225 €).
  plus: { bytes: 10 * 1024 ** 3, ttlDays: [2, 3], goMois: 150, month: 10, year: 100 },
  pro: { bytes: 20 * 1024 ** 3, ttlDays: [2, 3, 7], goMois: 300, month: 25, year: 250 },
};

/**
 * Salons par offre (D42-87, tableau des offres du 3 décembre ; compte.limitesNeuf, limitesConfirme,
 * limitesPlus et limitesPro du serveur, comparés par limits.test.ts) : salons ouverts à la fois et
 * places par salon (créateur compris ; 20 = le plafond technique, sièges 0 à 19, `PLACES_MAX` de
 * salon/creation.ts ; le même pour toutes les offres depuis le 5 décembre 2026, décision du
 * propriétaire, D42-102 ; 10 plus tôt le même jour). Plus de nouveaux
 * salons par jour ni par mois (D42-78 et D42-86 retirés). `heures` : plus longue durée d'un salon
 * (décision du propriétaire du 6 décembre, campagne d'essais) : Gratuit 24 h, Plus 3 jours, Pro
 * 7 jours (compte.limites* du serveur, comparées par limits.test.ts ; DUREES, salon/creation.ts).
 */
export const SALONS: Readonly<Record<"free" | PaidTier, { ouverts: number; places: number; heures: number }>> = {
  free: { ouverts: 1, places: 20, heures: 24 },
  plus: { ouverts: 5, places: 20, heures: 72 },
  pro: { ouverts: 10, places: 20, heures: 168 },
};

/** Espace des fichiers envoyés dans les salons d'un compte, en Go (Gio), partagé entre
 *  tous ses salons, et au plus par salon (décision du propriétaire du 6 décembre ; serveur :
 *  salon.BudgetGratuit, BudgetPlus, BudgetPro et salon.Budget, comparés par limits.test.ts).
 *  Dit sous le comparatif des offres (offers.cmp.pieces), sans ligne de plus (D42-104). Messages
 *  et vocaux sans limite (décision du propriétaire du 6 décembre). */
export const PIECES_SALONS_GO: Readonly<Record<"free" | PaidTier, number>> = { free: 2, plus: 6, pro: 10 };
export const PIECES_PAR_SALON_GO = 2;

/** Appel gratuit d'un salon (D42-66, D42-91) : minutes par salon (fenêtre partagée, ouverte au
 *  premier décroché), puis minutes d'attente après leur fin (salon.AppelGratuitDuree et
 *  salon.AttenteGratuite du serveur, comparés par limits.test.ts). Plus et Pro : sans limite de
 *  durée. */
export const APPEL_GRATUIT_MIN = 2;
export const APPEL_ATTENTE_MIN = 30;
/** Plus et Pro : salons avec appels par jour, remis à zéro à minuit heure de Paris (décision du
 *  propriétaire du 6 décembre, campagne d'essais n° 30 ; paiement.AppelsParJour du serveur,
 *  comparé par limits.test.ts). Rien n'est décompté du volume de partage. */
export const APPELS_PAR_JOUR = { plus: 5, pro: 20 } as const;

/**
 * Limites d'un partage selon sa formule (conception du paiement §11) : données au plus, durées
 * proposées (heures) et ouvertures au plus. Mêmes valeurs que le serveur (share.Tier : MaxBucket,
 * TTLAllowed, MaxOpensOf ; limits.test.ts les compare au code Go).
 */
export type Formule = "free" | PaidTier;
export function limitesDe(f: Formule): { contentMax: number; ttlHours: readonly number[]; maxOpens: number; palier: Palier } {
  if (f === "free") return { contentMax: CONTENT_MAX, ttlHours: TTL_HOURS, maxOpens: MAX_OPENS, palier: 0 };
  const palier: Palier = f === "plus" ? 1 : 2;
  return { contentMax: contentMaxOf(palier), ttlHours: [...TTL_HOURS, ...PAID[f].ttlDays.map((d) => d * 24)], maxOpens: MAX_OPENS, palier };
}

/**
 * Durées maximales de capture dans l'interface (caméra et micro maison), en secondes : les mêmes
 * pour toutes les offres (D42-104 du 5 décembre ; avant : Plus 15 min et 2 h, Pro 30 min et 2 h,
 * jamais appliqués). Plafonds techniques : l'enregistrement vit en mémoire jusqu'au chiffrement
 * (vidéo à VIDEO_BPS : 5 min ≈ 94 Mo).
 */
export const CAPTURE_MAX_S: Readonly<{ video: number; voice: number }> = { video: 5 * 60, voice: 30 * 60 };

/**
 * Durée maximale d'un vocal enregistré dans un salon, en secondes : 10 min (spec §39.5, décision
 * du propriétaire du 5 décembre ; avant : CAPTURE_MAX_S.voice, 30 min, qui ne tenait dans aucun
 * palier vocal du serveur). À VOICE_BPS (128 kbit/s), 10 min font environ 9,6 Mo : ils tiennent
 * dans le plus grand palier vocal (160, PALIERS_VOCAUX, serveur VocalPaliers). La page d'envoi
 * garde CAPTURE_MAX_S.voice.
 */
export const SALON_VOCAL_MAX_S = 10 * 60;
