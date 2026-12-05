// Partages sans bourrage (D42-99, docs/conception/specs/2026-12-05-sans-bourrage.md) : vecteurs
// communs engine/vectors/v7-sans-bourrage.json (Python) rejoués par pure.ts et par le build
// WebAssembly, comme par le moteur Rust (tests/sans_bourrage.rs) et le serveur Go.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadEngine, type Wasm } from "./load";
import * as P from "./pure";

const V = JSON.parse(readFileSync(new URL("../../../engine/vectors/v7-sans-bourrage.json", import.meta.url), "utf8"));
const num = { gratuit: 0, plus: 1, pro: 2 } as const;

let W: Wasm;
beforeAll(async () => {
  W = (await loadEngine()).wasm;
});

describe("sans bourrage (v7-sans-bourrage.json)", () => {
  it("constantes", () => {
    expect(P.READ_MAX_BUCKET).toBe(V.read_max_bucket);
    expect((W.constants() as Record<string, unknown>).READ_MAX_BUCKET).toBe(V.read_max_bucket);
    // Temps 1 du déploiement : la création garde les paliers (voir la conception).
    expect(P.CREATION_SANS_BOURRAGE).toBe(false);
  });

  it("taille réelle : pure.ts et WebAssembly", () => {
    expect(V.exact_bucket.length).toBeGreaterThan(60);
    for (const c of V.exact_bucket) {
      const p = num[c.palier as keyof typeof num];
      if (c.bucket !== undefined) {
        expect(P.exactBucket(c.data_end, p), JSON.stringify(c)).toBe(c.bucket);
        expect(W.exactBucket(c.data_end, p), JSON.stringify(c)).toBe(c.bucket);
      } else {
        expect(() => P.exactBucket(c.data_end, p), JSON.stringify(c)).toThrow(c.error);
        expect(() => W.exactBucket(c.data_end, p), JSON.stringify(c)).toThrow(c.error);
      }
    }
  });

  it("nombres de morceaux lisibles : pure.ts et WebAssembly", () => {
    let oui = 0;
    for (const c of V.bucket_lisible) {
      expect(P.bucketLisible(c.data_end, c.bucket), JSON.stringify(c)).toBe(c.ok);
      expect(W.bucketLisible(c.data_end, c.bucket), JSON.stringify(c)).toBe(c.ok);
      expect(P.isBucketRange(c.bucket)).toBe(c.bucket >= 1 && c.bucket <= V.read_max_bucket);
      if (c.ok) oui++;
    }
    expect(oui).toBeGreaterThan(20);
  });
});
