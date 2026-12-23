// @vitest-environment happy-dom
// Listes « Partages » et « Salons » selon le compte (D42-73, décision du propriétaire du
// 3 décembre) : sans compte, les partages vivent dans le stockage de l'onglet (chiffrés, effacés à
// sa fermeture) et aucun salon n'est gardé ; au chargement sans session, la base durable laissée
// par les versions précédentes est effacée (migration) ; à la connexion, les partages de l'onglet
// passent dans la base du compte ; « Se déconnecter » efface toute la base du compte.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "./fake-idb.test-helper";
import { idbBackend } from "./idb";
import { PARTAGES_DB, PARTAGES_ONGLET_DB, ouvrirPartages } from "./partages";

const GESTION = "https://x.example/s#m" + "m".repeat(43);
const SALON_G = "https://x.example/room#s" + "s".repeat(43);
const SALON_I = "https://x.example/room#c" + "c".repeat(43);
const RETOUR = { jeton: "j".repeat(43), siege: 2, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 1 };
let idb: FakeIdb;
let P: typeof import("./partages.svelte");

const envoi = (gestion = GESTION) => ({ sorte: "envoi" as const, gestion, creeLe: Date.now(), echeance: Date.now() + 3600_000, ouverturesMax: 1, taille: 5, elements: 1, nom: "Devis" });
const bases = () => [...idb.raw().keys()];
const entreesOnglet = () => Object.keys(sessionStorage).filter((k) => k.startsWith("shhdrop-partages:e:"));

beforeEach(async () => {
  vi.resetModules();
  idb = fakeIndexedDB();
  vi.stubGlobal("indexedDB", idb);
  sessionStorage.clear();
  P = await import("./partages.svelte");
});
afterEach(() => vi.unstubAllGlobals());

