// Raison d'un envoi refusé sous la bulle : « plein » (0x0C, serveur plein ; plus de plafond de
// messages par salon depuis le 7 décembre) a son propre texte, clair,
// en français et en anglais, jamais le « Pas envoyé » générique.
import { afterEach, describe, expect, it } from "vitest";
import { setLang, t } from "../../i18n/i18n.svelte";
import { formatDuration } from "../../i18n/format";
import { texteEchec } from "./echec";

const BUDGET = 2147483648;
afterEach(() => setLang("fr"));

describe("texteEchec", () => {
  it("plein (0x0C) : message clair, FR et EN, distinct du générique", () => {
    setLang("fr");
    const fr = texteEchec("plein", "fr", BUDGET);
    expect(fr).toBe("Message non envoyé : le serveur est plein et ne peut pas garder de nouveaux messages pour l'instant. La place revient à mesure que des messages s'effacent ; renouveler la discussion repart d'une conversation vide.");
    expect(fr).not.toBe(texteEchec("inconnu", "fr", BUDGET));
    expect(texteEchec("inconnu", "fr", BUDGET)).toBe("Pas envoyé");
    setLang("en");
    const en = texteEchec("plein", "en", BUDGET);
    expect(en).toBe("Message not sent: the server is full and cannot keep any new messages for now. Space comes back as messages are erased; renewing the chat starts again with an empty conversation.");
    expect(texteEchec("inconnu", "en", BUDGET)).toBe("Not sent");
  });

  it("autres raisons inchangées : trop long, limite, budget, serveur plein pour une pièce", () => {
    setLang("fr");
    expect(texteEchec("full", "fr", BUDGET)).toBe("Le serveur est plein pour l'instant. Réessayez plus tard.");
    expect(texteEchec("budget", "fr", BUDGET)).toContain("2");
    for (const [code, texte] of [
      ["limite:90", t("salon.piece.err.limite", { duree: formatDuration(90, "fr") })],
      ["debit:90", t("err.rate", { duration: formatDuration(90, "fr") })],
      ["trop_grand", t("salon.room.toolong.json")],
      ["quota", t("salon.piece.err.quota")],
      ["vocal_trop_long", t("salon.piece.err.vocal_trop_long")],
      ["trop_gros", t("salon.piece.err.trop_gros")],
      ["chiffrement_echec", t("salon.piece.err.chiffrement_echec")],
    ] as const) expect(texteEchec(code, "fr", BUDGET), code).toBe(texte);
  });

  it("place du salon (budget:reste) : dit que l'espace des fichiers de la discussion est plein (vocaux hors budget, 6 décembre)", () => {
    setLang("fr");
    expect(texteEchec("budget:0", "fr", BUDGET)).toBe("Pas envoyé : l'espace des fichiers de la discussion est plein pour ce fichier (reste : 0 octet sur 2 Go).");
    expect(texteEchec("budget:1048576", "fr", BUDGET)).toBe("Pas envoyé : l'espace des fichiers de la discussion est plein pour ce fichier (reste : 1 Mo sur 2 Go).");
    expect(texteEchec("budget:0", "fr", BUDGET)).not.toMatch(/vocal|vocaux|pièces jointes/u);
    setLang("en");
    expect(texteEchec("budget:0", "en", BUDGET)).toBe("Not sent: the chat's space for files is too full for this file (0 bytes left out of 2 GB).");
    expect(texteEchec("budget:1048576", "en", BUDGET)).toBe("Not sent: the chat's space for files is too full for this file (1 MB left out of 2 GB).");
    expect(texteEchec("budget:0", "en", BUDGET)).not.toBe(texteEchec("budget_compte", "en", BUDGET));
  });

  it("budget de fichiers du compte (6 décembre) : message clair, FR et EN, sans chiffre, distinct du budget du salon", () => {
    setLang("fr");
    const fr = texteEchec("budget_compte", "fr", BUDGET);
    expect(fr).toBe("Pas envoyé\u202f: l'espace des fichiers du compte qui a créé cette discussion est plein (il est partagé entre toutes ses discussions). La place revient à mesure que les fichiers s'effacent.");
    expect(fr).not.toBe(texteEchec("inconnu", "fr", BUDGET));
    expect(fr).not.toBe(texteEchec("budget", "fr", BUDGET));
    expect(fr).not.toMatch(/\d/);
    setLang("en");
    const en = texteEchec("budget_compte", "en", BUDGET);
    expect(en).toBe("Not sent: the space for files of the account that created this chat is full (it is shared by all of its chats). Space comes back as files are erased.");
    expect(en).not.toBe(texteEchec("inconnu", "en", BUDGET));
    expect(en).not.toMatch(/\d/);
  });
});
