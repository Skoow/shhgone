// @vitest-environment happy-dom
// Préférences gardées sur l'appareil (décisions du 6 décembre, n° 16 et 17) : deux clés fixes,
// deux valeurs chacune ; toute autre valeur est ignorée ; public/prefs.js lit la même clé.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CLE_LANGUE, CLE_THEME, garderLangue, garderTheme, langueGardee, themeGarde } from "./preferences";

// Chemin du dépôt lu par node:path (sous happy-dom, `URL` est celui du faux navigateur).
const webDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

afterEach(() => localStorage.clear());

describe("préférences", () => {
  it("thème : light/dark seulement, null retire la clé", () => {
    garderTheme("light");
    expect({ ...localStorage }).toEqual({ "shh-theme": "light" });
    expect(themeGarde()).toBe("light");
    garderTheme(null);
    expect(localStorage.length).toBe(0);
    localStorage.setItem(CLE_THEME, "<script>");
    expect(themeGarde()).toBeNull();
  });
  it("langue : fr/en seulement", () => {
    garderLangue("en");
    expect({ ...localStorage }).toEqual({ "shh-lang": "en" });
    expect(langueGardee()).toBe("en");
    localStorage.setItem(CLE_LANGUE, "de");
    expect(langueGardee()).toBeNull();
  });
  it("public/prefs.js lit la même clé, les mêmes valeurs et les mêmes couleurs que theme.svelte.ts", () => {
    const js = readFileSync(join(webDir, "public/prefs.js"), "utf8");
    expect(js).toContain(`localStorage.getItem("${CLE_THEME}")`);
    expect(js).toContain('"#F5F6F8"');
    expect(js).toContain('"#0B0D12"');
    expect(js).not.toMatch(/fetch|XMLHttpRequest|sendBeacon|setItem|cookie/);
  });
  it("chaque page charge public/prefs.js dans <head>, avant tout affichage", () => {
    for (const f of ["index.html", "page.html", "s.html"]) {
      const html = readFileSync(join(webDir, f), "utf8");
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head, f).toContain('<script src="/prefs.js"></script>');
    }
  });
});
