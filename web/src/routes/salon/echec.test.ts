// Raison d'un envoi refusé sous la bulle : « plein » (0x0C, plafond de messages du salon par jour
// de durée, ou serveur plein ; décision du propriétaire du 6 décembre) a son propre texte, clair,
// en français et en anglais, jamais le « Pas envoyé » générique.
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { texteEchec } from "./echec";

const BUDGET = 2147483648;
afterEach(() => setLang("fr"));

describe("texteEchec", () => {
  it("plein (0x0C) : message clair, FR et EN, distinct du générique", () => {
    setLang("fr");
    const fr = texteEchec("plein", "fr", BUDGET);
    expect(fr).toBe("Message non envoyé : ce salon ne peut pas garder de nouveaux messages pour l'instant (limite de messages du salon atteinte, ou serveur plein). La place revient à mesure que des messages s'effacent ; renouveler le salon repart d'une conversation vide.");
    expect(fr).not.toBe(texteEchec("inconnu", "fr", BUDGET));
    expect(texteEchec("inconnu", "fr", BUDGET)).toBe("Pas envoyé");
    setLang("en");
    const en = texteEchec("plein", "en", BUDGET);
    expect(en).toBe("Message not sent: this room cannot keep any new messages for now (the room's message limit is reached, or the server is full). Space comes back as messages are erased; renewing the room starts again with an empty conversation.");
    expect(texteEchec("inconnu", "en", BUDGET)).toBe("Not sent");
  });

  it("autres raisons inchangées : trop long, limite, budget, serveur plein pour une pièce", () => {
    setLang("fr");
    expect(texteEchec("full", "fr", BUDGET)).toBe("Le serveur est plein pour l'instant. Réessayez plus tard.");
    expect(texteEchec("budget", "fr", BUDGET)).toContain("2");
    expect(texteEchec("limite:90", "fr", BUDGET)).not.toBe("Pas envoyé");
    expect(texteEchec("trop_grand", "fr", BUDGET)).not.toBe("Pas envoyé");
  });
});
