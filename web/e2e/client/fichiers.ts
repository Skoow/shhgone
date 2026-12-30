// Fichiers de la messagerie dans les essais (format commun, engine/core) : sceller et relire un
// paquet par le moteur WebAssembly, avec WebCrypto pour l'aléa et l'AES-256-GCM (provider.ts).
// L'app le fait par le même moteur, en Rust natif.
import { loadEngine } from "../../src/engine/load";
import type { JsReader } from "../../src/engine/pkg/shhdrop_wasm.js";
import { createProvider } from "./provider";

type Bytes = Uint8Array<ArrayBuffer>;

// Format (docs/conception/specs/2026-11-03-shhdrop-design.md §29.3).
export const SEG_CHUNKS = 64, CHUNK_CT = 65552, HEADER = 48;

/** Fichier scellé : segments dans l'ordre, tels qu'ils partent, et sa graine R. */
export async function sceller(f: { nom: string; mime: string; octets: Bytes }): Promise<{ morceaux: number; segments: Bytes[]; r: Bytes }> {
  const { wasm } = await loadEngine();
  const p = createProvider();
  const graine = await wasm.newSeed(p);
  const el = await wasm.elementSealer(p, f.octets.length, 0, 0);
  const plages: { seg: number; from: number; octets: Uint8Array }[] = [];
  for (const [j, x] of (el.pieces() as { seg: number; from: number }[]).entries()) {
    const [lo, hi] = el.range(j) as unknown as [number, number];
    plages.push({ ...x, octets: await el.piece(j, f.octets.slice(lo, hi)) });
  }
  const fin = (await wasm.sealFinal([{ kind: "file", name: f.nom, mime: f.mime, size: f.octets.length, first: 0, sealer: el.id }], await wasm.contentKeys(graine), undefined, undefined, undefined, 0, false)) as { bucket: number; header: Bytes; tail: Bytes };
  const tout = new Uint8Array(HEADER + fin.bucket * CHUNK_CT);
  for (let o = 0; o < tout.length; o += 65536) crypto.getRandomValues(tout.subarray(o, o + 65536));
  // La plage du morceau 0 commence par la place de l'en-tête (engine/core/src/elements.rs).
  for (const x of plages) {
    const m = x.seg * SEG_CHUNKS + x.from;
    tout.set(x.octets, m === 0 ? 0 : HEADER + m * CHUNK_CT);
  }
  tout.set(fin.header, 0);
  tout.set(fin.tail, tout.length - CHUNK_CT);
  const segments: Bytes[] = [];
  for (let o = 0, n = HEADER + SEG_CHUNKS * CHUNK_CT; o < tout.length; o = n, n += SEG_CHUNKS * CHUNK_CT) segments.push(tout.slice(o, n));
  return { morceaux: fin.bucket, segments, r: wasm.seedBytes(graine) as Bytes };
}

/** Relit l'unique fichier d'un paquet : engagement vérifié contre R, puis chaque morceau. */
export async function lireFichier(segment: (n: number) => Promise<Bytes>, morceaux: number, r: Bytes): Promise<{ nom: string; mime: string; octets: Bytes }> {
  const { wasm } = await loadEngine();
  const graine = await wasm.seedFromBytes(createProvider(), r);
  const { engagement } = wasm.readHeader(await segment(0)) as { engagement: Bytes };
  const rd: JsReader = await wasm.openReader(await wasm.contentKeysChecked(graine, engagement), segment, morceaux);
  const e = (rd.manifest() as { items: { name: string; mime: string }[] }).items[0]!;
  const recus: Uint8Array[] = [];
  await rd.streamItem(0, (c: Uint8Array) => void recus.push(c.slice()));
  return { nom: e.name, mime: e.mime, octets: new Uint8Array(Buffer.concat(recus)) };
}
