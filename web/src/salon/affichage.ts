// Type du Blob d'une pièce du salon montrée dans la page : jamais le type
// annoncé par l'expéditeur tel quel. Une adresse blob: hérite de l'origine du site ; un
// « video/… » qui serait en fait text/html ou image/svg+xml, ouvert dans un onglet, s'y
// exécuterait. Mêmes tables que les partages (viewers/blobs.ts, TYPE_SUR).
import { safeBlobType } from "../viewers/blobs";
import type { PieceInfo } from "./conversation";

/**
 * Images montrées dans le salon (jamais SVG, spec §39.5 et UI §12.4). AVIF, décodé par tous les
 * navigateurs actuels, depuis la décision du propriétaire du 6 décembre (campagne d'essais, SM-13).
 */
export const IMAGES_SURES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
/**
 * Photos HEIC et HEIF (appareil photo de l'iPhone, SM-13) : rangées en « photo » comme dans les
 * apps natives à venir, montrées là où le navigateur sait les décoder (Safari) ; ailleurs, l'image
 * ne se décode pas (`imageIllisible`) et la bulle dit de l'enregistrer.
 */
export const IMAGES_A_ESSAYER: ReadonlySet<string> = new Set(["image/heic", "image/heif"]);

/** Sorte d'une pièce envoyée, d'après son type (même tri que les apps : photo, vidéo, fichier). */
export function sorteDe(mime: string): "image" | "video" | "fichier" {
  const m = mime.split(";")[0]!.trim().toLowerCase();
  if (IMAGES_SURES.has(m) || IMAGES_A_ESSAYER.has(m)) return "image";
  if (m.startsWith("video/")) return "video";
  return "fichier";
}

/**
 * Limite de trames du serveur atteinte (0x0B, places-durée : « Doucement, réessayez dans N s ») :
 * secondes à afficher avant que l'envoi en attente reparte tout seul (client.ts), ou null quand
 * il n'y a rien à dire. `jusquaMs` : heure de la nouvelle tentative (null : aucune).
 */
export function ralentiRestant(jusquaMs: number | null, maintenantMs: number): number | null {
  if (jusquaMs === null || maintenantMs >= jusquaMs) return null;
  return Math.max(1, Math.ceil((jusquaMs - maintenantMs) / 1000));
}

/** Délais d'effacement après lecture, par règle (moteur, effacement.rs). */
export const DELAIS_MS = { 1: 30_000, 2: 300_000, 3: 3_600_000 } as const;
/** Temps restant affiché : l'horloge de l'écran, en retard de quelques secondes, ne dépasse jamais le délai de la règle. */
export function resteRebours(finMs: number, maintenantMs: number, regle: keyof typeof DELAIS_MS): number {
  return Math.min(finMs - maintenantMs, DELAIS_MS[regle]);
}

/** Type sûr du Blob affiché, ou null : rien n'est montré (seulement « Enregistrer »). */
export function typeAffichage(sorte: PieceInfo["sorte"], mime: string): string | null {
  const m = mime.split(";")[0]!.trim().toLowerCase();
  if (sorte === "image") return IMAGES_SURES.has(m) || IMAGES_A_ESSAYER.has(m) ? m : null;
  if (sorte === "vocal") return safeBlobType("audio", m);
  if (sorte === "video") return safeBlobType("video", m);
  return null;
}

/**
 * Dernière connexion d'un participant hors ligne (v3 §14.1), dite « vu il y a 12 min » :
 * `derniereMin` est l'heure que le serveur joint déjà à `0x07` et à l'accueil `0x0D` (minutes
 * Unix, arrondies à la minute inférieure ; 0 = inconnue). Rien d'autre n'est lu ni envoyé.
 * Moins d'une minute (ou horloge de l'appareil en retard) : « à l'instant » ; moins d'une heure :
 * minutes ; moins de 24 h : heures ; au-delà : null (l'écran dit le jour et l'heure, §14.1).
 */
export type VuIlYa = { k: "instant" } | { k: "min"; n: number } | { k: "h"; n: number };
export function vuIlYa(derniereMin: number, maintenantMs: number): VuIlYa | null {
  if (!(derniereMin > 0)) return null;
  const min = Math.floor((maintenantMs - derniereMin * 60_000) / 60_000);
  if (min < 1) return { k: "instant" };
  if (min < 60) return { k: "min", n: min };
  if (min < 24 * 60) return { k: "h", n: Math.floor(min / 60) };
  return null;
}
