import { describe, expect, it } from "vitest";
import { activiteEnCours, ajouterSonde, retenirActivite } from "./activite";

// Décision du propriétaire du 6 décembre (n° 11) : envoi ou appel en cours, pas de reverrouillage.
describe("activité en cours", () => {
  it("compteur relâché une seule fois ; sonde lue à chaque contrôle", () => {
    expect(activiteEnCours()).toBe(false);
    const r = retenirActivite();
    expect(activiteEnCours()).toBe(true);
    r();
    r();
    expect(activiteEnCours()).toBe(false);
    let piece = true;
    ajouterSonde(() => piece);
    expect(activiteEnCours()).toBe(true);
    piece = false;
    expect(activiteEnCours()).toBe(false);
  });
});
