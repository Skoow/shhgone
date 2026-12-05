import { describe, expect, it } from "vitest";
import { resteTexte, TEXTE_GRAPHEMES, TEXTE_OCTETS } from "./limite-texte";

describe("compteur de la saisie (CONV-4)", () => {
  it("rien sous 80 % des deux limites", () => {
    expect(resteTexte("")).toBeNull();
    expect(resteTexte("a".repeat(1599))).toBeNull();
  });
  it("texte latin : la limite des graphèmes (2 000)", () => {
    expect(resteTexte("a".repeat(1600))).toEqual({ reste: 400, trop: false });
    expect(resteTexte("a".repeat(TEXTE_GRAPHEMES))).toEqual({ reste: 0, trop: false });
    expect(resteTexte("a".repeat(TEXTE_GRAPHEMES + 1))).toEqual({ reste: 0, trop: true });
  });
  it("cyrillique (2 octets) : la limite des octets (3 500) arrive avant, au poids moyen du texte", () => {
    expect(resteTexte("я".repeat(1399))).toBeNull(); // 2 798 octets
    expect(resteTexte("я".repeat(1400))).toEqual({ reste: 350, trop: false }); // 2 800 octets
    expect(resteTexte("я".repeat(TEXTE_OCTETS / 2))).toEqual({ reste: 0, trop: false });
    expect(resteTexte("я".repeat(TEXTE_OCTETS / 2 + 1))).toEqual({ reste: 0, trop: true });
  });
  it("émojis composés : un graphème de plusieurs points de code, compté une fois", () => {
    const famille = "👨‍👩‍👧"; // 18 octets
    expect(resteTexte(famille.repeat(155))).toBeNull(); // 2 790 octets
    expect(resteTexte(famille.repeat(156))).toEqual({ reste: 38, trop: false }); // 2 808 octets : (3 500 − 2 808) / 18
    expect(resteTexte(famille.repeat(195))).toEqual({ reste: 0, trop: true }); // 3 510 octets
  });
});
