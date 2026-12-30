// @vitest-environment happy-dom
// Thème clair ou sombre (UI §28) : choix explicite, gardé sur l'appareil (seul mot light/dark,
// décision du 6 décembre n° 17), écriture dans le coffre avec compte (refaite au retour du réseau
// si elle échoue, TRANS-9), meta theme-color.
import { afterEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { appliquerTheme, basculerTheme, prochainChoix, suivreTheme, theme, THEME_COLOR } from "./theme.svelte";

function metas() {
  document.head.innerHTML =
    '<meta name="theme-color" content="#0B0D12" media="(prefers-color-scheme: dark)">' +
    '<meta name="theme-color" content="#F5F6F8" media="(prefers-color-scheme: light)">';
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => () => m.content);
}

afterEach(() => {
  theme.onglet = null;
  theme.attente = undefined;
  theme.lireCompte = null;
  theme.ecrire = null;
  theme.appareil = "dark";
  delete document.documentElement.dataset.theme;
  localStorage.clear();
  sessionStorage.clear();
});

describe("prochainChoix", () => {
  it("donne l'autre thème, ou null (suivre l'appareil) s'il est celui de l'appareil", () => {
    expect(prochainChoix("dark", "dark")).toBe("light");
    expect(prochainChoix("light", "dark")).toBeNull();
    expect(prochainChoix("light", "light")).toBe("dark");
    expect(prochainChoix("dark", "light")).toBeNull();
  });
});

describe("appliquerTheme", () => {
  it("pose ou retire data-theme et règle les deux theme-color", () => {
    const [sombre, clair] = metas();
    appliquerTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect([sombre!(), clair!()]).toEqual([THEME_COLOR.light, THEME_COLOR.light]);
    appliquerTheme("dark");
    expect([sombre!(), clair!()]).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    appliquerTheme(null);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect([sombre!(), clair!()]).toEqual(["#0B0D12", "#F5F6F8"]);
  });
});

describe("basculerTheme", () => {
  it("sans compte : seul le mot light/dark gardé sur l'appareil, deux appuis ramènent à l'appareil (retiré)", async () => {
    theme.appareil = "dark";
    await basculerTheme();
    expect(theme.choix).toBe("light");
    expect(theme.effectif).toBe("light");
    expect({ ...localStorage }).toEqual({ "shh-theme": "light" });
    await basculerTheme();
    expect(theme.choix).toBeNull();
    expect(theme.effectif).toBe("dark");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("compte ouvert : écrit le choix dans le compte, et le seul mot sur l'appareil", async () => {
    let dansLeCompte: "light" | "dark" | null = null;
    const ecrits: ("light" | "dark" | null)[] = [];
    theme.lireCompte = () => dansLeCompte;
    theme.ecrire = async (t) => {
      ecrits.push(t);
      dansLeCompte = t;
    };
    theme.appareil = "light";
    await basculerTheme();
    expect(ecrits).toEqual(["dark"]);
    expect(theme.choix).toBe("dark");
    expect(localStorage.getItem("shh-theme")).toBe("dark");
    expect(theme.attente).toBeUndefined();
  });

  it("compte ouvert, hors ligne : le choix s'applique tout de suite et l'écriture est refaite au retour du réseau (TRANS-9)", async () => {
    let dansLeCompte: "light" | "dark" | null = null;
    let reseau = false;
    theme.lireCompte = () => dansLeCompte;
    theme.ecrire = async (t) => {
      if (!reseau) throw new Error("réseau");
      dansLeCompte = t;
    };
    theme.appareil = "dark";
    await basculerTheme();
    expect(theme.choix).toBe("light");
    expect(theme.effectif).toBe("light");
    expect(localStorage.getItem("shh-theme")).toBe("light");
    reseau = true;
    window.dispatchEvent(new Event("online"));
    await new Promise((r) => setTimeout(r, 0));
    expect(dansLeCompte).toBe("light");
    expect(theme.attente).toBeUndefined();
  });

  it("déconnexion : le thème du compte, gardé sur l'appareil, reste affiché sans rechargement", () => {
    theme.lireCompte = () => "light";
    const fin = suivreTheme();
    flushSync();
    theme.lireCompte = () => undefined;
    flushSync();
    expect(document.documentElement.dataset.theme).toBe("light");
    fin();
  });

  it("le choix du compte l'emporte sur celui de l'onglet", () => {
    theme.onglet = "light";
    theme.lireCompte = () => "dark";
    expect(theme.choix).toBe("dark");
    theme.lireCompte = () => undefined; // compte fermé
    expect(theme.choix).toBe("light");
  });
});
