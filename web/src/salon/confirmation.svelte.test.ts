// @vitest-environment happy-dom
// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons), avec le stockage de « Partages » sur un
// IndexedDB simulé. Le compte est simulé (cérémonie de réauthentification, coffre privé) : la
// cérémonie WebAuthn elle-même et le serveur sont éprouvés par account/session.test.ts et les
// essais Playwright (ui-e2e/salons-confirmation.spec.ts). Prouve : liste fermée au chargement,
// retours et noms scellés pour de bon (illisibles sans K_L), PRF (enveloppe gardée, sortie PRF
// effacée), sans PRF (K_L en mémoire seulement, liste refaite depuis le coffre), autre passkey,
// une heure sans activité (sauf appel ou envoi), migration de l'ancien code d'accès, déconnexion,
// aucune requête entre le geste et la cérémonie.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";

vi.mock("../account/session.svelte", () => ({
  account: { etat: "ouvert" },
  preparerConfirmationSalons: vi.fn(async () => undefined),
  confirmationSalonsPrete: vi.fn(() => true),
  confirmerSalons: vi.fn(),
  refaireSalonsDepuisCoffre: vi.fn(async () => undefined),
}));

const INV = "https://x.example/room#c" + "c".repeat(43);
const INV2 = "https://x.example/room#c" + "d".repeat(43);
const RETOUR = { jeton: "j".repeat(43), siege: 3, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 2 };
const RETOUR2 = { jeton: "t".repeat(43), siege: 0, kMaitre: "m".repeat(43), pseudo: "Mo", couleur: 1 };
const ID_A = new Uint8Array([7, 7, 7]) as Uint8Array<ArrayBuffer>;
const ID_B = new Uint8Array([8, 8]) as Uint8Array<ArrayBuffer>;

const sha = async (...p: Uint8Array[]) => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(p.flatMap((x) => [...x])))) as Uint8Array<ArrayBuffer>;
const enc = (s: string) => new TextEncoder().encode(s);

let C: typeof import("./confirmation.svelte");
let P: typeof import("../storage/partages.svelte");
let now = 1_000_000;
/** Sorties PRF rendues par l'authentificateur simulé (vérifiées effacées après usage). */
const sorties: Uint8Array[] = [];
/** Coffre privé simulé : salons connus du compte (lien d'invitation → nom et retour). */
const coffre = new Map<string, { nom: string; retour: typeof RETOUR }>();
let passkey: { id: Uint8Array<ArrayBuffer>; prf: boolean } = { id: ID_A, prf: true };
const ceremonie = vi.fn(async (sel: Uint8Array) => {
  const prf = passkey.prf ? await sha(enc("authentificateur"), passkey.id, sel) : null;
  if (prf) sorties.push(prf);
  return { credId: passkey.id, prf: prf ? (prf.slice() as Uint8Array<ArrayBuffer>) : null };
});
const refaire = vi.fn(async () => {
  // Ce que fait la fusion avec le coffre (sync.ts `completer`) pour les salons sans retour ni scellé.
  const l = await P.tousLesPartages();
  await P.completerPartages(l.filter((p) => (p.sorte === "rejoint" || p.sorte === "salon") && !p.retour && !p.scelle && coffre.has(p.invitation)).map((p) => ({ ...p, ...coffre.get(p.invitation)! })));
});
const derivation = (s: Uint8Array) => sha(enc("hkdf"), s);
/** Sorties PRF données à la dérivation, pour vérifier qu'elles sont effacées après. */
const vues: Uint8Array[] = [];
const deriver = async (s: Uint8Array) => {
  vues.push(s);
  return derivation(s);
};

