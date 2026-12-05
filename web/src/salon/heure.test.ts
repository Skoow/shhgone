import { describe, expect, it } from "vitest";
import { heureDeFin } from "./heure";

// SALON-ACCES-23 : « demain » quand la fin tombe le lendemain (heure de l'appareil).
describe("heureDeFin", () => {
  const maintenant = new Date(2026, 11, 5, 9, 59).getTime();
  it("même jour : « à » et l'heure seule", () => {
    expect(heureDeFin(new Date(2026, 11, 5, 10, 45).getTime(), maintenant, "fr")).toBe("à 10 h 45");
    expect(heureDeFin(new Date(2026, 11, 5, 10, 45).getTime(), maintenant, "en")).toMatch(/^at 10:45/);
  });
  it("lendemain : « demain à … » / « tomorrow at … »", () => {
    const fin = new Date(2026, 11, 6, 9, 45).getTime();
    expect(heureDeFin(fin, maintenant, "fr")).toBe("demain à 9 h 45");
    expect(heureDeFin(fin, maintenant, "en")).toMatch(/^tomorrow at 9:45/);
  });
  it("plus loin : la date complète", () => {
    expect(heureDeFin(new Date(2026, 11, 7, 9, 45).getTime(), maintenant, "fr")).toMatch(/^le 7.déc/);
    expect(heureDeFin(new Date(2026, 11, 7, 9, 45).getTime(), maintenant, "en")).toMatch(/^on Dec.7 at/);
  });
});
