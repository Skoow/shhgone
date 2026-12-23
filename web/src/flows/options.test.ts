import { describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { createOptions, sendRights, viewableInBrowser, viewOnlyBlockers, type OptionsDeps } from "./options.svelte";
import { MAX_OPENS, PW_TRIES, generatePassword, PASSWORD_ALPHABET } from "../index";
import { PW_BLOCK_HOURS, PW_TRIES_TOTAL } from "../limits";

function make(over: Partial<OptionsDeps> = {}) {
  let n = 0;
  return createOptions({ generate: () => `Gen${++n}abcd`.slice(0, 8), ...over });
}

describe("createOptions (UI §9.3)", () => {
  it("défauts : 12 h, 1 ouverture, SANS mot de passe (D42-28 : désactivé par défaut, mot de passe déjà généré), voir et enregistrer", () => {
    const o = make();
    expect(o.ttlHours).toBe(12);
    expect(o.maxOpens).toBe(1);
    expect(o.protect).toBe(false);
    expect(o.password).toBeNull();
    expect(o.generated).toBe("Gen1abcd");
    expect(o.rights).toBe("enregistrer");
  });

  it("« Protéger par un mot de passe » (D42-28) : activé, le mot de passe généré est utilisé ; désactivé, null", () => {
    const o = make();
    o.protect = true;
    expect(o.password).toBe("Gen1abcd");
    o.regenerate();
    expect(o.password).toBe("Gen2abcd");
    o.protect = false;
    expect(o.password).toBeNull();
    expect(o.generated).toBe("Gen2abcd");
    // Seul un vrai booléen active la protection.
    o.protect = "oui" as unknown as boolean;
    expect(o.protect).toBe(false);
  });

  it("mot de passe toujours généré (D41-15) : aucune saisie possible", () => {
    const o = make();
    for (const k of ["setCustom", "useGenerated", "custom", "mode", "check", "blockReason"]) expect(k in o, k).toBe(false);
    expect(Object.getOwnPropertyDescriptor(o, "password")?.set).toBeUndefined();
  });

  it("regenerate : un nouveau à chaque appel, sans limite", () => {
    const o = make();
    o.protect = true;
    for (let i = 2; i < 30; i++) {
      o.regenerate();
      expect(o.password).toBe(`Gen${i}abcd`.slice(0, 8));
    }
  });

  it("ouvertures bornées 1 à 10, durée parmi 1, 6, 12, 24", () => {
    const o = make();
    o.maxOpens = 0;
    expect(o.maxOpens).toBe(1);
    o.maxOpens = 11;
    expect(o.maxOpens).toBe(MAX_OPENS);
    o.maxOpens = 3.7;
    expect(o.maxOpens).toBe(3);
    o.ttlHours = 5 as never;
    expect(o.ttlHours).toBe(12);
    o.ttlHours = 24;
    expect(o.ttlHours).toBe(24);
  });

  it("droits : téléchargement autorisé par défaut ; coupé → voir ; coffre seulement en sous-option et là où il existe", () => {
    const o = make({ vaultAllowed: () => true });
    expect(o.allowDownload).toBe(true);
    expect(o.keepVault).toBe(false);
    expect(o.rights).toBe("enregistrer");
    o.keepVault = true;
    expect(o.rights).toBe("coffre");
    o.allowDownload = false;
    expect(o.rights).toBe("voir");
    expect(o.keepVault).toBe(false); // le coffre suppose le téléchargement
    o.allowDownload = true;
    expect(o.rights).toBe("coffre"); // le choix est retrouvé
    const p = make({ vaultAllowed: () => false });
    p.keepVault = true;
    expect(p.keepVault).toBe(false);
    expect(p.rights).toBe("enregistrer");
    p.rights = "coffre";
    expect(p.rights).toBe("enregistrer");
    p.rights = "voir";
    expect(p.allowDownload).toBe(false);
  });

  it("sendRights : le coffre porte la durée du partage (keep_ttl_h, S5), les autres droits non", () => {
    const o = make({ vaultAllowed: () => true });
    o.ttlHours = 6;
    expect(sendRights(o)).toEqual({ rights: "enregistrer" });
    o.keepVault = true;
    expect(sendRights(o)).toEqual({ rights: "coffre", keepTtlH: 6 });
    o.allowDownload = false;
    expect(sendRights(o)).toEqual({ rights: "voir" });
  });

  it("plus aucun texte de saisie ni de règle de mot de passe (D41-15)", () => {
    for (const d of [fr, en])
      for (const k of Object.keys(d)) expect(/^options\.(block\.mdp_|pw\.(own|useGenerated|field|show|hide|rule\.|strength\.|length|tip))/.test(k), k).toBe(false);
  });

  it("phrase des options : pluriel et valeurs lues dans les constantes, chiffres jamais écrits en dur", async () => {
    const { setLang, t } = await import("../i18n/i18n.svelte");
    setLang("fr");
    // Un nombre et son unité ne se séparent pas (espace insécable, règle des dictionnaires).
    expect(t("options.summary", { ttl: "12 h", opens: t("options.opens.count", { n: 1 }) })).toBe(
      // Résumé raccourci (retours du 12 décembre, 9f9f34c3) : la fin est dite sur Lien prêt (« Actif encore … · jusqu'au … »).
      "1\u202fouverture maximum, pendant 12\u202fh.",
    );
    expect(t("options.summary.mdp", { ttl: "12 h", opens: t("options.opens.count", { n: 1 }) })).toMatch(/ maximum, pendant 12\sh, avec un mot de passe\.$/u);
    expect(t("options.opens.count", { n: 3 })).toBe("3 ouvertures");
    // Campagne d'essais, n° 22 : la connexion est bloquée ; le partage n'est supprimé qu'au-delà du filet.
    expect(t("options.tries", { n: PW_TRIES, h: PW_BLOCK_HOURS, total: PW_TRIES_TOTAL })).toBe(
      `${PW_TRIES}\u202fessais ratés depuis une même connexion la bloquent pour ce partage pendant ${PW_BLOCK_HOURS}\u202fh\u202f; au-delà de ${PW_TRIES_TOTAL}\u202fessais ratés en tout, le partage est supprimé.`,
    );
    setLang("en");
    expect(t("options.opens.count", { n: 1 })).toBe("1 open");
    setLang("fr");
  });
});

describe("formules payantes", () => {
  it("sans pass : formule refusée ; pass retiré après coup : retour au gratuit, durée ramenée dans ses limites", () => {
    const o = make();
    o.formule = "pro";
    expect(o.formule).toBe("free");
    o.formules = ["pro"];
    o.formule = "pro";
    o.ttlHours = 168;
    expect([o.formule, o.ttlHours]).toEqual(["pro", 168]);
    o.formules = [];
    expect(o.formule).toBe("free");
    expect(o.ttlHours).toBeLessThanOrEqual(24);
  });

  it("coffre d'un partage de 7 jours : gardé 24 h au plus chez le destinataire", () => {
    expect(sendRights({ rights: "coffre", ttlHours: 168 })).toEqual({ rights: "coffre", keepTtlH: 24 });
    expect(sendRights({ rights: "coffre", ttlHours: 6 })).toEqual({ rights: "coffre", keepTtlH: 6 });
  });
});

describe("mot de passe généré (spec §31)", () => {
  it("11 caractères de l'alphabet, 4 familles, aucun ambigu (répartition : engine/password.test.ts)", () => {
    for (let i = 0; i < 500; i++) {
      const p = generatePassword();
      expect(p).toHaveLength(11);
      expect([...p].every((c) => PASSWORD_ALPHABET.includes(c))).toBe(true);
      expect(/[a-z]/.test(p) && /[A-Z]/.test(p) && /[2-9]/.test(p) && /[!#$%+=?@&*\-/:;()]/.test(p)).toBe(true);
      expect(/[0O1lIo|]/.test(p)).toBe(false);
    }
  });

  it("tirage par crypto.getRandomValues", () => {
    const spy = vi.spyOn(crypto, "getRandomValues");
    generatePassword();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("sans téléchargement (spec §34)", () => {
  it("ce que le navigateur n'affiche pas : archive, bureautique, plus de 200 Mio ; un texte s'affiche toujours", () => {
    const items = [
      { kind: "text", base: "Texte 1", ext: "", mime: "text/plain", size: 3 },
      { kind: "file", base: "a", ext: ".jpg", mime: "image/jpeg", size: 3 },
      { kind: "file", base: "b", ext: ".zip", mime: "application/zip", size: 3 },
      { kind: "file", base: "c", ext: ".docx", mime: "", size: 3 },
      { kind: "file", base: "d", ext: ".mp4", mime: "video/mp4", size: 300 * 1048576 },
      { kind: "file", base: "e", ext: ".pdf", mime: "application/pdf", size: 3 },
      { kind: "file", base: "f", ext: ".svg", mime: "image/svg+xml", size: 3 },
    ] as const;
    // PDF : visionneuse en cadre isolé, même règle que le destinataire ; SVG : jamais
    // affiché (scan).
    expect(viewOnlyBlockers(items)).toEqual(["b.zip", "c.docx", "d.mp4", "f.svg"]);
    expect(viewableInBrowser(items[5])).toBe(true);
    expect(viewableInBrowser(items[0])).toBe(true);
    expect(viewableInBrowser(items[1])).toBe(true);
  });
});
