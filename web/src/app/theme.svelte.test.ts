// @vitest-environment happy-dom
// Thème clair ou sombre (UI §28) : choix explicite, mémoire de l'onglet sans compte, écriture
// dans le coffre avec compte (annulée si elle échoue), meta theme-color, aucun stockage.
import { afterEach, describe, expect, it } from "vitest";
import { appliquerTheme, basculerTheme, prochainChoix, theme, THEME_COLOR } from "./theme.svelte";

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
  it("sans compte : mémoire de l'onglet seulement, deux appuis ramènent à l'appareil, rien de stocké", async () => {
    theme.appareil = "dark";
    await basculerTheme();
    expect(theme.choix).toBe("light");
    expect(theme.effectif).toBe("light");
    await basculerTheme();
    expect(theme.choix).toBeNull();
    expect(theme.effectif).toBe("dark");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("compte ouvert : écrit le choix dans le compte, pas dans l'onglet", async () => {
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
    expect(theme.onglet).toBeNull();
    expect(theme.attente).toBeUndefined();
  });

  it("compte ouvert : écriture refusée, le thème d'avant revient", async () => {
    theme.lireCompte = () => null;
    theme.ecrire = async () => {
      throw new Error("réseau");
    };
    theme.appareil = "dark";
    await basculerTheme();
    expect(theme.choix).toBeNull();
    expect(theme.effectif).toBe("dark");
    expect(theme.attente).toBeUndefined();
  });

  it("le choix du compte l'emporte sur celui de l'onglet", () => {
    theme.onglet = "light";
    theme.lireCompte = () => "dark";
    expect(theme.choix).toBe("dark");
    theme.lireCompte = () => undefined; // compte fermé
    expect(theme.choix).toBe("light");
  });
});
