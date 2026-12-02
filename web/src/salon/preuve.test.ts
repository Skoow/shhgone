// Preuve de membre (salon/preuve.ts) : purge au démarrage des entrées échues, sans rouvrir leurs
// salons, et sans créer la base quand elle n'existe pas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { ecrire, importerCle, lireSel, purgerEchues, type Contenu } from "./preuve";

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
