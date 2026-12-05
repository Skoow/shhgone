// Empaquetage contigu (décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 23 ;
// spec §41.14) : vecteurs communs engine/vectors/v8-empaquetage.json (Python) rejoués par pure.ts
// et par le build WebAssembly, comme par le moteur Rust (tests/empaquetage.rs) et le serveur Go.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadEngine, type Wasm } from "./load";
import { createProvider } from "./provider";
import * as P from "./pure";

const V = JSON.parse(readFileSync(new URL("../../../engine/vectors/v8-empaquetage.json", import.meta.url), "utf8"));
const num = { gratuit: 0, plus: 1, pro: 2 } as const;
type Palier = keyof typeof num;

let W: Wasm;
beforeAll(async () => {
  W = (await loadEngine()).wasm;
});

describe("empaquetage contigu (v8-empaquetage.json)", () => {
  it("morceaux de données par formule", () => {
    for (const [nom, d] of Object.entries(V.data_chunks)) expect(P.dataChunksOf(num[nom as Palier])).toBe(d);
    expect(P.DATA_CHUNKS).toBe(V.data_chunks.gratuit);
  });

  it("plages d'un élément à toute place (WebAssembly)", async () => {
    const p = createProvider();
    expect(V.pieces.length).toBeGreaterThan(150);
    for (const c of V.pieces) {
      const label = JSON.stringify({ size: c.size, first: c.first, palier: c.palier });
      const run = W.elementSealer(p, c.size, c.first, num[c.palier as Palier]);
      if (c.pieces !== undefined) {
        const el = await run;
        expect(el.pieces(), label).toEqual(c.pieces);
        el.free();
      } else await expect(run, label).rejects.toThrow(c.error);
    }
  });

  it("morceaux d'une liste et formules où elle tient : pure.ts et WebAssembly", () => {
    expect(V.chunks_needed.length).toBeGreaterThan(15);
    for (const c of V.chunks_needed) {
      const label = `${c.sizes.length} fichiers`;
      if (c.chunks !== undefined) {
        expect(P.chunksNeeded(c.sizes), label).toBe(c.chunks);
        expect(W.chunksNeeded(new Float64Array(c.sizes)), label).toBe(c.chunks);
        for (const [nom, t] of Object.entries(c.tient)) expect(c.chunks <= P.dataChunksOf(num[nom as Palier]), label).toBe(t);
      } else {
        expect(() => P.chunksNeeded(c.sizes), label).toThrow(c.error);
        expect(() => W.chunksNeeded(new Float64Array(c.sizes)), label).toThrow(c.error);
      }
    }
  });

  it("ENVOI-9 : 200 photos de 8,1 Mio tiennent sous 2 Go", () => {
    const photos = new Array<number>(200).fill(8_493_466);
    expect(P.chunksNeeded(photos)).toBe(26_000);
    expect(P.chunksNeeded(photos)).toBeLessThanOrEqual(P.dataChunksOf(0));
    expect(P.segmentsOfChunks(26_000)).toBe(407);
    // L'ancien empaquetage (vecteurs figés v2) : 600 segments, plus que les 512 du gratuit.
    expect(P.segmentsNeeded(photos)).toBe(600);
  });
});
