// Preuve de membre (salon/preuve.ts) : purge au démarrage des entrées échues, sans rouvrir leurs
// salons, et sans créer la base quand elle n'existe pas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { ecrire, ecrireEtat, ouvrir, effacerEtat, importerCle, indexEtat, lireEtat, lireSel, purgerEchues, type Contenu, type EtatGarde } from "./preuve";
import { effacerHistorique, surHistoriqueEfface } from "./historique";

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
    places: 12, silence: 0, averti: null,
    // Le premier déjà lu (instant gardé), le second pas encore : au retour, il ouvre le fil.
    journal: [
      { seq: 100, siege: 1, epoque: 4, env: new TextEncoder().encode('{"secret":"bonjour avant"}'), vuMs: 1_796_000_000_000 },
      { seq: 101, siege: 2, epoque: 4, env: new TextEncoder().encode('{"secret":"pas encore lu"}'), vuMs: null },
      { seq: 102, siege: 3, epoque: 4, env: new TextEncoder().encode('{"secret":"le nôtre"}'), vuMs: null, accuses: [[1, 2], [[1, 1000], [2, 1200]], [[1, 1500]], [], []] },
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

// « Effacer l'historique » de « Salons » (décision du propriétaire du 6 décembre) : la base est
// relue après l'effacement ; plus aucun message ni pièce jointe, l'état MLS des salons en cours reste.
describe("effacerHistorique", () => {
  const J = "J".repeat(43);
  const K = "K".repeat(43);
  const L = "L".repeat(43);
  const enc = (s: string) => new TextEncoder().encode(s);
  // Message de fichier : sa clé et sa référence de pièce sont dans l'enveloppe gardée.
  const etat = (jeton: string): EtatGarde => ({
    etat: new Uint8Array([5, 6, 7, 8]),
    jeton,
    siege: 3,
    nonce: new Uint8Array(16).fill(4),
    dernierSeq: 120,
    depart: 7,
    dernierR: 2,
    places: 12, silence: 0, averti: null,
    journal: [
      { seq: 100, siege: 1, epoque: 4, env: enc('{"k":"texte","x":"bonjour secret"}'), vuMs: 1_796_000_000_000 },
      { seq: 101, siege: 2, epoque: 4, env: enc('{"k":"piece","cle":"CLE-PIECE","id":"ID-PIECE"}'), vuMs: null },
      { seq: 102, siege: 2, epoque: 4, env: enc('{"k":"reaction","emoji":"+1"}'), vuMs: null },
    ],
    carnet: [{ siege: 1, pseudo: "Bruno", couleur: 4, sig: new Uint8Array(64).fill(3) }],
  });
  /** Tout ce qui reste dans la base, déchiffré avec les clés qu'elle garde (ce qu'un script du site pourrait relire). */
  async function toutRelire(): Promise<string> {
    const etats = idb.raw().get("shhdrop-salon")?.get("etats") ?? new Map();
    let tout = "";
    for (const [k, v] of etats) {
      const rec = v as { cle: CryptoKey; iv: Uint8Array<ArrayBuffer>; paquet: Uint8Array<ArrayBuffer> };
      const index = Uint8Array.from(atob(String(k).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const ad = new Uint8Array([...new TextEncoder().encode("shhdrop/v2/salon/etat"), ...index]);
      const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv, additionalData: ad }, rec.cle, rec.paquet);
      const texte = new TextDecoder().decode(clair);
      tout += texte;
      // Enveloppes gardées en base64url dans le clair : décodées aussi.
      for (const j of (JSON.parse(texte) as { journal: unknown[][] }).journal) tout += atob(String(j[3]).replace(/-/g, "+").replace(/_/g, "/"));
    }
    return tout;
  }

  it("journaux vidés dans la base relue, état MLS, carnet et preuves des salons en cours gardés ; échus effacés", async () => {
    const maintenant = Date.now();
    const cle = await importerCle(new Uint8Array(32).fill(1));
    await ecrire(index(1), cle, sel, contenu, maintenant + 2 * HEURE); // salon en cours
    await ecrire(index(2), cle, sel, contenu, maintenant - 2 * HEURE); // salon fini
    const [iJ, iK, iL] = await Promise.all([indexEtat(J), indexEtat(K), indexEtat(L)]);
    await ecrireEtat(iJ, etat(J), maintenant + 2 * HEURE); // en cours
    await ecrireEtat(iK, etat(K), maintenant + 72 * HEURE); // en cours, 3 jours
    await ecrireEtat(iL, etat(L), maintenant - 2 * HEURE); // fini
    expect(await toutRelire()).toContain("bonjour secret");

    await effacerHistorique(maintenant);

    const base = idb.raw().get("shhdrop-salon")!;
    expect(base.get("etats")!.size).toBe(2);
    expect(base.get("preuves")!.size).toBe(1);
    const relu = await toutRelire();
    for (const trace of ["bonjour secret", "CLE-PIECE", "ID-PIECE", "reaction", "+1"]) expect(relu).not.toContain(trace);
    for (const [i, j] of [[iJ, J], [iK, K]] as const) {
      const e = await lireEtat(i);
      expect(e).toEqual({ ...etat(j), journal: [] });
    }
    expect(await lireEtat(iL)).toBeNull();
    expect(await lireSel(index(1))).toEqual(sel);
  });

  it("état réécrit par l'onglet du salon pendant l'effacement : jamais remplacé par l'ancien état MLS ; relu, puis vidé", async () => {
    const iJ = await indexEtat(J);
    await ecrireEtat(iJ, etat(J), Date.now() + HEURE);
    const orig = crypto.subtle.generateKey.bind(crypto.subtle) as (...a: unknown[]) => Promise<CryptoKey>;
    let fait = false;
    const espion = vi.spyOn(crypto.subtle, "generateKey").mockImplementation((async (...a: unknown[]) => {
      if (!fait) {
        fait = true; // l'onglet du salon écrit un état MLS plus récent, avec un nouveau message
        await ecrireEtat(iJ, { ...etat(J), etat: new Uint8Array([9, 9]), dernierSeq: 130, journal: [{ seq: 130, siege: 1, epoque: 5, env: enc("tout neuf"), vuMs: null }] }, Date.now() + HEURE);
      }
      return orig(...a);
    }) as typeof crypto.subtle.generateKey);
    try {
      await effacerHistorique();
    } finally {
      espion.mockRestore();
    }
    expect(await lireEtat(iJ)).toEqual({ ...etat(J), etat: new Uint8Array([9, 9]), dernierSeq: 130, journal: [] });
  });

  it("base absente : rien n'est créé ; stockage refusé : aucune erreur", async () => {
    await effacerHistorique();
    expect(idb.raw().has("shhdrop-salon")).toBe(false);
    idb.failOpen = true;
    await expect(effacerHistorique()).resolves.toBeUndefined();
  });

  it("« Toujours silencieux » gardé après un rechargement", async () => {
    const i = await indexEtat(J);
    await ecrireEtat(i, { ...etat(J), silence: -1 }, Date.now() + HEURE);
    expect((await lireEtat(i))!.silence).toBe(-1);
  });

  it("entrée illisible (déplacée sous un autre index) : effacée", async () => {
    const [iJ, iK] = await Promise.all([indexEtat(J), indexEtat(K)]);
    await ecrireEtat(iJ, etat(J), Date.now() + HEURE);
    const brut = idb.raw().get("shhdrop-salon")!.get("etats")!;
    const cleIdb = (x: Uint8Array) => btoa(String.fromCharCode(...x)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    brut.set(cleIdb(iK), brut.get(cleIdb(iJ)));
    brut.delete(cleIdb(iJ));
    await effacerHistorique();
    expect(brut.size).toBe(0);
  });

  it("un onglet où le salon est ouvert est prévenu (canal « shhdrop-salon-historique »)", async () => {
    const recu = new Promise<void>((ok) => {
      const arret = surHistoriqueEfface(() => {
        arret();
        ok();
      });
    });
    await effacerHistorique();
    await expect(recu).resolves.toBeUndefined();
  });
});

describe("preuve de membre : graine de retour (entrée libre, D42-113)", () => {
  it("gardée chiffrée avec la preuve et relue ; absente d'une preuve plus ancienne : rien", async () => {
    const cle = await importerCle(new Uint8Array(32).fill(1));
    await ecrire(index(4), cle, sel, { ...contenu, graineRetour: new Uint8Array(32).fill(6) }, Date.now() + HEURE);
    expect((await ouvrir(index(4), cle))!.graineRetour).toEqual(new Uint8Array(32).fill(6));
    await ecrire(index(5), cle, sel, contenu, Date.now() + HEURE);
    expect((await ouvrir(index(5), cle))!.graineRetour).toBeUndefined();
  });
});
