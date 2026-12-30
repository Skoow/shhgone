// @vitest-environment happy-dom
// Thème clair ou sombre (UI §28) : choix explicite, gardé sur l'appareil (seul mot light/dark,
// décision du 6 décembre n° 17), meta theme-color.
import { afterEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import { appliquerTheme, basculerTheme, prochainChoix, suivreTheme, theme, THEME_COLOR } from "./theme.svelte";

function metas() {
  document.head.innerHTML =
    '<meta name="theme-color" content="#0B0F1C" media="(prefers-color-scheme: dark)">' +
    '<meta name="theme-color" content="#F2F4F8" media="(prefers-color-scheme: light)">';
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => () => m.content);
}

afterEach(() => {
  theme.choix = null;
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
    expect([sombre!(), clair!()]).toEqual(["#0B0F1C", "#F2F4F8"]);
  });
});

describe("basculerTheme", () => {
  it("seul le mot light/dark gardé sur l'appareil, deux appuis ramènent à l'appareil (retiré)", () => {
    theme.appareil = "dark";
    basculerTheme();
    expect(theme.choix).toBe("light");
    expect(theme.effectif).toBe("light");
    expect({ ...localStorage }).toEqual({ "shh-theme": "light" });
    basculerTheme();
    expect(theme.choix).toBeNull();
    expect(theme.effectif).toBe("dark");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("le choix s'applique sans rechargement", () => {
    const fin = suivreTheme();
    basculerTheme();
    flushSync();
    expect(document.documentElement.dataset.theme).toBe(theme.effectif);
    fin();
  });
});
