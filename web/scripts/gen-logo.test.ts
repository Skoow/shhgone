// Marque (scripts/gen-logo.mjs) : sorties à jour, même dessin dans l'en-tête, icônes bien formées.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error module .mjs sans déclarations
import { OUTPUTS, S } from "./gen-logo.mjs";
// @ts-expect-error module .mjs sans déclarations
import { ico } from "./gen-icons.mjs";

const web = dirname(dirname(fileURLToPath(import.meta.url)));

describe("gen-logo", () => {
  it("les fichiers commités sont ceux que produit le générateur", () => {
    for (const [rel, gen] of Object.entries(OUTPUTS as Record<string, () => string>))
      expect(readFileSync(join(web, rel), "utf8"), rel).toBe(gen());
  });

  it("un seul S : Logo.svelte reprend le même tracé, le même trait et le même point", () => {
    const logo = readFileSync(join(web, "src", "ui", "Logo.svelte"), "utf8");
    for (const x of [S.place, S.trait, `stroke-width="${S.largeur}"`, `cx="${S.point.cx}" cy="${S.point.cy}" r="${S.point.r}"`]) expect(logo).toContain(x);
  });

  it("favicon.ico : en-tête ICO, entrées 16 et 32 en PNG", () => {
    const buf = readFileSync(join(web, "public", "favicon.ico"));
    expect([buf.readUInt16LE(0), buf.readUInt16LE(2), buf.readUInt16LE(4)]).toEqual([0, 1, 2]);
    expect([buf[6], buf[22]]).toEqual([16, 32]);
    const off = buf.readUInt32LE(6 + 12);
    expect(buf.subarray(off, off + 4).toString("latin1")).toBe("\x89PNG");
    const one = ico([{ size: 16, data: Buffer.from("x") }]);
    expect(one.readUInt32LE(18)).toBe(22);
  });
});
