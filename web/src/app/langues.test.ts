// Pages bilingues : adresses « /en… », langue fixée par l'adresse, liens internes
// qui restent dans la langue affichée ; rien de tout cela dans la démo.
import { describe, expect, it } from "vitest";
import { langueDeLAdresse } from "../i18n/i18n.svelte";
import { PAGES_BILINGUES, cheminEn, langueDuChemin } from "./langues";
import { href, match } from "./router.svelte";

describe("pages bilingues", () => {
  it("adresse anglaise de chaque page bilingue", () => {
    expect(cheminEn("en", "/")).toBe("/en");
    expect(cheminEn("en", "/security")).toBe("/en/security");
    expect(cheminEn("fr", "/security")).toBe("/security");
    for (const p of PAGES_BILINGUES) expect(langueDuChemin(cheminEn("en", p))).toEqual({ lang: "en", chemin: p });
  });

  it("langue de l'adresse : /en… anglais, version française français, le reste null", () => {
    expect(langueDuChemin("/en")).toEqual({ lang: "en", chemin: "/" });
    expect(langueDuChemin("/en/pricing")).toEqual({ lang: "en", chemin: "/pricing" });
    expect(langueDuChemin("/security.html")).toEqual({ lang: "fr", chemin: "/security" });
    expect(langueDuChemin("/")).toEqual({ lang: "fr", chemin: "/" });
    for (const p of ["/en/", "/en/send", "/en/en", "/en/security.html", "/send", "/s", "/account", "/pricing/return", "/enx"]) expect(langueDuChemin(p), p).toBeNull();
    expect(langueDeLAdresse("/en/security", "/", true)).toBe("en");
    expect(langueDeLAdresse("/security", "/", true)).toBe("fr");
    expect(langueDeLAdresse("/send", "/", true)).toBeNull();
    expect(langueDeLAdresse("/en/security", "/", false)).toBeNull(); // démo, vitest
  });

  it("routeur : /en… donne la même route, /en/autre est introuvable, sans pages bilingues aussi", () => {
    const m = (p: string, b = true) => match(p, "", "/", false, false, false, b).name;
    expect(m("/en")).toBe("home");
    expect(m("/en/security")).toBe("securite");
    expect(m("/en/legal")).toBe("mentions");
    expect(m("/en/pricing")).toBe("offres");
    expect(m("/en/send")).toBe("notfound");
    expect(m("/en/s")).toBe("notfound");
    expect(m("/en", false)).toBe("notfound");
  });

  it("liens internes : version anglaise des seules pages bilingues", () => {
    expect(href("/security", "en", true)).toBe("/en/security");
    expect(href("/", "en", true)).toBe("/en");
    expect(href("/send", "en", true)).toBe("/send");
    expect(href("/security", "fr", true)).toBe("/security");
    expect(href("/security", "en", false)).toBe("/security");
  });
});
