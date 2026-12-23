// @vitest-environment happy-dom
// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons), avec le stockage de « Partages » sur un
// IndexedDB simulé. Le compte est simulé (cérémonie de réauthentification, coffre privé) : la
// cérémonie WebAuthn elle-même et le serveur sont éprouvés par account/session.test.ts et les
// essais Playwright (ui-e2e/salons-confirmation.spec.ts). Prouve : liste fermée au chargement,
// retours et noms scellés pour de bon (illisibles sans K_L), PRF (enveloppe gardée, sortie PRF
// effacée), sans PRF (K_L neuve, liste refaite depuis le coffre), autre passkey, clé gardée sur
// l'appareil (verrou d'ouverture, 16 décembre), migration de l'ancien code d'accès, déconnexion,
// aucune requête entre le geste et la cérémonie.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
let deriverCasse = false;
const deriver = async (s: Uint8Array) => {
  if (deriverCasse) throw new Error("derivation");
  vues.push(s);
  return derivation(s);
};

/** Session du compte ouverte dans la page (coffres lus). */
let compteOuvert = true;
/** Chargement de la cérémonie (reauth/begin), avant le geste. */
const preparer = vi.fn(async () => undefined);
async function monter() {
  C = await import("./confirmation.svelte");
  P = await import("../storage/partages.svelte");
  // Liste des salons : seulement avec un compte (D42-73).
  await P.passerAuCompte();
  C.configurerConfirmation({ derivation: deriver, ouvert: () => compteOuvert, compte: { preparer, prete: () => true, confirmer: ceremonie, refaire } });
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

// Premier chargement des modules hors du délai d'un test (machine chargée).
beforeAll(async () => {
  await import("./confirmation.svelte");
}, 60_000);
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
  compteOuvert = true;
  deriverCasse = false;
  preparer.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("liste de Salons : confirmation par passkey", () => {
  it("préparations simultanées (écran verrouillé et carte) : un seul chargement de la cérémonie ; après un échec, le suivant recharge", async () => {
    await monter();
    let prete = false;
    const charge = vi.fn(async () => {
      await new Promise((r) => setTimeout(r));
      prete = true;
    });
    C.configurerConfirmation({ derivation: deriver, ouvert: () => compteOuvert, compte: { preparer: charge, prete: () => prete, confirmer: ceremonie, refaire } });
    charge.mockRejectedValueOnce(new Error("reseau"));
    await Promise.all([C.preparerConfirmation(true), C.preparerConfirmation()]);
    expect(charge).toHaveBeenCalledTimes(1);
    expect(C.confirmation.erreur).toBe("reseau");
    await Promise.all([C.preparerConfirmation(true), C.preparerConfirmation()]);
    expect(charge).toHaveBeenCalledTimes(2);
    expect(C.confirmation.prete).toBe(true);
    expect(C.confirmation.erreur).toBe("");
  });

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
    const etat = await P.lireReglage("salons-cle");
    expect(etat).toEqual({ v: expect.any(Number), sel: expect.anything(), prf: { id: "BwcH", enveloppe: { iv: expect.anything(), ct: expect.anything() } } });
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

  it("verrou d'ouverture levé dès que la passkey est vérifiée, même si la liste ne s'ouvre pas", async () => {
    await monter();
    const lever = vi.fn();
    C.brancherVerrou({ pose: () => true, lever });
    deriverCasse = true;
    await C.confirmer().catch(() => undefined);
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(lever).toHaveBeenCalledTimes(1);
    expect(C.confirmation.statut).toBe("fermee");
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

// Décision du propriétaire du 6 décembre (campagne d'essais, « salon créé ou rejoint liste fermée,
// puis page rechargée tôt », option a) : « Créer le salon » et « Entrer dans le salon » lancent
// d'abord la cérémonie quand la liste est fermée ; le salon est alors rangé scellé, comme liste
// ouverte, et survit à un rechargement fait avant l'écriture différée du coffre.
describe("Créer le salon, Entrer dans le salon : la passkey d'abord quand la liste est fermée", () => {
  it("défaut corrigé : salon rejoint liste fermée puis page rechargée avant l'écriture du coffre (coffre vide) : sans confirmation, nom et retour perdus ; avec, ils reviennent par la passkey", async () => {
    // Avant la correction : rejoint liste fermée, rechargé, coffre pas encore écrit.
    await monter();
    coffre.clear();
    await rejoindre(INV2, RETOUR2, "Autre");
    await recharger();
    expect(await C.confirmer()).toBe("ok");
    const perdu = P.mesPartages.liste.find((p) => p.invitation === INV2)!;
    expect(perdu.nom).toBe("");
    expect(perdu.retour).toBeUndefined();
    // Avec la correction : la cérémonie au geste, puis l'entrée ; rechargé ; coffre toujours vide.
    await recharger();
    expect(C.confirmationAvantSalonRequise()).toBe(true);
    expect(await C.confirmationAvantSalon()).toBe("ok");
    expect(C.confirmation.statut).toBe("ouverte");
    await rejoindre(INV, RETOUR, "Projet");
    // Rien en clair dans la base : scellé par K_L.
    const brut = (await sansCle()).find((p) => p.invitation === INV)!;
    expect(brut.scelle).toBeDefined();
    expect(brut.nom).toBe("");
    expect(brut.retour).toBeUndefined();
    await recharger();
    expect(await P.retourFermePour(INV)).toBe(true);
    expect(await C.confirmer()).toBe("ok");
    expect(await retourDe(INV)).toEqual(RETOUR);
    expect(P.mesPartages.liste.find((p) => p.invitation === INV)?.nom).toBe("Projet");
  });

  it("salon créé (entrée « salon » de « Salon prêt », puis retour à l'entrée) : nom et retour survivent au rechargement", async () => {
    await monter();
    coffre.clear();
    expect(await C.confirmationAvantSalon()).toBe("ok");
    const gestion = "https://x.example/room#s" + "s".repeat(43);
    await P.garderPartage({ sorte: "salon", gestion, invitation: INV, creeLe: Date.now(), echeance: Date.now() + 3600_000, nom: "Équipe" });
    await P.memoriserSalon({ gestion, invitation: INV, invitationActuelle: INV, nom: "Équipe", retour: RETOUR2, echeance: Date.now() + 3600_000 });
    await recharger();
    expect(await C.confirmer()).toBe("ok");
    const p = P.mesPartages.liste.find((x) => x.sorte === "salon")!;
    expect(p.nom).toBe("Équipe");
    expect(p.retour).toEqual(RETOUR2);
  });

  it("geste : la cérémonie part dans le même tour (aucune requête ni attente avant) ; annulée : rien d'ouvert, un nouveau geste la relance", async () => {
    await monter();
    ceremonie.mockImplementationOnce(async () => {
      throw new Error("annule");
    });
    const r = C.confirmationAvantSalon();
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(await r).toBe("annule");
    expect(C.confirmation.statut).toBe("fermee");
    expect(C.confirmationAvantSalonRequise()).toBe(true);
    // Rechargée pour le nouvel essai (par le même bouton).
    await vi.waitFor(() => expect(C.confirmation.prete).toBe(true));
    expect(await C.confirmationAvantSalon()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(2);
    // Liste ouverte : plus rien à confirmer, aucune cérémonie de plus.
    expect(C.confirmationAvantSalonRequise()).toBe(false);
    expect(await C.confirmationAvantSalon()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(2);
  });

  it("rien à demander : session du compte pas ouverte, appareil sans compte, ou « Continuer sans confirmer » (jusqu'au salon suivant)", async () => {
    await monter();
    compteOuvert = false;
    expect(C.confirmationAvantSalonRequise()).toBe(false);
    expect(await C.confirmationAvantSalon()).toBe("ok");
    compteOuvert = true;
    C.declinerConfirmation();
    expect(C.confirmationAvantSalonRequise()).toBe(false);
    expect(await C.confirmationAvantSalon()).toBe("ok");
    C.oublierDeclin();
    expect(C.confirmationAvantSalonRequise()).toBe(true);
    await P.passerSansCompte();
    expect(C.confirmationAvantSalonRequise()).toBe(false);
    expect(ceremonie).not.toHaveBeenCalled();
  });

  it("cérémonie en préparation : bouton inactif un instant ; prête ou en erreur de chargement : actif", async () => {
    await monter();
    expect(C.confirmationEnPreparation()).toBe(false);
    C.confirmation.prete = false;
    expect(C.confirmationEnPreparation()).toBe(true);
    C.confirmation.erreur = "reseau";
    expect(C.confirmationEnPreparation()).toBe(false);
  });
});

// Décision du propriétaire du 16 décembre : le verrou d'ouverture remplace l'effacement après 60 min.
// K_L gardée chiffrée dans `shhdrop-compte`, sans limite de temps ; la liste se rouvre sans passkey
// au chargement. Vrai account/liste-gardee.ts et vrai account/persist.ts sur un IndexedDB simulé.
describe("liste de Salons : clé gardée sur l'appareil", () => {
  const H = new Uint8Array(16).fill(0x11);
  let compteIdb: IDBFactory;
  /** Auditeur d'ouverture de session (account/session.svelte.ts surSessionOuverte). */
  let ouverture: (restauree: boolean) => void = () => undefined;
  async function monterGarde() {
    const LG = await import("../account/liste-gardee");
    const x = { idb: compteIdb, h: H };
    C = await import("./confirmation.svelte");
    P = await import("../storage/partages.svelte");
    await P.passerAuCompte();
    await C.configurerConfirmation({
      derivation: deriver,
      ouvert: () => compteOuvert,
      compte: { preparer, prete: () => true, confirmer: ceremonie, refaire },
      garde: {
        garder: (k) => LG.garder(x, k),
        rouvrir: () => LG.rouvrir(x),
        surOuverte: (f) => ((ouverture = f), () => undefined),
      },
    });
    await C.reouvertureTerminee();
    await C.preparerConfirmation();
  }
  async function rechargerGarde() {
    vi.resetModules();
    await monterGarde();
  }
  beforeEach(() => {
    compteIdb = fakeIndexedDB();
  });

  it("liste_rouverte_sans_limite_de_temps : après un rechargement, des mois plus tard, sans cérémonie ni requête", async () => {
    await monterGarde();
    await P.memoriserSalon({ invitation: INV, nom: "Projet", retour: RETOUR, echeance: Date.now() + 365 * 86_400_000 });
    expect(await C.confirmer()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(1);
    const requetes = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", requetes);
    vi.useFakeTimers({ now: Date.now() + 90 * 86_400_000, toFake: ["Date"] });
    preparer.mockClear();
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("ouverte");
    expect(await retourDe()).toEqual(RETOUR);
    expect(ceremonie).toHaveBeenCalledTimes(1);
    expect(preparer).not.toHaveBeenCalled();
    expect(requetes).not.toHaveBeenCalled();
    expect(C.confirmationAvantSalonRequise()).toBe(false);
    expect(await C.confirmationAvantSalon()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(1);
  });

  it("déverrouiller, liste ouverte : la cérémonie part (préparée pour l'écran verrouillé), K_L inchangée et gardée", async () => {
    await monterGarde();
    await rejoindre();
    await C.confirmer();
    const { lireListe } = await import("../account/persist");
    const avant = await lireListe(compteIdb, H);
    passkey = { id: ID_B, prf: false };
    await C.preparerConfirmation();
    expect(C.confirmation.prete).toBe(false);
    await C.preparerConfirmation(true);
    expect(C.confirmation.prete).toBe(true);
    expect(await C.confirmer()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(2);
    expect(refaire).toHaveBeenCalledTimes(1);
    expect(await lireListe(compteIdb, H)).toEqual(avant);
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("apres_inscription_deverrouille : connexion ou inscription sans clé gardée, K_L neuve posée tout de suite, sans seconde passkey (audit M4) ; restauration sans clé : carte", async () => {
    compteOuvert = false;
    await monterGarde();
    await rejoindre();
    ouverture(true);
    await C.reouvertureTerminee();
    expect(C.confirmation.statut).toBe("fermee");
    ouverture(false);
    await C.reouvertureTerminee();
    expect(C.confirmation.statut).toBe("ouverte");
    expect(ceremonie).not.toHaveBeenCalled();
    expect(refaire).toHaveBeenCalledTimes(1);
    expect(await retourDe()).toEqual(RETOUR);
    // Gardée : rechargée, la liste se rouvre seule.
    compteOuvert = true;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("ouverte");
  });

  it("deverrouiller_enveloppe : K_L posée à la connexion, sans enveloppe ; « Déverrouiller » avec PRF l'enveloppe ; clé gardée perdue : la passkey rouvre la même liste, sans le coffre", async () => {
    compteOuvert = false;
    await monterGarde();
    await rejoindre();
    ouverture(false);
    await C.reouvertureTerminee();
    expect(C.confirmation.statut).toBe("ouverte");
    expect(await C.confirmer()).toBe("ok");
    expect(((await P.lireReglage("salons-cle")) as { prf?: { id: string } }).prf?.id).toBe("BwcH");
    expect(vues.every((s) => s.every((x) => x === 0))).toBe(true);
    const { effacerListe } = await import("../account/persist");
    await effacerListe(compteIdb);
    coffre.clear();
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
    expect(await C.confirmer()).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("« Se déconnecter » : la base du compte (clé gardée comprise) part, plus rien ne se rouvre", async () => {
    await monterGarde();
    await C.confirmer();
    const { effacer } = await import("../account/persist");
    await effacer(compteIdb);
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
  });
});
