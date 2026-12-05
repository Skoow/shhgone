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
/** Mots de passe faux avant destruction (spec §4). */
export const PW_TRIES = 5;
/** Images plus grosses : non lues en mémoire pour le nettoyage des métadonnées (UI §9.2.6). */
export const STRIP_MAX = 50 * 1048576;
/** Longueur maximale d'un nom, en points de code (UI §9.2.4, même borne que cleanName). */
export const NAME_MAX = 120;
/** Nom du partage : longueur maximale en points de code après nettoyage, celle du
 *  moteur (manifest::TITLE_MAX, prouvée par engine/vectors/v2-titre.json). */
export const TITLE_MAX = 80;
/** Partages gratuits créés par jour et par connexion (spec §24 ; limits.CreatesPer64 du serveur). */
export const CREATES_PER_DAY = 3;
/** Même plafond pour tout un réseau (limits.CreatesPer48 du serveur : bloc IPv6 /48). Le serveur
 *  ne dit pas lequel des deux a refusé : le message cite les deux. */
export const CREATES_PER_DAY_NETWORK = 10;
/** Envois en préparation (non finalisés) à la fois par connexion (spec §29.5 ; limits.PendingPer64). */
export const PENDING_MAX = 2;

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
 * salons par jour ni par mois (D42-78 et D42-86 retirés) ; la durée d'un salon (24 h) est la même
 * pour tous et la nouvelle durée (Plus, Pro) n'est qu'un avantage dit en texte.
 */
export const SALONS: Readonly<Record<"free" | PaidTier, { ouverts: number; places: number }>> = {
  free: { ouverts: 1, places: 20 },
  plus: { ouverts: 5, places: 20 },
  pro: { ouverts: 10, places: 20 },
};

/** Appel gratuit d'un salon (D42-66, D42-91) : minutes par appel, puis minutes d'attente avant le
 *  suivant dans le même salon (salon.AppelGratuitDuree et salon.AttenteGratuite du serveur,
 *  comparés par limits.test.ts). Plus et Pro : sans limite. */
export const APPEL_GRATUIT_MIN = 2;
export const APPEL_ATTENTE_MIN = 30;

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
 * Durées maximales de capture dans l'interface (caméra et micro maison), en secondes, par
 * formule. Plafonds techniques : l'enregistrement vit
 * en mémoire jusqu'au chiffrement (vidéo à VIDEO_BPS : 5 min ≈ 94 Mo, 30 min ≈ 560 Mo).
 */
export type CaptureTier = "free" | PaidTier;
export const CAPTURE_MAX_S: Readonly<Record<CaptureTier, { video: number; voice: number }>> = {
  free: { video: 5 * 60, voice: 30 * 60 },
  plus: { video: 15 * 60, voice: 2 * 3600 },
  pro: { video: 30 * 60, voice: 2 * 3600 },
};
/** Formule en vigueur : aucune offre payante n'est active, seule la limite gratuite s'applique. */
export const CAPTURE_TIER: CaptureTier = "free";
/**
 * « Avec Plus : jusqu'à … » sous l'enregistrement : jamais tant que la capture applique la limite
 * gratuite à tous (CAPTURE_TIER) : ce serait promettre ce qui n'est pas codé (relecture du
 * 30 novembre). À passer à vrai le jour où la formule du pass fixe la durée.
 */
export const CAPTURE_UPSELL: boolean = false;
