// Fichiers de la messagerie dans les essais (format commun, engine/core) : sceller et relire un
// paquet par le moteur WebAssembly des essais (engine/salon-wasm), avec WebCrypto pour l'aléa et
// l'AES-256-GCM (provider.ts). L'app le fait par le même moteur, en Rust natif.
import * as wasm from "./pkg/shhdrop_salon_wasm.js";
import { createProvider } from "./provider";
import { moduleSalon } from "./salon";

type Bytes = Uint8Array<ArrayBuffer>;

// Format (docs/conception/specs/2026-11-03-shhdrop-design.md §29.3).
export const SEG_CHUNKS = 64, CHUNK_CT = 65552, HEADER = 48;

/** Fichier scellé : segments dans l'ordre, tels qu'ils partent, et sa graine R. */
export async function sceller(f: { nom: string; mime: string; octets: Bytes }): Promise<{ morceaux: number; segments: Bytes[]; r: Bytes }> {
  const { a } = await moduleSalon();
  const s = await a(() => wasm.scellerFichier(createProvider(), f.nom, f.mime, f.octets));
  const tout = new Uint8Array(HEADER + s.morceaux * CHUNK_CT);
  for (let o = 0; o < tout.length; o += 65536) crypto.getRandomValues(tout.subarray(o, o + 65536));
  // La plage du morceau 0 commence par la place de l'en-tête (engine/core/src/elements.rs).
  for (const x of s.plages) {
    const m = x.seg * SEG_CHUNKS + x.from;
    tout.set(x.octets, m === 0 ? 0 : HEADER + m * CHUNK_CT);
  }
  tout.set(s.entete, 0);
  tout.set(s.fin, tout.length - CHUNK_CT);
  const segments: Bytes[] = [];
  for (let o = 0, n = HEADER + SEG_CHUNKS * CHUNK_CT; o < tout.length; o = n, n += SEG_CHUNKS * CHUNK_CT) segments.push(tout.slice(o, n));
  return { morceaux: s.morceaux, segments, r: s.r as Bytes };
}

/** Relit l'unique fichier d'un paquet : engagement vérifié contre R, puis chaque morceau. */
export async function lireFichier(segment: (n: number) => Promise<Bytes>, morceaux: number, r: Bytes): Promise<{ nom: string; mime: string; octets: Bytes }> {
  const { a } = await moduleSalon();
  return (await a(() => wasm.lireFichier(createProvider(), r, morceaux, segment))) as { nom: string; mime: string; octets: Bytes };
}