describe("listes selon le compte (D42-73)", () => {
  it("migration : au chargement sans session, l'ancienne base durable (partages et salons d'une version précédente) est effacée", async () => {
    // Base d'avant : un partage sans compte et un salon d'un compte non déconnecté.
    const vieux = await ouvrirPartages({ backend: idbBackend(idb, PARTAGES_DB) });
    await vieux!.ajouter(envoi());
    await vieux!.ajouter({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: Date.now(), echeance: Date.now() + 3600_000, retour: RETOUR });
    expect(bases()).toContain(PARTAGES_DB);
    await P.passerSansCompte();
    expect(bases()).not.toContain(PARTAGES_DB);
    expect(await P.tousLesPartages()).toEqual([]);
    await P.chargerPartages();
    expect(P.mesPartages.liste).toEqual([]);
  });

  it("sans compte : partage gardé dans l'onglet seulement, chiffré ; aucun salon ; un nouvel onglet ne voit rien", async () => {
    await P.passerSansCompte();
    expect(P.mesPartages.mode).toBe("onglet");
    expect(await P.garderPartage(envoi())).not.toBeNull();
    expect(await P.garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: Date.now(), echeance: Date.now() + 3600_000 })).toBeNull();
    await P.memoriserSalon({ invitation: SALON_I, nom: "Famille", retour: RETOUR, echeance: Date.now() + 3600_000 });
    expect(await P.retourPour(SALON_I)).toBeNull();
    expect((await P.tousLesPartages()).map((p) => [p.sorte, p.gestion])).toEqual([["envoi", GESTION]]);
    // Rien de durable : aucune base de liste ; seule la clé est dans la base de l'onglet.
    expect(bases()).not.toContain(PARTAGES_DB);
    const cle = idb.raw().get(PARTAGES_ONGLET_DB);
    expect([...(cle?.get("entries")?.keys() ?? [])]).toEqual([]);
    expect(entreesOnglet()).toHaveLength(1);
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/Devis|#m|mmmm/);
    // Onglet fermé, autre onglet (stockage de l'onglet vide) : la liste est vide.
    sessionStorage.clear();
    vi.resetModules();
    const Q = await import("./partages.svelte");
    await Q.passerSansCompte();
    expect(await Q.tousLesPartages()).toEqual([]);
  });

  it("connexion : les partages de l'onglet passent dans le compte ; déconnexion : la base du compte est effacée", async () => {
    await P.passerSansCompte();
    await P.garderPartage(envoi());
    await P.passerAuCompte();
    expect(P.mesPartages.mode).toBe("compte");
    expect(entreesOnglet()).toEqual([]);
    expect((await P.tousLesPartages()).map((p) => [p.gestion, p.origine])).toEqual([[GESTION, "local"]]);
    // Avec le compte : salons gardés, retour d'un clic une fois la liste de « Salons » confirmée
    // par la passkey (décision du propriétaire du 6 décembre ; passkey simulée ici, avec PRF).
    const C = await import("../salon/confirmation.svelte");
    C.configurerConfirmation({
      derivation: async (x) => x.slice() as Uint8Array<ArrayBuffer>,
      compte: { preparer: async () => undefined, prete: () => true, confirmer: async () => ({ credId: new Uint8Array([1]) as Uint8Array<ArrayBuffer>, prf: new Uint8Array(32).fill(3) as Uint8Array<ArrayBuffer> }), refaire: async () => undefined },
    });
    await C.preparerConfirmation();
    expect(await C.confirmer()).toBe("ok");
    await P.memoriserSalon({ invitation: SALON_I, nom: "Famille", retour: RETOUR, echeance: Date.now() + 3600_000 });
    expect((await P.retourPour(SALON_I))?.retour).toEqual(RETOUR);
    expect(bases()).toContain(PARTAGES_DB);
    await P.quitterCompte();
    expect(P.mesPartages.mode).toBe("onglet");
    expect(bases()).not.toContain(PARTAGES_DB);
    expect(await P.tousLesPartages()).toEqual([]);
    expect(await P.retourPour(SALON_I)).toBeNull();
    expect(entreesOnglet()).toEqual([]);
  });

  it("connexion, base du compte refusée : l'envoi et son lien de gestion restent dans l'onglet ; repris au chargement suivant, effacés par la déconnexion", async () => {
    await P.passerSansCompte();
    await P.garderPartage(envoi());
    const open = idb.open.bind(idb);
    const refus = vi.spyOn(idb, "open").mockImplementation((nom: string, v?: number) => {
      if (nom === PARTAGES_DB) throw new DOMException("plein", "QuotaExceededError");
      return open(nom, v);
    });
    await P.passerAuCompte();
    expect(entreesOnglet()).toHaveLength(1);
    refus.mockRestore();
    vi.resetModules();
    const Q = await import("./partages.svelte");
    await Q.passerAuCompte();
    expect((await Q.tousLesPartages()).map((p) => p.gestion)).toEqual([GESTION]);
    expect(entreesOnglet()).toEqual([]);
  });

  it("déconnexion : un envoi resté dans l'onglet part aussi", async () => {
    await P.passerSansCompte();
    await P.garderPartage(envoi());
    const open = idb.open.bind(idb);
    vi.spyOn(idb, "open").mockImplementation((nom: string, v?: number) => {
      if (nom === PARTAGES_DB) throw new DOMException("plein", "QuotaExceededError");
      return open(nom, v);
    });
    await P.passerAuCompte();
    expect(entreesOnglet()).toHaveLength(1);
    await P.quitterCompte();
    expect(entreesOnglet()).toEqual([]);
    expect(await P.tousLesPartages()).toEqual([]);
  });

  it("gestionPour (point 20) : le créateur retrouve son lien de gestion par son invitation, même sans retour ; jamais sans compte ni pour un salon rejoint", async () => {
    await P.passerSansCompte();
    expect(await P.gestionPour(SALON_I)).toBeNull();
    await P.passerAuCompte();
    // Salon créé ici (« Salon prêt ») : gardé sans retour.
    await P.garderPartage({ sorte: "salon", gestion: SALON_G, invitation: SALON_I, creeLe: Date.now(), echeance: Date.now() + 3600_000 });
    expect(await P.retourPour(SALON_I)).toBeNull();
    expect(await P.gestionPour(SALON_I)).toBe("#s" + "s".repeat(43));
    // Autre invitation : rien.
    expect(await P.gestionPour("https://x.example/room#c" + "d".repeat(43))).toBeNull();
    // Salon rejoint (pas créé ici) : jamais de lien de gestion.
    const autre = "https://x.example/room#c" + "e".repeat(43);
    await P.memoriserSalon({ invitation: autre, nom: "Amis", retour: RETOUR, echeance: Date.now() + 3600_000 });
    expect(await P.gestionPour(autre)).toBeNull();
  });

  it("mode inconnu (restauration en cours) : la lecture attend, rien n'est écrit avant", async () => {
    let fini = false;
    const lecture = P.tousLesPartages().then((l) => ((fini = true), l));
    await new Promise((r) => setTimeout(r, 20));
    expect(fini).toBe(false);
    expect(bases()).toEqual([]);
    await P.passerAuCompte();
    expect(await lecture).toEqual([]);
  });
});
