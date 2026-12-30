// @vitest-environment happy-dom
// Titre de l'onglet (scan UX B9) : « écran · Shhgone », traduit, jamais de secret.
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { claimScreenTitle, routeTitle, setScreenTitle } from "./title";

afterEach(() => setLang("fr"));

describe("titre de l'onglet", () => {
  it("par route, en français et en anglais ; jamais d'adresse ni de nom de compte", () => {
    setLang("fr");
    expect(routeTitle("home")).toMatch(/^Shhgone · Messagerie chiffrée, sans numéro/);
    expect(routeTitle("notfound")).toBe("Page introuvable · Shhgone");
    expect(routeTitle("arrete")).toBe("Service arrêté · Shhgone");
    expect(routeTitle("securite")).toBe("Sécurité et chiffrement · Shhgone");
    expect(routeTitle("connexion")).toBe("Se connecter · Shhgone");
    expect(routeTitle("recuperation")).toBe("Clé de récupération · Shhgone");
    expect(routeTitle("compte")).toBe("Compte · Shhgone");
    setLang("en");
    expect(routeTitle("confidentialite")).toBe("Privacy · Shhgone");
    expect(routeTitle("connexion")).toBe("Sign in · Shhgone");
  });
  it("une page d'état prend le titre, puis le titre de l'écran revient", () => {
    setScreenTitle("compte");
    const rendre = claimScreenTitle("notfound");
    setScreenTitle("connexion");
    expect(document.title).toBe("Page introuvable · Shhgone");
    rendre();
    expect(document.title).toBe("Se connecter · Shhgone");
  });
});
