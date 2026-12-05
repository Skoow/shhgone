import { describe, expect, it } from "vitest";
import { inserer, mentionEnCours, suggestions } from "./mentions";

describe("suggestions de mention à « @ » (décision n° 25)", () => {
  it("repère le « @ » juste avant le curseur, pas une adresse e-mail", () => {
    expect(mentionEnCours("salut @", 7)).toEqual({ debut: 6, prefixe: "" });
    expect(mentionEnCours("salut @Ch", 9)).toEqual({ debut: 6, prefixe: "Ch" });
    expect(mentionEnCours("@Chlo", 5)).toEqual({ debut: 0, prefixe: "Chlo" });
    expect(mentionEnCours("moi@exemple", 11)).toBeNull();
    expect(mentionEnCours("@Bob fini", 9)).toBeNull();
    expect(mentionEnCours("@Bob fini", 4)).toEqual({ debut: 0, prefixe: "Bob" });
  });
  it("filtre sans accents ni casse, 6 au plus", () => {
    const c = [{ pseudo: "Chloé" }, { pseudo: "chris" }, { pseudo: "Bob" }];
    expect(suggestions("chlo", c)).toEqual([{ pseudo: "Chloé" }]);
    expect(suggestions("CH", c)).toEqual([{ pseudo: "Chloé" }, { pseudo: "chris" }]);
    expect(suggestions("", c)).toHaveLength(3);
    expect(suggestions("", Array.from({ length: 9 }, (_, i) => ({ pseudo: `P${i}` })))).toHaveLength(6);
  });
  it("insère « @pseudo » et une espace, en remplaçant le début tapé", () => {
    expect(inserer("salut @Ch", 9, 6, "Chloé")).toEqual({ texte: "salut @Chloé ", curseur: 13 });
    expect(inserer("@Ch tu viens", 3, 0, "Chloé")).toEqual({ texte: "@Chloé tu viens", curseur: 7 });
  });
});
