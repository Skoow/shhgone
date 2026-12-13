import { describe, expect, it } from "vitest";
import { partRestante, teinteTemps } from "./temps";

const H = 3_600_000;

describe("anneau de temps du salon", () => {
  it("créateur : la durée choisie fait le tour complet", () => {
    expect(partRestante(0, 24 * H, 0)).toBe(1);
    expect(partRestante(0, 24 * H, 12 * H)).toBe(0.5);
    expect(partRestante(0, 24 * H, 24 * H)).toBe(0);
    expect(partRestante(0, 24 * H, 30 * H)).toBe(0);
  });
  it("invité entré plus tard : la durée de création la plus proche au-dessus", () => {
    // Entré 2 h après la création d'un salon de 6 h : il reste 4 h sur 6.
    expect(partRestante(2 * H, 6 * H, 2 * H)).toBeCloseTo(4 / 6);
  });
  it("données incohérentes : anneau vide", () => {
    expect(partRestante(10, 5, 0)).toBe(0);
    expect(partRestante(Number.NaN, 5, 0)).toBe(0);
  });
  it("couleurs : vert, orange, rouge", () => {
    expect([teinteTemps(0.9), teinteTemps(0.3), teinteTemps(0.1)]).toEqual(["ok", "bientot", "fin"]);
  });
});
