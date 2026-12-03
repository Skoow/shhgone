// Verrou de « Salons » (D42-70), partie pure : enveloppe de K_L par la clé du code, mauvais
// code, limite d'essais (5 libres puis 30 s, 1 min, 5 min, 15 min, 1 h), échec écrit avant le
// calcul, seconde enveloppe par la sortie PRF d'une passkey locale, scellé des entrées. Les
// dérivations du moteur sont remplacées par SHA-256 de WebCrypto (prouvées à part :
// engine/verrou.test.ts) ; l'AES-GCM est celui de WebCrypto, comme dans le site.
import { describe, expect, it } from "vitest";
import { ATTENTES_MS, ESSAIS_LIBRES, ajouterBio, attenteApres, creerVerrou, essayerCode, identifiantBio, lireEtat, nouvelleCleListe, ouvrirEntree, ouvrirParBio, scellerEntree, selBio, type Derivations, type EtatVerrou } from "./verrou";

const sha = async (...p: Uint8Array[]) => {
  const n = p.reduce((a, b) => a + b.length, 0);
  const all = new Uint8Array(n);
  let o = 0;
  for (const x of p) all.set(x, (o += x.length) - x.length);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
};
const enc = (s: string) => new TextEncoder().encode(s);
const appels: string[] = [];
const D: Derivations = {
  code: async (code, sel) => (appels.push("code:" + code), sha(enc("code"), enc(code), sel)),
  prf: async (s) => (appels.push("prf"), sha(enc("prf"), s)),
};
const ecrivain = () => {
  const ecrits: EtatVerrou[] = [];
  return { ecrits, ecrire: async (e: EtatVerrou) => (ecrits.push(e), true) };
};
const clair = enc('{"nom":"Projet","retour":null}');
async function memeCle(a: CryptoKey, b: CryptoKey) {
  const s = await scellerEntree(a, clair);
  expect(await ouvrirEntree(b, s)).toEqual(clair);
}

