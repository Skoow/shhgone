// Barres de quota (9 décembre) : seuils, usages connus ou non, page d'envoi, salons du jour.
import { beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { niveauDe, quotasDe, quotasEnvoi, salonsDuJour } from "./quotas";

const GIO = 1024 ** 3;
const sp = (s: string) => s.replace(/\s+/gu, " ");

describe("quotas", () => {
  beforeEach(async () => {
    await setLang("fr");
  });
  it("seuils : menthe, ambre dès 80 %, rouge à 100 % ; inconnu : aucun niveau", async () => {
    expect(niveauDe(0, 4)).toBe("normal");
    expect(niveauDe(3.19, 4)).toBe("normal");
    expect(niveauDe(3.2, 4)).toBe("proche");
    expect(niveauDe(4, 4)).toBe("atteint");
    expect(niveauDe(5, 4)).toBe("atteint");
    expect(niveauDe(null, 4)).toBeNull();
  });

  it("Gratuit : Envois du jour (sur 4 Go), Discussions créées aujourd'hui (sur 1), Fichiers des discussions (2 Go)", async () => {
    const q = quotasDe("free", { octetsJour: 3 * GIO, octetsMax: null, salonsAujourdhui: 0 }, "fr");
    expect(q.map((x) => x.id)).toEqual(["jour", "salons", "pieces"]);
    expect(q.map((x) => x.lib)).toEqual(["Envois du jour", "Discussions créées aujourd'hui", "Fichiers des discussions"]);
    expect(sp(q[0]!.valeur)).toBe("1 Go sur 4 Go");
    expect(q[0]!.utilise).toBe(1);
    expect(q[1]!.valeur).toBe("0 sur 1");
    expect(q[1]!.niveau).toBe("normal");
    // Fichiers des discussions : comptés au serveur seulement ; la limite seule, sans barre.
    expect(q[2]!.utilise).toBeNull();
    expect(sp(q[2]!.valeur)).toBe("2 Go au total");
    await setLang("en");
    const plein = quotasDe("free", { octetsJour: 0, salonsAujourdhui: 1 }, "en");
    expect(plein[0]!.niveau).toBe("atteint");
    expect(plein[1]!.niveau).toBe("atteint");
    expect(plein[1]!.valeur).toBe("1 of 1");
  });

  it("Gratuit : plafond du serveur plus bas que 4 Go (ENVOI-1) ; usage inconnu : la limite seule", async () => {
    const q = quotasDe("free", { octetsJour: GIO / 2, octetsMax: GIO / 2 }, "fr");
    expect(sp(q[0]!.valeur)).toBe("0 Go sur 0,5 Go");
    const inconnu = quotasDe("free", {}, "fr");
    expect(inconnu[0]!.utilise).toBeNull();
    expect(sp(inconnu[0]!.valeur)).toBe("4 Go par jour");
    expect(inconnu[1]!.valeur).toBe("1 par jour");
  });

  it("Plus, Pro : Envois du mois (150/300), du jour (15/30), Fichiers des discussions (6/10)", async () => {
    const pro = quotasDe("pro", { go: { reste: 21699, recharge: "2027-01-03", prochaine: "2027-01-03" } }, "fr");
    expect(pro.map((x) => x.id)).toEqual(["mois", "jour", "pieces"]);
    expect(sp(pro[0]!.valeur)).toBe("88,1 Go sur 300 Go");
    expect(pro[0]!.detail).toBe("Rechargé le 3 janv.");
    expect(sp(pro[1]!.valeur)).toBe("30 Go par jour");
    expect(pro[1]!.utilise).toBeNull();
    expect(sp(pro[2]!.valeur)).toBe("10 Go au total");
    await setLang("en");
    const plus = quotasDe("plus", { go: null }, "en");
    expect(sp(plus[0]!.valeur)).toBe("150 GB in total");
    expect(sp(plus[1]!.valeur)).toBe("15 GB per day");
    expect(sp(plus[2]!.valeur)).toBe("6 GB in total");
    await setLang("fr");
    expect(quotasDe("plus", { go: { reste: 900, recharge: "2027-01-05", prochaine: null } }, "fr")[0]!.detail).toBe("Offre jusqu'au 4 janv. inclus");
  });

  it("page d'envoi : « Envois du jour », plus « du mois » s'il est plus près de sa limite", async () => {
    expect(quotasEnvoi(quotasDe("free", { octetsJour: GIO }, "fr")).map((q) => q.id)).toEqual(["jour"]);
    // Payant : jour inconnu, mois connu (plus près) : les deux.
    expect(quotasEnvoi(quotasDe("pro", { go: { reste: 100, recharge: "2027-01-03" } }, "fr")).map((q) => q.id)).toEqual(["jour", "mois"]);
    // Mois inconnu aussi : le jour seul.
    expect(quotasEnvoi(quotasDe("pro", { go: null }, "fr")).map((q) => q.id)).toEqual(["jour"]);
  });

  it("salons créés aujourd'hui : jour de Paris, dates invalides ignorées", async () => {
    const midi = Date.parse("2026-12-09T11:00:00Z");
    expect(salonsDuJour([{ cree: midi - 3600_000 }, { cree: Date.parse("2026-12-08T23:30:00Z") }, { cree: Date.parse("2026-12-08T22:30:00Z") }, { cree: NaN }], midi)).toBe(2);
  });
});
