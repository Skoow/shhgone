// Barre du haut (retours du 25 novembre) : écritures blanches en sombre.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nav = readFileSync("src/ui/TopNav.svelte", "utf8");
const navCss = nav.slice(nav.indexOf("<style>"));

describe("barre du haut", () => {
  // Thème clair et sombre (UI §3.4, 39f3ffae) : texte du jeton --fg-hi, blanc en sombre (tokens.css).
  it("écritures blanches en sombre : jeton --fg-hi", () => {
    const nl = /\n {2}\.btn\.ghost \{[^}]*\}/.exec(navCss)![0];
    expect(nl).toMatch(/color: var\(--fg-hi\);/);
    expect(readFileSync("src/ui/tokens.css", "utf8")).toMatch(/:root \{[^}]*--fg-hi: #FFFFFF;/);
  });
});
