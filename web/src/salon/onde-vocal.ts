// Onde d'un message vocal reçu ou envoyé (demande du propriétaire du 9 décembre, I2) : calculée
// sur l'appareil à partir de l'audio DÉJÀ déchiffré (adresse blob: de la pièce), par
// decodeAudioData d'un OfflineAudioContext : aucun son n'est joué par Web Audio, aucune sortie
// audio n'est ouverte (iPhone : la sortie des appels n'en dépend pas, parole.test.ts). Rien n'est
// envoyé, le format des messages ne change pas. Échec du décodage (format non pris en charge par
// ce navigateur) : null, l'écran montre une onde plate.
import { SALON_VOCAL_MAX_S } from "../limits";

/**
 * Durée au plus d'un vocal dont l'onde est calculée : décodé, le son prend environ 10 Mo par
 * minute, et 16 Mo d'audio très compressé peuvent durer des heures (page tuée). Au-delà, onde plate.
 */
export const ONDE_MAX_MS = (SALON_VOCAL_MAX_S + 5) * 1000;

/** Barres de l'onde d'une bulle vocale (40 à 60 demandées : 48). */
export const BARRES_VOCAL = 48;
/** Hauteur minimale d'une barre (silence) : la barre reste visible. */
export const PLANCHER = 0.08;

type Decodeur = { decodeAudioData(b: ArrayBuffer): Promise<{ numberOfChannels: number; length: number; getChannelData(c: number): Float32Array }> };
export type FabriqueDecodeur = () => Decodeur | null;

/** OfflineAudioContext (jamais AudioContext : rien n'est joué, aucune sortie n'est ouverte). */
const parDefaut: FabriqueDecodeur = () => {
  const g = globalThis as unknown as { OfflineAudioContext?: new (c: number, l: number, r: number) => Decodeur; webkitOfflineAudioContext?: new (c: number, l: number, r: number) => Decodeur };
  const C = g.OfflineAudioContext ?? g.webkitOfflineAudioContext;
  if (!C) return null;
  try {
    return new C(1, 1, 44_100);
  } catch {
    return null;
  }
};

/**
 * Barres (0 à 1) d'échantillons mono : niveau efficace (RMS) de chaque tranche, rapporté à la
 * tranche la plus forte, avec un plancher. Pur.
 */
export function barresDe(echantillons: Float32Array, barres: number = BARRES_VOCAL): number[] {
  const n = echantillons.length;
  if (n === 0 || barres <= 0) return new Array<number>(Math.max(0, barres)).fill(PLANCHER);
  const rms: number[] = [];
  for (let b = 0; b < barres; b++) {
    const a = Math.floor((b * n) / barres);
    const z = Math.max(a + 1, Math.floor(((b + 1) * n) / barres));
    let s = 0;
    for (let i = a; i < z && i < n; i++) s += echantillons[i]! * echantillons[i]!;
    rms.push(Math.sqrt(s / (z - a)));
  }
  const max = Math.max(...rms);
  if (!(max > 0)) return rms.map(() => PLANCHER);
  return rms.map((r) => Math.max(PLANCHER, Math.min(1, r / max)));
}

/** Mélange les canaux en un seul (moyenne). */
function mono(b: { numberOfChannels: number; length: number; getChannelData(c: number): Float32Array }): Float32Array {
  if (b.numberOfChannels <= 1) return b.getChannelData(0);
  const out = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i]! += d[i]! / b.numberOfChannels;
  }
  return out;
}

/** Onde des octets audio déchiffrés ; null si ce navigateur ne sait pas les décoder. */
export async function ondeDesOctets(octets: ArrayBuffer, barres: number = BARRES_VOCAL, fabrique: FabriqueDecodeur = parDefaut): Promise<number[] | null> {
  const d = fabrique();
  if (!d) return null;
  try {
    return barresDe(mono(await d.decodeAudioData(octets)), barres);
  } catch {
    return null;
  }
}

/** Onde d'une adresse blob: (pièce déjà déchiffrée en mémoire) ; null en cas d'échec. */
export async function ondeDeLAdresse(url: string, barres: number = BARRES_VOCAL, fabrique: FabriqueDecodeur = parDefaut): Promise<number[] | null> {
  if (!url.startsWith("blob:")) return null; // jamais une adresse du réseau
  try {
    return await ondeDesOctets(await (await fetch(url)).arrayBuffer(), barres, fabrique);
  } catch {
    return null;
  }
}