async function monter() {
  C = await import("./confirmation.svelte");
  P = await import("../storage/partages.svelte");
  // Liste des salons : seulement avec un compte (D42-73).
  await P.passerAuCompte();
  C.configurerConfirmation({ derivation: deriver, maintenant: () => now, compte: { preparer: async () => undefined, prete: () => true, confirmer: ceremonie, refaire } });
  await C.preparerConfirmation();
}
/** Nouveau chargement de page : la mémoire repart de zéro, la base reste. */
async function recharger() {
  vi.resetModules();
  await monter();
}
const rejoindre = (invitation = INV, retour = RETOUR, nom = "Projet") => P.memoriserSalon({ invitation, nom, retour, echeance: Date.now() + 3600_000 });
const retourDe = async (inv = INV) => (await P.retourPour(inv))?.retour ?? null;
/** Ce qu'on lit de la base avec sa clé d'appareil, sans K_L (quelqu'un qui lit les données du navigateur). */
async function sansCle() {
  const { ouvrirPartages, PARTAGES_DB } = await import("../storage/partages");
  const { idbBackend } = await import("../storage/idb");
  const s = await ouvrirPartages({ backend: idbBackend(globalThis.indexedDB, PARTAGES_DB) });
  return (await s!.liste()).filter((p) => p.sorte === "rejoint" || p.sorte === "salon");
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", fakeIndexedDB());
  ceremonie.mockClear();
  refaire.mockClear();
  sorties.length = 0;
  vues.length = 0;
  coffre.clear();
  coffre.set(INV, { nom: "Projet", retour: RETOUR });
  passkey = { id: ID_A, prf: true };
  now = 1_000_000;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("liste de Salons : confirmation par passkey", () => {
  it("au chargement, liste fermée : retour et nom jamais écrits en clair, retour d'un clic introuvable", async () => {
    await monter();
    expect(C.confirmation.statut).toBe("fermee");
    expect(C.confirmation.prete).toBe(true);
    await rejoindre();
    expect(await retourDe()).toBeNull();
    const [p] = await sansCle();
    expect(p).toMatchObject({ sorte: "rejoint", nom: "" });
    expect(p!.retour).toBeUndefined();
  });

  it("PRF : la première confirmation pose une K_L enveloppée et refait la liste depuis le coffre ; rechargée, la liste est fermée ; la même passkey la rouvre sans le coffre", async () => {
    await monter();
    await rejoindre();
    expect(await C.confirmer()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(C.confirmation.statut).toBe("ouverte");
    expect(refaire).toHaveBeenCalledTimes(1);
    expect(await retourDe()).toEqual(RETOUR);
    expect(P.mesPartages.liste.find((p) => p.invitation === INV)?.nom).toBe("Projet");
    // Scellé pour de bon : la base lue sans K_L ne donne ni retour ni nom.
    const [p] = await sansCle();
    expect(p!.scelle).toBeDefined();
    expect(p!.retour).toBeUndefined();
    expect(p!.nom).toBe("");
    // Ni la sortie PRF ni K_L dans l'état gardé ; la sortie PRF est effacée après usage.
    const etat = (await P.lireReglage("salons-cle")) as { prf?: { id: string } };
    expect(etat.prf?.id).toBe("BwcH");
    expect(sorties.length).toBe(1);
    expect(vues.every((s) => s.every((x) => x === 0))).toBe(true);
    // Nouvelle page : fermée, puis rouverte par l'enveloppe (aucune reprise du coffre nécessaire).
    await recharger();
    expect(C.confirmation.statut).toBe("fermee");
    expect(await retourDe()).toBeNull();
    coffre.clear();
    expect(await C.confirmer()).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("sans PRF : assertion vérifiée par le serveur, K_L en mémoire seulement ; chaque nouvelle page refait la liste depuis le coffre", async () => {
    passkey = { id: ID_B, prf: false };
    await monter();
    await rejoindre();
    expect(await C.confirmer()).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
    expect(((await P.lireReglage("salons-cle")) as { prf?: unknown }).prf).toBeUndefined();
    await recharger();
    expect(await retourDe()).toBeNull();
    expect(await C.confirmer()).toBe("ok");
    expect(refaire).toHaveBeenCalledTimes(2);
    expect(await retourDe()).toEqual(RETOUR);
    // Un salon absent du coffre et scellé par la K_L perdue : gardé, sans retour (à rouvrir par son lien).
    await rejoindre(INV2, RETOUR2, "Autre");
    await recharger();
    expect(await C.confirmer()).toBe("ok");
    const autre = P.mesPartages.liste.find((p) => p.invitation === INV2);
    expect(autre).toBeDefined();
    expect(autre!.retour).toBeUndefined();
    expect(await retourDe()).toEqual(RETOUR);
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais) : un onglet de salon rechargé avant
  // la confirmation propose la passkey quand ce salon est dans la liste (salon.svelte.ts
  // `retourFerme`, puis `reprendreApresConfirmation`) ; le mot de passe reste le repli.
  it("salon rechargé avant la confirmation : retourFermePour le dit tant que la liste est fermée ; après la confirmation, le retour revient", async () => {
    await monter();
    await rejoindre();
    await C.confirmer();
    await recharger();
    expect(await retourDe()).toBeNull();
    expect(await P.retourFermePour(INV)).toBe(true);
    // Autre lien (salon absent de la liste) : rien à proposer, le mot de passe.
    expect(await P.retourFermePour(INV2)).toBe(false);
    expect(await C.confirmer()).toBe("ok");
    expect(await P.retourFermePour(INV)).toBe(false);
    expect(await retourDe()).toEqual(RETOUR);
    // Joint pendant que la liste était fermée (aucun scellé, retour au coffre) : proposé aussi.
    await recharger();
    await rejoindre(INV2, RETOUR2, "Autre");
    expect(await P.retourFermePour(INV2)).toBe(true);
    // Salon terminé : plus rien à proposer.
    expect(await P.retourFermePour(INV, Date.now() + 2 * 3600_000)).toBe(false);
  });

  it("salon rechargé : sans compte sur l'appareil, rien n'est proposé (mot de passe)", async () => {
    await monter();
    await rejoindre();
    await P.passerSansCompte();
    expect(await P.retourFermePour(INV)).toBe(false);
  });

  it("une autre passkey du compte : K_L neuve enveloppée pour elle, liste refaite depuis le coffre", async () => {
    await monter();
    await rejoindre();
    await C.confirmer();
    await recharger();
    passkey = { id: ID_B, prf: true };
    expect(await C.confirmer()).toBe("ok");
    expect(refaire).toHaveBeenCalledTimes(2);
    expect(((await P.lireReglage("salons-cle")) as { prf: { id: string } }).prf.id).toBe("CAg");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("geste : la cérémonie part tout de suite (aucune requête avant) ; annulée : liste fermée, cérémonie rechargée", async () => {
    await monter();
    ceremonie.mockImplementationOnce(async () => {
      throw new Error("annule");
    });
    const r = C.confirmer();
    // Appelée dans le même tour que le geste, avant toute attente.
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(await r).toBe("annule");
    expect(C.confirmation.statut).toBe("fermee");
    expect(C.confirmation.erreur).toBe("");
    ceremonie.mockImplementationOnce(async () => {
      throw new Error("reseau");
    });
    expect(await C.confirmer()).toBe("reseau");
    expect(C.confirmation.erreur).toBe("reseau");
  });

  it("une heure sans activité : la liste se ferme (K_L oubliée) ; pas pendant un appel ou un envoi", async () => {
    const { INACTIVITE_MS, retenirActivite } = await import("../app/activite");
    await monter();
    await rejoindre();
    await C.confirmer();
    now += INACTIVITE_MS - 1;
    C.verifierInactivite();
    expect(C.confirmation.statut).toBe("ouverte");
    const lacher = retenirActivite();
    now += 2 * INACTIVITE_MS;
    C.verifierInactivite();
    expect(C.confirmation.statut).toBe("ouverte");
    lacher();
    now += INACTIVITE_MS;
    C.verifierInactivite();
    expect(C.confirmation.statut).toBe("fermee");
    expect(await retourDe()).toBeNull();
    // Un geste repart le compteur.
    await C.preparerConfirmation();
    await C.confirmer();
    now += INACTIVITE_MS - 1000;
    document.dispatchEvent(new Event("pointerdown"));
    now += 2000;
    C.verifierInactivite();
    expect(C.confirmation.statut).toBe("ouverte");
  });

  it("migration de l'ancien code d'accès : son état est effacé ; ses salons scellés (illisibles) et ceux gardés en clair reviennent, scellés par la nouvelle clé", async () => {
    // Ancien appareil : réglage « verrou », un salon scellé par l'ancienne K_L, un autre en clair.
    const cle = await import("../storage/cle-liste");
    P = await import("../storage/partages.svelte");
    await P.passerAuCompte();
    expect(await P.ecrireReglage("verrou", { v: 1, sel: "AAAA", code: { iv: "a", ct: "b" }, echecs: 0, attenteJusqua: 0, chiffres: 6, pages: { parametres: true, salons: true, partages: true } })).toBe(true);
    const ancienne = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    cle.poserCle(ancienne);
    await rejoindre();
    cle.poserCle(null);
    const { ouvrirPartages, PARTAGES_DB } = await import("../storage/partages");
    const { idbBackend } = await import("../storage/idb");
    const brute = await ouvrirPartages({ backend: idbBackend(globalThis.indexedDB, PARTAGES_DB) });
    await brute!.ajouter({ sorte: "rejoint", gestion: "", invitation: INV2, nom: "En clair", creeLe: Date.now(), echeance: Date.now() + 3600_000, retour: RETOUR2 });
    coffre.set(INV2, { nom: "En clair", retour: RETOUR2 });
    await recharger();
    expect(await P.lireReglage("verrou")).toBeUndefined();
    expect(await C.confirmer()).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
    expect(await retourDe(INV2)).toEqual(RETOUR2);
    for (const p of await sansCle()) {
      expect(p.retour).toBeUndefined();
      expect(p.nom).toBe("");
      expect(p.scelle).toBeDefined();
    }
  });

  it("déconnexion : la base (clé de la liste comprise) et la mémoire sont effacées", async () => {
    await monter();
    await rejoindre();
    await C.confirmer();
    const cle = await import("../storage/cle-liste");
    await P.quitterCompte();
    expect(cle.cleListe()).toBeNull();
    expect(C.confirmation.statut).toBe("fermee");
    await P.passerAuCompte();
    expect(await P.lireReglage("salons-cle")).toBeUndefined();
  });
});
