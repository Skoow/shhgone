import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DOC, DOT_MS, dissolveCells, dissolveDots, rng } from "./decor";

describe("decor", () => {
  it("rng : déterministe, dans [0, 1)", () => {
    const a = rng(77);
    const b = rng(77);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(rng(0)()).toBe(rng(1)()); // graine nulle ramenée à 1, comme le prototype
  });

  it("n'importe rien de crypto/, transfer/ ni index.ts (aucun import du tout)", () => {
    const raw = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "decor.ts"), "utf8");
    // Code seul : les commentaires nomment ce qui est interdit.
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/\bimport\b|\brequire\s*\(/);
    expect(code).not.toMatch(/crypto|transfer|index|getRandomValues/);
  });
});

describe("illustration « détruit » (UI §9.10.1)", () => {
  it("48 points déterministes, sur la grille de 8 px, dans la partie défaite, vers le haut et la droite", () => {
    const a = dissolveDots();
    expect(a).toEqual(dissolveDots());
    expect(a).toHaveLength(48);
    const cells = new Set(dissolveCells().map((c) => `${c.x},${c.y}`));
    for (const d of a) {
      expect(cells.has(`${d.x - 2},${d.y - 2}`)).toBe(true);
      expect(d.dx).toBeGreaterThan(0);
      expect(d.dy).toBeLessThan(0);
      expect(d.delay + DOT_MS).toBeLessThanOrEqual(900);
      expect(d.o).toBeGreaterThan(0);
      expect(d.o).toBeLessThanOrEqual(1);
    }
    const accent = a.filter((d) => d.accent).length / a.length;
    expect(accent).toBeGreaterThan(0.18);
    expect(accent).toBeLessThan(0.26);
    expect(dissolveDots(7)).not.toEqual(a);
  });
  it("le coin haut-gauche reste intact, le coin bas-droite est défait", () => {
    const cells = dissolveCells();
    expect(cells.some((c) => c.x === DOC.x && c.y === DOC.y)).toBe(false);
    expect(cells.some((c) => c.x === DOC.x + DOC.w - DOC.step && c.y === DOC.y + DOC.h - DOC.step)).toBe(true);
    expect(cells.length).toBeGreaterThanOrEqual(48);
  });
});
