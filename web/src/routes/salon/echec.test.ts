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

  it("place du salon (budget:reste) : dit que l'espace des pièces jointes et des vocaux du salon est plein, vaut pour un fichier comme pour un vocal (6 décembre)", () => {
    setLang("fr");
    expect(texteEchec("budget:0", "fr", BUDGET)).toBe("Pas envoyé : l'espace des pièces jointes et des vocaux du salon est plein pour cet envoi (reste : 0 octet sur 2 Go).");
    expect(texteEchec("budget:1048576", "fr", BUDGET)).toBe("Pas envoyé : l'espace des pièces jointes et des vocaux du salon est plein pour cet envoi (reste : 1 Mo sur 2 Go).");
    expect(texteEchec("budget:0", "fr", BUDGET)).not.toContain("fichier");
    setLang("en");
    expect(texteEchec("budget:0", "en", BUDGET)).toBe("Not sent: the room's space for attachments and voice messages is too full for this item (0 bytes left out of 2 GB).");
    expect(texteEchec("budget:1048576", "en", BUDGET)).toBe("Not sent: the room's space for attachments and voice messages is too full for this item (1 MB left out of 2 GB).");
    expect(texteEchec("budget:0", "en", BUDGET)).not.toBe(texteEchec("budget_compte", "en", BUDGET));
  });

  it("budget de pièces du compte (6 décembre) : message clair, FR et EN, sans chiffre, distinct du budget du salon", () => {
    setLang("fr");
    const fr = texteEchec("budget_compte", "fr", BUDGET);
    expect(fr).toBe("Pas envoyé\u202f: l'espace des pièces jointes et des vocaux du compte qui a créé ce salon est plein (il est partagé entre tous ses salons). La place revient à mesure que les pièces s'effacent.");
    expect(fr).not.toBe(texteEchec("inconnu", "fr", BUDGET));
    expect(fr).not.toBe(texteEchec("budget", "fr", BUDGET));
    expect(fr).not.toMatch(/\d/);
    setLang("en");
    const en = texteEchec("budget_compte", "en", BUDGET);
    expect(en).toBe("Not sent: the space for attachments and voice messages of the account that created this room is full (it is shared by all of its rooms). Space comes back as attachments and voice messages are erased.");
    expect(en).not.toBe(texteEchec("inconnu", "en", BUDGET));
    expect(en).not.toMatch(/\d/);
  });
});
