// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { retirerDiese, scrubAddressBar } from "./link";

const KEY = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => 255 - i * 3)).toString("base64url");

describe("scrubAddressBar", () => {
  it("retire le # de l'adresse et de l'entrée d'historique courante, sans en ajouter", () => {
    history.replaceState(null, "", `/#${KEY}`);
    expect(location.hash).toBe(`#${KEY}`);
    const before = history.length;
    expect(scrubAddressBar(history, location.pathname)).toBe(true);
    expect(location.hash).toBe("");
    expect(location.href).not.toContain("#");
    expect(location.pathname).toBe("/");
    expect(history.length).toBe(before);
    expect(history.state).toBeNull();
  });

  it("retire aussi la requête (paramètres de suivi)", () => {
    history.replaceState(null, "", `/?fbclid=x#${KEY}`);
    expect(scrubAddressBar(history, location.pathname)).toBe(true);
    expect(location.search).toBe("");
    expect(location.hash).toBe("");
  });

  it("ce qui n'est pas un chemin nu (#, ?, //, \\, adresse complète) : sans effet, rend false, ne lève jamais", () => {
    history.replaceState(null, "", `/#${KEY}`);
    for (const p of [location.href, `/#${KEY}`, "/?q", "//evil.example/x", "/\\evil.example/x", "/a\\b", "s/x", "", "https://x/s"])
      expect(scrubAddressBar(history, p), p).toBe(false);
    expect(location.hash).toBe(`#${KEY}`); // rien n'a été écrit
  });
});

describe("retirerDiese", () => {
  it("garde le chemin seul ; un chemin non nu (« //x ») devient l'accueil", () => {
    history.replaceState(null, "", `/s?fbclid=x#${KEY}`);
    retirerDiese();
    expect(location.href.endsWith("/s")).toBe(true);
    history.replaceState(null, "", `${location.origin}//x#${KEY}`);
    retirerDiese();
    expect(location.pathname + location.hash).toBe("/");
  });
});
