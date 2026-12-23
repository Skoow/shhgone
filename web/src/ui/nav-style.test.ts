// Barre du haut (retours du 25 novembre) : le lien « Salon » n'a plus de curseur « interdit », les
// écritures de la barre sont blanches.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nav = readFileSync("src/ui/TopNav.svelte", "utf8");
const navCss = nav.slice(nav.indexOf("<style>"));

describe("barre du haut", () => {
  it("Salon : aucune règle qui vise la classe .room seule (le lien garde le curseur des autres)", () => {
    expect(navCss).not.toMatch(/\n {2}\.room \{/);
    expect(navCss).not.toMatch(/\.room[^{]*\{[^}]*not-allowed/);
    // « interdit » seulement pour ce qui est désactivé (bientôt, envoi en cours).
    for (const m of navCss.matchAll(/([^{}]+)\{[^}]*cursor: not-allowed/g)) expect(m[1]).toMatch(/aria-disabled|login-soon/);
  });
  // Thème clair et sombre (UI §3.4, 39f3ffae) : texte du jeton --fg-hi, blanc en sombre (tokens.css).
  it("écritures blanches en sombre : jeton --fg-hi", () => {
    const nl = /\n {2}\.nl \{[^}]*\}/.exec(navCss)![0];
    expect(nl).toMatch(/color: var\(--fg-hi\);/);
    expect(readFileSync("src/ui/tokens.css", "utf8")).toMatch(/:root \{[^}]*--fg-hi: #FFFFFF;/);
  });
});
