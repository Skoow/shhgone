// Clé de la liste de « Salons » (décision du propriétaire du 6 décembre : code d'accès retiré,
// confirmation par passkey sur Salons) : état local (sel, enveloppe PRF), enveloppe de K_L par la
// sortie PRF d'une passkey du compte, scellé des entrées. Dérivation du moteur remplacée par
// SHA-256 (le HKDF du moteur est prouvé par engine/salons-cle.test.ts).
import { describe, expect, it } from "vitest";
import { b64u, cleListeDepuisBrut, envelopperPrf, lireEtatCle, nouvelEtat, nouvelleCleListe, ouvrirEntree, ouvrirPrfBrut, scellerEntree, type DerivationPrf } from "./salons-cle";

const d: DerivationPrf = async (x) => new Uint8Array(await crypto.subtle.digest("SHA-256", x as Uint8Array<ArrayBuffer>));
const P = new Uint8Array(32).fill(0x41);
const ID = new Uint8Array([1, 2, 3, 4]);

describe("état local de la clé", () => {
  it("neuf : un sel de 32 octets, aucune enveloppe ; relu tel quel", () => {
    const e = nouvelEtat();
    expect(e.v).toBe(2);
    expect(e.sel).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(e.prf).toBeUndefined();
    expect(lireEtatCle(JSON.parse(JSON.stringify(e)))).toEqual(e);
    expect(nouvelEtat().sel).not.toBe(e.sel);
  });

  it("ancien état du code d'accès (v: 1) ou mal formé : null", () => {
    expect(lireEtatCle({ v: 1, sel: "x", code: { iv: "a", ct: "b" }, echecs: 0, attenteJusqua: 0, pages: { parametres: true, salons: true, partages: true } })).toBeNull();
    expect(lireEtatCle({ v: 2, sel: "trop-court" })).toBeNull();
    expect(lireEtatCle(null)).toBeNull();
    expect(lireEtatCle("verrou")).toBeNull();
    // Enveloppe mal formée : ignorée (l'état reste, sans PRF).
    const e = nouvelEtat();
    expect(lireEtatCle({ ...e, prf: { id: "AQID", enveloppe: { iv: 1 } } })).toEqual(e);
  });
});

describe("enveloppe PRF de K_L", () => {
  it("la même passkey et la même sortie PRF rouvrent K_L ; une autre passkey ou une autre sortie, non", async () => {
    const e0 = nouvelEtat();
    const n = await nouvelleCleListe();
    const e = await envelopperPrf(e0, ID, n.brut, P, d);
    expect(e.sel).toBe(e0.sel);
    expect(e.prf?.id).toBe(b64u(ID));
    // Aucun secret en clair dans l'état gardé.
    expect(JSON.stringify(e)).not.toContain(b64u(n.brut));
    expect(JSON.stringify(e)).not.toContain(b64u(P));
    const clair = new TextEncoder().encode('{"nom":"Atelier","retour":null}');
    const s = await scellerEntree(n.cle, clair);
    const k = await cleListeDepuisBrut((await ouvrirPrfBrut(e, ID, P, d))!);
    expect(k).not.toBeNull();
    expect(new TextDecoder().decode((await ouvrirEntree(k!, s))!)).toBe('{"nom":"Atelier","retour":null}');
    expect(k!.extractable).toBe(false);
    expect(await ouvrirPrfBrut(e, new Uint8Array([9]), P, d)).toBeNull();
    expect(await ouvrirPrfBrut(e, ID, new Uint8Array(32).fill(0x42), d)).toBeNull();
    expect(await ouvrirPrfBrut(e0, ID, P, d)).toBeNull();
  });

  it("sortie PRF de mauvaise taille refusée", async () => {
    const n = await nouvelleCleListe();
    await expect(envelopperPrf(nouvelEtat(), ID, n.brut, new Uint8Array(16), d)).rejects.toThrow("prf_invalide");
  });
});

describe("scellé des entrées", () => {
  it("une autre K_L (ancienne clé, ancien code d'accès) n'ouvre pas : null", async () => {
    const a = await nouvelleCleListe();
    const b = await nouvelleCleListe();
    const s = await scellerEntree(a.cle, new Uint8Array([1, 2, 3]));
    expect(await ouvrirEntree(b.cle, s)).toBeNull();
    expect(await ouvrirEntree(a.cle, s)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await ouvrirEntree(a.cle, { iv: s.iv, ct: "%%" })).toBeNull();
  });
});
