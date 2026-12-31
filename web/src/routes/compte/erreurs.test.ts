import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { CompteError } from "../../account/api";
import { erreur, momentProche } from "./erreurs";

const longueur = new Error("cle_recup_longueur");

beforeEach(() => setLang("fr"));

// Campagne d'essais du 6 décembre (COMPTE-18) : vide, trop court, puis « mal recopiée ».
describe("clé de récupération : message selon la saisie", () => {
  it("vide, trop courte, contrôle faux", () => {
    expect(erreur(longueur, "cle", "  - ")).toEqual({ champ: "cle", texte: "Tape ta clé de récupération (32 caractères)." });
    expect(erreur(longueur, "cle", "abc")).toEqual({ champ: "cle", texte: "Il manque 29 caractères." });
    expect(erreur(longueur, "cle", "AB12-CD34-EF56-GH78-JK90-MN12-PQRS-TV3")).toEqual({ champ: "cle", texte: "Il manque 1 caractère." }); // 31 caractères sur 32
    expect(erreur(longueur, "cle").texte).toBe("Clé mal recopiée\u202f: vérifie chaque groupe.");
    expect(erreur(new Error("cle_recup_controle"), "cle", "x".repeat(32)).texte).toBe("Clé mal recopiée\u202f: vérifie chaque groupe.");
  });
});

// Décision du 7 décembre : la limite générale des requêtes (429 « rate ») a son texte, jamais
// « Trop de tentatives » ; chaque autre 429 dit ce qui bloque et quand ça repart.
describe("refus 429 du compte", () => {
  it("rate : trop de requêtes depuis la connexion, FR et EN", () => {
    const rate = new CompteError(429, "rate", { retryAfterS: 60 });
    expect(erreur(rate, "connexion").texte).toBe("Trop de requêtes depuis ta connexion. Réessaie dans 1 min.");
    expect(erreur(new CompteError(429, "rate", { retryAfterS: 30 }), "parametres").texte).toBe("Trop de requêtes depuis ta connexion. Réessaie dans 30 s.");
    setLang("en");
    expect(erreur(rate, "cle").texte).toBe("Too many requests from your connection. Try again in 1 min.");
  });
  it("limit : ce qui bloque selon le moment", () => {
    const lim = new CompteError(429, "limit", { retryAfterS: 60 });
    expect(erreur(lim, "cle").texte).toBe("Trop d'essais de clé de récupération depuis ta connexion. Réessaie dans 1 min.");
    expect(erreur(lim, "parametres").texte).toBe("Trop de modifications du compte depuis ta connexion. Réessaie dans 1 min.");
    for (const m of ["connexion", "cle", "parametres"] as const) expect(erreur(lim, m).texte).not.toMatch(/tentative/iu);
  });
});

// Confirmer un geste, compte ouvert : la passkey ou la clé peut ouvrir un autre compte.
it("identifiants : « aucun compte » pour se connecter, « pas de ce compte » pour confirmer un geste", () => {
  const e = new CompteError(403, "identifiants");
  expect(erreur(e, "connexion")).toEqual({ texte: "Cette passkey n'est liée à aucun compte." });
  expect(erreur(e, "cle")).toEqual({ champ: "cle", texte: "Cette clé de récupération n'ouvre aucun compte." });
  expect(erreur(e, "parametres")).toEqual({ texte: "Cette passkey n'est pas celle de ce compte." });
  expect(erreur(e, "confirmer")).toEqual({ champ: "cle", texte: "Cette clé n'est pas celle de ce compte." });
  const lim = new CompteError(429, "limit", { retryAfterS: 60 });
  expect(erreur(lim, "confirmer")).toEqual(erreur(lim, "cle"));
});

describe("momentProche", () => {
  it("aujourd'hui, hier, sinon la date, toujours avec l'heure d'ici ; horloge en avance : aujourd'hui", () => {
    setLang("fr");
    const la = new Date(2026, 11, 30, 1, 0);
    const dit = (...d: [number, number, number, number, number]) => momentProche(new Date(...d).toISOString().slice(0, 16) + "Z", la);
    expect(dit(2026, 11, 30, 0, 58)).toBe("aujourd’hui à 0:58");
    expect(dit(2026, 11, 31, 0, 2)).toBe("aujourd’hui à 0:02");
    expect(dit(2026, 11, 29, 23, 59)).toBe("hier à 23:59");
    expect(dit(2026, 11, 28, 17, 48)).toBe("28 décembre à 17:48");
    expect(dit(2025, 11, 30, 9, 5)).toBe("30 décembre 2025 à 9:05");
  });
});
