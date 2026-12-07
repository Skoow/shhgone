import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { CompteError } from "../../account/api";
import { LimitError } from "../../transfer/client";
import { erreur } from "./erreurs";

const longueur = new Error("cle_recup_longueur");

beforeEach(() => setLang("fr"));

// Campagne d'essais du 6 décembre (COMPTE-18) : vide, trop court, puis « mal recopiée ».
describe("clé de récupération : message selon la saisie", () => {
  it("vide, trop courte, contrôle faux", () => {
    expect(erreur(longueur, "cle", "  - ")).toEqual({ champ: "cle", texte: "Tapez votre clé de récupération (27 caractères)." });
    expect(erreur(longueur, "cle", "abc")).toEqual({ champ: "cle", texte: "Il manque 24 caractères." });
    expect(erreur(longueur, "cle", "AB12-CD34-EF56-GH78-JK90-MN12-PQ")).toEqual({ champ: "cle", texte: "Il manque 1 caractère." }); // 26 caractères sur 27
    expect(erreur(longueur, "cle").texte).toBe("Clé mal recopiée\u202f: vérifiez chaque groupe.");
    expect(erreur(new Error("cle_recup_controle"), "cle", "x".repeat(27)).texte).toBe("Clé mal recopiée\u202f: vérifiez chaque groupe.");
  });
});

// Décision du 7 décembre : la limite générale des requêtes (429 « rate ») a son texte, jamais
// « Trop de tentatives » ; chaque autre 429 dit ce qui bloque et quand ça repart.
describe("refus 429 du compte", () => {
  it("rate : trop de requêtes depuis la connexion, FR et EN", () => {
    const rate = new CompteError(429, "rate", { retryAfterS: 60 });
    expect(erreur(rate, "connexion").texte).toBe("Trop de requêtes depuis votre connexion. Réessayez dans 1 min.");
    expect(erreur(new LimitError(30, "rate"), "parametres").texte).toBe("Trop de requêtes depuis votre connexion. Réessayez dans 30 s.");
    setLang("en");
    expect(erreur(rate, "inscription").texte).toBe("Too many requests from your connection. Try again in 1 min.");
  });
  it("limit : ce qui bloque selon le moment", () => {
    const lim = new CompteError(429, "limit", { retryAfterS: 60 });
    expect(erreur(lim, "connexion").texte).toBe("Trop d'essais de connexion depuis votre connexion. Réessayez dans 1 min.");
    expect(erreur(lim, "cle").texte).toBe("Trop d'essais de clé de récupération depuis votre connexion. Réessayez dans 1 min.");
    expect(erreur(lim, "parametres").texte).toBe("Trop de modifications du compte depuis votre connexion. Réessayez dans 1 min.");
    expect(erreur(lim, "inscription").texte).toMatch(/^Trop de comptes créés depuis cette connexion/u);
    for (const m of ["connexion", "cle", "parametres", "inscription"] as const) expect(erreur(lim, m).texte).not.toMatch(/tentative/iu);
  });
});
