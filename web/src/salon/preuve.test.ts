// Preuve de membre (salon/preuve.ts) : purge au démarrage des entrées échues, sans rouvrir leurs
// salons, et sans créer la base quand elle n'existe pas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { ecrire, ecrireEtat, effacerEtat, importerCle, indexEtat, lireEtat, lireSel, purgerEchues, type Contenu, type EtatGarde } from "./preuve";

const HEURE = 3_600_000;
const contenu: Contenu = { jeton: "A".repeat(43), siege: 1, pseudo: "x", couleur: 0, kMaitre: new Uint8Array(32) };
const index = (n: number) => new Uint8Array(16).fill(n);
const sel = new Uint8Array(16).fill(9);

let idb: FakeIdb;
beforeEach(() => {
  idb = fakeIndexedDB();
  vi.stubGlobal("indexedDB", idb);
});
afterEach(() => vi.unstubAllGlobals());

describe("purgerEchues", () => {
  it("retire les entrées échues de tous les salons et garde les autres", async () => {
    const maintenant = Date.now();
    const cle = await importerCle(new Uint8Array(32).fill(1));
    await ecrire(index(1), cle, sel, contenu, maintenant - 2 * HEURE); // salon fini
    await ecrire(index(2), cle, sel, contenu, maintenant + 2 * HEURE); // salon en cours
    await ecrire(index(3), cle, sel, contenu, maintenant - 5 * HEURE); // salon fini
    expect(idb.raw().get("shhdrop-salon")!.get("preuves")!.size).toBe(3);
    await purgerEchues(maintenant);
    const restes = idb.raw().get("shhdrop-salon")!.get("preuves")!;
    expect(restes.size).toBe(1);
    expect(await lireSel(index(2))).toEqual(sel);
  });

  it("base absente : rien n'est créé", async () => {
    await purgerEchues();
    expect(idb.raw().has("shhdrop-salon")).toBe(false);
  });

  it("stockage refusé : aucune erreur", async () => {
    idb.failOpen = true;
    await expect(purgerEchues()).resolves.toBeUndefined();
  });
});

// État du salon gardé sur l'appareil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5).
describe("état gardé (magasin etats)", () => {
  const J = "J".repeat(43);
  const etat = (): EtatGarde => ({
    etat: new Uint8Array([5, 6, 7, 8]),
    jeton: J,
    siege: 3,
    nonce: new Uint8Array(16).fill(4),
    dernierSeq: 120,
    depart: 7,
    dernierR: 2,
    places: 12,
    // Le premier déjà lu (instant gardé), le second pas encore : au retour, il ouvre le fil.
    journal: [
      { seq: 100, siege: 1, epoque: 4, env: new TextEncoder().encode('{"secret":"bonjour avant"}'), vuMs: 1_796_000_000_000 },
      { seq: 101, siege: 2, epoque: 4, env: new TextEncoder().encode('{"secret":"pas encore lu"}'), vuMs: null },
    ],
    carnet: [{ siege: 1, pseudo: "Bruno", couleur: 4, sig: new Uint8Array(64).fill(3) }],
  });
  const cleIdb = (x: Uint8Array) => btoa(String.fromCharCode(...x)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

  it("aller-retour ; rien en clair dans la base ; clé non extractible", async () => {
    const i = await indexEtat(J);
    expect(i).toHaveLength(16);
    await ecrireEtat(i, etat(), Date.now() + HEURE);
    expect(await lireEtat(i)).toEqual(etat());
    const brut = idb.raw().get("shhdrop-salon")!.get("etats")!;
    expect(brut.size).toBe(1);
    const rec = [...brut.values()][0] as { cle: CryptoKey; paquet: Uint8Array };
    expect(rec.cle.extractable).toBe(false);
    const texte = new TextDecoder().decode(rec.paquet);
    for (const clair of ["bonjour avant", "Bruno", J]) expect(texte).not.toContain(clair);
    // L'index n'est ni le jeton ni SHA-256(jeton) (que le serveur garde).
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(J))).slice(0, 16);
    expect(i).not.toEqual(h);
  });

  it("paquet lié à son index : déplacé, il ne s'ouvre pas et part", async () => {
    const i = await indexEtat(J);
    const autre = await indexEtat("K".repeat(43));
    await ecrireEtat(i, etat(), Date.now() + HEURE);
    const brut = idb.raw().get("shhdrop-salon")!.get("etats")!;
    brut.set(cleIdb(autre), brut.get(cleIdb(i)));
    expect(await lireEtat(autre)).toBeNull();
    expect(brut.has(cleIdb(autre))).toBe(false);
    expect(await lireEtat(i)).not.toBeNull();
  });

  it("échu : non lu et effacé ; effacerEtat ; purge au démarrage des deux magasins", async () => {
    const i = await indexEtat(J);
    await ecrireEtat(i, etat(), Date.now() - 2 * HEURE);
    expect(await lireEtat(i)).toBeNull();
    expect(idb.raw().get("shhdrop-salon")!.get("etats")!.size).toBe(0);
    await ecrireEtat(i, etat(), Date.now() + 2 * HEURE);
    await effacerEtat(i);
    expect(await lireEtat(i)).toBeNull();
    const maintenant = Date.now();
    const cle = await importerCle(new Uint8Array(32).fill(1));
    await ecrire(index(1), cle, sel, contenu, maintenant - 2 * HEURE);
    await ecrireEtat(i, etat(), maintenant - 2 * HEURE);
    await ecrireEtat(await indexEtat("K".repeat(43)), etat(), maintenant + 2 * HEURE);
    await purgerEchues(maintenant);
    expect(idb.raw().get("shhdrop-salon")!.get("preuves")!.size).toBe(0);
    expect(idb.raw().get("shhdrop-salon")!.get("etats")!.size).toBe(1);
  });

  it("base de version 1 (preuves seulement) : montée en version 2 sans perte", async () => {
    await new Promise<void>((ok) => {
      const r = idb.open("shhdrop-salon", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("preuves");
      r.onsuccess = () => {
        r.result.close();
        ok();
      };
    });
    await purgerEchues(); // base de version 1 : lue telle quelle, rien n'est créé
    expect(idb.raw().get("shhdrop-salon")!.has("etats")).toBe(false);
    const cle = await importerCle(new Uint8Array(32).fill(1));
    await ecrire(index(2), cle, sel, contenu, Date.now() + HEURE);
    const i = await indexEtat(J);
    await ecrireEtat(i, etat(), Date.now() + HEURE);
    expect(await lireSel(index(2))).toEqual(sel);
    expect(await lireEtat(i)).toEqual(etat());
  });

  it("stockage refusé : aucune erreur, rien de relu", async () => {
    idb.failOpen = true;
    const i = await indexEtat(J);
    await expect(ecrireEtat(i, etat(), Date.now() + HEURE)).resolves.toBeUndefined();
    expect(await lireEtat(i)).toBeNull();
  });
});
