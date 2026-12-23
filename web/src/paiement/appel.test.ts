// Appels sans limite avec Plus et Pro : pass payé lu sur l'appareil seulement (aucune requête),
// UN jeton d'appel pris du portefeuille (campagne d'essais n° 30) ; lot de jetons de partage
// (D42-97 : 10) pour le renouvellement d'un salon seulement.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { dateParis, veilleParis } from "../jour-paris";
import { jetonAppel, lotJetonsAcces, offresAppel } from "./appel";
import { JETONS_ACCES } from "./jetons";
import { garder, garderEtat, garderJeton, lireJetons, nouvelId, tirerPass, type PassGarde } from "./pass";

const MAINTENANT = new Date("2026-11-24T10:00:00Z");

async function pass(idb: IDBFactory, p: Partial<PassGarde> = {}): Promise<string> {
  const id = nouvelId();
  await garder(idb, { id, pass: tirerPass(), offre: "plus", jours: 30, moyen: "crypto", enAttente: false, cree: 1, ...p });
  return id;
}

describe("offresAppel : lu sur l'appareil seulement", () => {
  it("sans pass (ni base) : aucune offre ; sans IndexedDB : aucune", async () => {
    expect(await offresAppel(fakeIndexedDB(), MAINTENANT)).toEqual([]);
    expect(await offresAppel(null, MAINTENANT)).toEqual([]);
  });

  it("pass Plus et Pro payés : les deux ; pass en attente : rien", async () => {
    const idb = fakeIndexedDB();
    await pass(idb, { enAttente: true });
    expect(await offresAppel(idb, MAINTENANT)).toEqual([]);
    await pass(idb, { offre: "pro" });
    await pass(idb);
    expect(await offresAppel(idb, MAINTENANT)).toEqual(["plus", "pro"]);
  });

  it("état gardé : échu, révoqué ou sans le droit d'appel → ne compte pas ; payé → compte", async () => {
    const idb = fakeIndexedDB();
    const id = await pass(idb);
    const etat = { etat: "payee", offre: "plus" as const, fin: "2026-12-20", droits: ["partage_plus", "appel_audio", "appel_video"], jour: "2026-11-24" };
    await garderEtat(idb, id, etat);
    expect(await offresAppel(idb, MAINTENANT)).toEqual(["plus"]);
    await garderEtat(idb, id, { ...etat, fin: "2026-11-24" });
    expect(await offresAppel(idb, MAINTENANT)).toEqual([]);
    await garderEtat(idb, id, { ...etat, etat: "revoquee" });
    expect(await offresAppel(idb, MAINTENANT)).toEqual([]);
    await garderEtat(idb, id, { ...etat, droits: ["partage_plus"] });
    expect(await offresAppel(idb, MAINTENANT)).toEqual([]);
  });

  it("commande en attente sur l'appareil, déjà dite payée par le serveur (état gardé) : compte", async () => {
    const idb = fakeIndexedDB();
    const id = await pass(idb, { enAttente: true });
    await garderEtat(idb, id, { etat: "attente", offre: "plus", fin: null, droits: [], jour: "2026-11-24" });
    expect(await offresAppel(idb, MAINTENANT)).toEqual([]);
    await garderEtat(idb, id, { etat: "payee", offre: "plus", fin: "2026-12-20", droits: ["partage_plus", "appel_audio", "appel_video"], jour: "2026-11-24" });
    expect(await offresAppel(idb, MAINTENANT)).toEqual(["plus"]);
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("jetonAppel (campagne d'essais n° 30)", () => {
  it("sans pass ou sans IndexedDB : null, aucune requête", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await jetonAppel(fakeIndexedDB())).toBeNull();
    expect(await jetonAppel(null)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("UN jeton d'appel du jour pris à la réserve ; ceux d'hier jetés ; les jetons de partage ne servent jamais ; rendre le remet", async () => {
    const idb = fakeIndexedDB();
    await pass(idb);
    const auj = dateParis(Date.now());
    await garderJeton(idb, { jeton: "P".repeat(472), offre: "plus", jour: auj, obtenu: 0 });
    await garderJeton(idb, { jeton: "H".repeat(472), offre: "appel", jour: veilleParis(Date.now()), obtenu: 0 });
    await garderJeton(idb, { jeton: "A".repeat(472), offre: "appel", jour: auj, obtenu: 0 });
    const j = await jetonAppel(idb);
    expect(j !== null && "jeton" in j ? j.jeton : null).toBe("A".repeat(472));
    // Reste : le jeton de partage ; celui d'hier est jeté (refusé par le serveur le lendemain).
    expect((await lireJetons(idb)).map((x) => x.jeton)).toEqual(["P".repeat(472)]);
    if (j !== null && "jeton" in j) await j.rendre();
    expect((await lireJetons(idb)).map((x) => x.offre).sort()).toEqual(["appel", "plus"]);
  });
});

describe("lotJetonsAcces (renouvellement d'un salon)", () => {
  it("lot de JETONS_ACCES jetons gardés de la formule (D42-97 : 10) : retirés du portefeuille, rendre les remet ; sans pass ou sans IndexedDB : null", async () => {
    expect(await lotJetonsAcces(fakeIndexedDB())).toBeNull();
    expect(await lotJetonsAcces(null)).toBeNull();
    const idb = fakeIndexedDB();
    await pass(idb);
    const jour = dateParis(Date.now());
    const gardes = Array.from({ length: JETONS_ACCES + 1 }, (_, i) => String.fromCharCode(65 + i).repeat(472));
    for (const jeton of gardes) await garderJeton(idb, { jeton, offre: "plus", jour, obtenu: 0 });
    const lot = await lotJetonsAcces(idb);
    expect(JETONS_ACCES).toBe(10);
    expect(lot?.jetons).toHaveLength(JETONS_ACCES);
    expect(new Set(lot?.jetons).size).toBe(JETONS_ACCES);
    expect(await lireJetons(idb)).toHaveLength(1);
    await lot!.rendre();
    expect(await lireJetons(idb)).toHaveLength(JETONS_ACCES + 1);
  });
});
