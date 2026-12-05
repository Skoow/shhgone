// Assemblage des segments d'une pièce du salon (spec salon v3 §3.4, §4.4) : chaque segment
// entier (en-tête, morceaux chiffrés de l'élément, morceau du manifeste, aléa ailleurs) est fait
// dans un tampon de 4 Mio au plus. Fonctions pures, sans moteur : le même code sert dans la page
// (repli) et dans le Worker de chiffrement des pièces (pieces.worker.ts).
//
// Décision du propriétaire du 6 décembre (campagne d'essais, SM-1) : le chiffrement d'une pièce
// se fait dans un Worker, pour que la conversation reste utilisable pendant l'envoi d'une vidéo
// (avant : jusqu'à 41 s sans réponse pour 97 Mo). La page ne reçoit que les segments chiffrés.
import { CHUNK_CT, HEADER, SEG_CHUNKS } from "../engine/pure";

/** Plage d'un élément dans le paquet (moteur : `pieces()`). */
export type Plage = { seg: number; from: number; chunks: number };

/** Ce que le moteur rend pour le paquet d'une pièce (sealFinal). */
export type Fin = { bucket: number; header: Uint8Array; tail: Uint8Array };

export const segments = (bucket: number): number => Math.ceil(bucket / SEG_CHUNKS);
export const chunksDuSegment = (bucket: number, n: number): number => Math.min(SEG_CHUNKS, bucket - n * SEG_CHUNKS);

export function alea(b: Uint8Array<ArrayBuffer>): void {
  for (let o = 0; o < b.length; o += 65536) crypto.getRandomValues(b.subarray(o, Math.min(b.length, o + 65536)));
}

/**
 * Segment `s` du paquet : aléa, puis les plages chiffrées qui y tombent, l'en-tête (segment 0)
 * et le morceau du manifeste (dernier morceau). `chiffrer(j)` : plage j chiffrée (une fois).
 */
export async function assembler(s: number, fin: Fin, plages: readonly Plage[], chiffrer: (j: number) => Promise<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(s) || s < 0 || s >= segments(fin.bucket)) throw new Error("segment_invalide");
  const base = s === 0 ? HEADER : 0;
  const buf = new Uint8Array(base + chunksDuSegment(fin.bucket, s) * CHUNK_CT);
  alea(buf);
  // Une pièce qui commence au morceau 0 du paquet porte d'abord 48 octets nuls (la place de
  // l'en-tête, engine/core/src/elements.rs) : elle est posée à l'octet 0, l'en-tête ensuite.
  for (const [j, p] of plages.entries()) if (p.seg === s) buf.set(await chiffrer(j), s === 0 && p.from === 0 ? 0 : base + p.from * CHUNK_CT);
  if (s === 0) buf.set(fin.header, 0);
  const dernier = fin.bucket - 1;
  if (Math.floor(dernier / SEG_CHUNKS) === s) buf.set(fin.tail, base + (dernier - s * SEG_CHUNKS) * CHUNK_CT);
  return buf;
}

// --- Messages entre la page et le Worker --------------------------------------------------------

/** Page → Worker. Un Worker neuf par pièce, arrêté par la page après la graine ou à l'abandon. */
export type Demande = { t: "preparer"; module: WebAssembly.Module; blob: Blob; nom: string; mime: string } | { t: "segment"; s: number } | { t: "graine" };

/** Worker → page. `code` : refus du moteur (« trop_gros »…) ou « chiffrement_echec ». */
export type Reponse = { t: "pret"; bucket: number } | { t: "segment"; s: number; buf: Uint8Array<ArrayBuffer> } | { t: "graine"; r: Uint8Array<ArrayBuffer> } | { t: "erreur"; code: string };

/** Refus du moteur rendus tels quels à la page ; toute autre erreur devient « chiffrement_echec ». */
export const REFUS_MOTEUR: ReadonlySet<string> = new Set(["trop_gros", "lecture_incomplete", "manifeste_trop_gros", "entree_invalide", "segment_invalide"]);

export function codeErreur(e: unknown): string {
  return e instanceof Error && !(e instanceof WebAssembly.RuntimeError) && REFUS_MOTEUR.has(e.message) ? e.message : "chiffrement_echec";
}
