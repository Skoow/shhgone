// Décision du propriétaire du 6 décembre (n° 32 ; TEXTES-2) : les textes sur la taille suivent
// CREATION_SANS_BOURRAGE ; jamais « sans bourrage » publié pendant que le site bourre.
import { describe, expect, it } from "vitest";
import { CREATION_SANS_BOURRAGE } from "../engine/pure";
import { infoPage } from "../routes/pages/content";
import { CLES_TAILLE, cleTaille } from "./bourrage";
import { en } from "./en";
import { fr } from "./fr";

describe("textes de la taille, liés au bourrage", () => {
  it("chaque clé a sa variante « .sans », en français et en anglais", () => {
    for (const k of CLES_TAILLE) {
      expect(fr[`${k}.sans` as keyof typeof fr], k).toBeTruthy();
      expect(en[`${k}.sans` as keyof typeof en], k).toBeTruthy();
    }
  });

  it("la clé suit le réglage ; les autres clés ne changent jamais", () => {
    expect(cleTaille("seal.padding", false)).toBe("seal.padding");
    expect(cleTaille("seal.padding", true)).toBe("seal.padding.sans");
    expect(cleTaille("demo.s1.d", true)).toBe("demo.s1.d");
  });

  it("variantes « avec bourrage » : jamais « 64 Ko près » ; variantes « sans » : jamais « arrondie »", () => {
    for (const k of CLES_TAILLE) {
      expect(fr[k as keyof typeof fr]).not.toMatch(/64/);
      expect(fr[`${k}.sans` as keyof typeof fr]).not.toMatch(/arrondi|approximati|neutres/);
      expect(en[`${k}.sans` as keyof typeof en]).not.toMatch(/rounded|approximate|Neutral/);
    }
  });

  it("page Sécurité : « sans bourrage » seulement quand la création ne bourre plus", () => {
    const fr = JSON.stringify(infoPage("securite", "fr"));
    const en = JSON.stringify(infoPage("securite", "en"));
    expect(fr.includes("sans bourrage")).toBe(CREATION_SANS_BOURRAGE);
    expect(en.includes("without padding")).toBe(CREATION_SANS_BOURRAGE);
    for (const lang of ["fr", "en"] as const) {
      const p = JSON.stringify(infoPage("confidentialite", lang));
      expect(p.includes(lang === "fr" ? "taille arrondie" : "rounded size")).toBe(!CREATION_SANS_BOURRAGE);
    }
  });
});