describe("verrou de Salons", () => {
  it("activation : K_L enveloppée par la clé du code ; rien de secret dans l'état ; le bon code rouvre la même K_L", async () => {
    const { etat, cle, brut } = await creerVerrou("0427", D);
    expect(brut).toHaveLength(32);
    expect(etat).toMatchObject({ v: 1, echecs: 0, attenteJusqua: 0 });
    expect(etat.bio).toBeUndefined();
    const json = JSON.stringify(etat);
    expect(json).not.toContain("0427");
    expect(json).not.toContain(Buffer.from(brut).toString("base64url"));
    expect(lireEtat(JSON.parse(json))).toEqual(etat);
    const w = ecrivain();
    const r = await essayerCode(etat, "0427", 1000, D, w.ecrire);
    expect(r.ok).toBe(true);
    if (r.ok) await memeCle(cle, r.cle);
    // Échec écrit d'abord (pessimiste), puis remis à zéro.
    expect(w.ecrits.map((e) => e.echecs)).toEqual([1, 0]);
    // Sel aléatoire : deux activations du même code ne donnent pas le même état.
    expect((await creerVerrou("0427", D)).etat.sel).not.toBe(etat.sel);
  });

  it("code mal formé refusé à l'activation", async () => {
    for (const c of ["", "123", "12345", "12a4", "١٢٣٤"]) await expect(creerVerrou(c, D)).rejects.toThrow("code_invalide");
  });

  it("mauvais code : refusé, compté ; la clé n'est pas rendue", async () => {
    const { etat } = await creerVerrou("1111", D);
    const w = ecrivain();
    const r = await essayerCode(etat, "1112", 0, D, w.ecrire);
    expect(r).toMatchObject({ ok: false, raison: "mauvais", etat: { echecs: 1, attenteJusqua: 0 } });
    expect(w.ecrits).toHaveLength(1);
    // Un code mal formé compte aussi comme un essai, sans calcul.
    appels.length = 0;
    const r2 = await essayerCode(r.etat, "abc", 0, D, w.ecrire);
    expect(r2).toMatchObject({ ok: false, raison: "mauvais", etat: { echecs: 2 } });
    expect(appels).toEqual([]);
  });

  it("limite d'essais : 5 libres, puis 30 s, 1 min, 5 min, 15 min, puis 1 h à chaque échec ; pendant l'attente, aucun calcul", async () => {
    expect([0, 1, 4].map(attenteApres)).toEqual([0, 0, 0]);
    expect([5, 6, 7, 8, 9, 10, 50].map(attenteApres)).toEqual([30_000, 60_000, 300_000, 900_000, 3_600_000, 3_600_000, 3_600_000]);
    expect(ESSAIS_LIBRES).toBe(5);
    expect(ATTENTES_MS[0]).toBe(30_000);
    let { etat } = await creerVerrou("2468", D);
    const w = ecrivain();
    let now = 10_000;
    for (let i = 1; i <= 5; i++) {
      const r = await essayerCode(etat, "0000", now, D, w.ecrire);
      expect(r.ok).toBe(false);
      etat = r.etat;
    }
    expect(etat).toMatchObject({ echecs: 5, attenteJusqua: now + 30_000 });
    // Pendant l'attente : refus « attente », même avec le bon code, sans dérivation ni écriture.
    appels.length = 0;
    const n = w.ecrits.length;
    const bloque = await essayerCode(etat, "2468", now + 29_999, D, w.ecrire);
    expect(bloque).toMatchObject({ ok: false, raison: "attente" });
    expect(appels).toEqual([]);
    expect(w.ecrits).toHaveLength(n);
    // Après l'attente, le bon code ouvre et remet le compteur à zéro.
    now += 30_000;
    const ok = await essayerCode(etat, "2468", now, D, w.ecrire);
    expect(ok).toMatchObject({ ok: true, etat: { echecs: 0, attenteJusqua: 0 } });
  });

  it("stockage refusé : l'essai n'a pas lieu (l'échec ne peut pas être compté)", async () => {
    const { etat } = await creerVerrou("1357", D);
    appels.length = 0;
    const r = await essayerCode(etat, "1357", 0, D, async () => false);
    expect(r).toMatchObject({ ok: false, raison: "stockage", etat });
    expect(appels).toEqual([]);
  });

  it("enveloppe changée ou d'un autre état : refusée comme un mauvais code", async () => {
    const a = (await creerVerrou("1234", D)).etat;
    const b = (await creerVerrou("1234", D)).etat;
    const melange: EtatVerrou = { ...a, code: b.code };
    expect((await essayerCode(melange, "1234", 0, D, ecrivain().ecrire)).ok).toBe(false);
  });

  it("brut : copie de K_L rendue seulement sur demande (passkey à ajouter)", async () => {
    const { etat, brut } = await creerVerrou("8642", D);
    const sans = await essayerCode(etat, "8642", 0, D, ecrivain().ecrire);
    expect(sans.ok && sans.brut).toBeUndefined();
    const avec = await essayerCode(etat, "8642", 0, D, ecrivain().ecrire, true);
    expect(avec.ok && avec.brut).toEqual(brut);
  });

  it("passkey locale (couche simulée) : seconde enveloppe par HKDF(PRF) ; une autre sortie PRF n'ouvre pas ; le code marche toujours", async () => {
    const kl = nouvelleCleListe();
    const { etat, cle, brut } = await creerVerrou("5555", D, kl);
    expect(brut).toEqual(kl);
    const id = new Uint8Array([1, 2, 3]);
    const sel = new Uint8Array(32).fill(9);
    const prf = new Uint8Array(32).fill(4);
    const avecBio = await ajouterBio(etat, brut, id, sel, prf, D);
    expect(identifiantBio(avecBio)).toEqual(id);
    expect(selBio(avecBio)).toEqual(sel);
    expect(JSON.stringify(avecBio)).not.toContain(Buffer.from(prf).toString("base64url"));
    expect(lireEtat(JSON.parse(JSON.stringify(avecBio)))).toEqual(avecBio);
    const k = await ouvrirParBio(avecBio, prf, D);
    expect(k).not.toBeNull();
    await memeCle(cle, k!);
    expect(await ouvrirParBio(avecBio, new Uint8Array(32).fill(5), D)).toBeNull();
    expect(await ouvrirParBio(avecBio, new Uint8Array(16), D)).toBeNull();
    expect(await ouvrirParBio(etat, prf, D)).toBeNull();
    await expect(ajouterBio(etat, brut, id, sel, new Uint8Array(31), D)).rejects.toThrow("prf_invalide");
    expect((await essayerCode(avecBio, "5555", 0, D, ecrivain().ecrire)).ok).toBe(true);
  });

  it("scellé d'une entrée : AES-GCM sous K_L ; une autre K_L ou un octet changé ne l'ouvre pas", async () => {
    const a = (await creerVerrou("1234", D)).cle;
    const b = (await creerVerrou("1234", D)).cle;
    const s = await scellerEntree(a, clair);
    expect(await ouvrirEntree(a, s)).toEqual(clair);
    expect(await ouvrirEntree(b, s)).toBeNull();
    const ct = Buffer.from(s.ct, "base64url");
    ct[0]! ^= 1;
    expect(await ouvrirEntree(a, { iv: s.iv, ct: ct.toString("base64url") })).toBeNull();
    expect(await ouvrirEntree(a, { iv: "!!", ct: s.ct })).toBeNull();
  });

  it("état relu : mal formé → null (verrou considéré absent par l'appelant)", () => {
    expect(lireEtat(null)).toBeNull();
    expect(lireEtat({ v: 2 })).toBeNull();
    expect(lireEtat({ v: 1, sel: "x", code: { iv: "a", ct: "b" }, echecs: -1, attenteJusqua: 0 })).toBeNull();
    // Verrou d'avant D42-88 (sans `pages`) : Salons protégé, Partages seulement si « Reçus » était verrouillé (`true`).
    const base = { v: 1, sel: "x", code: { iv: "a", ct: "b" }, echecs: 0, attenteJusqua: 0 };
    const ancien = { parametres: false, salons: true, partages: false };
    expect(lireEtat({ ...base, bio: { id: 1 } })).toEqual({ ...base, pages: ancien });
    expect(lireEtat({ ...base, recus: true })).toEqual({ ...base, pages: { ...ancien, partages: true } });
    for (const recus of [false, 1, "oui", null]) expect(lireEtat({ ...base, recus })).toEqual({ ...base, pages: ancien });
    // D42-88 : `pages` relu tel quel ; mal formé : tout protégé (jamais moins).
    const p = { parametres: true, salons: false, partages: true };
    expect(lireEtat({ ...base, pages: p, recus: false })).toEqual({ ...base, pages: p });
    for (const pages of [null, 1, { parametres: true }, { parametres: 1, salons: false, partages: false }])
      expect(lireEtat({ ...base, pages })).toEqual({ ...base, pages: { parametres: true, salons: true, partages: true } });
  });
});
