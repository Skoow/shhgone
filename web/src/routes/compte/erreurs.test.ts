import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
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
