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

/** Session du compte ouverte dans la page (coffres lus). */
let compteOuvert = true;
/** Chargement de la cérémonie (reauth/begin), avant le geste. */
const preparer = vi.fn(async () => undefined);
async function monter() {
  C = await import("./confirmation.svelte");
  P = await import("../storage/partages.svelte");
  // Liste des salons : seulement avec un compte (D42-73).
  await P.passerAuCompte();
  C.configurerConfirmation({ derivation: deriver, maintenant: () => now, ouvert: () => compteOuvert, compte: { preparer, prete: () => true, confirmer: ceremonie, refaire } });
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
  compteOuvert = true;
  preparer.mockClear();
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

// Décision du propriétaire du 6 décembre, « Garder 60 min » (et ses précisions) : K_L gardée
// chiffrée dans `shhdrop-compte` avec l'heure de la dernière activité EN HEURE DU SERVEUR ; la
// liste se rouvre sans passkey au chargement si une activité a eu lieu depuis moins de 60 min.
// Vrai account/liste-gardee.ts et vrai account/persist.ts sur un IndexedDB simulé ; l'heure du
// serveur est réglée par le test (en vrai : en-tête Date de la réouverture de la session).
describe("liste de Salons : clé gardée 60 min", () => {
  const H = new Uint8Array(16).fill(0x11);
  const MIN = 60_000;
  const T0 = Date.UTC(2026, 11, 6, 11, 30);
  let compteIdb: IDBFactory;
  let serveur: number | null;
  let activites = 0;
  let pagePrecedente = { vivante: false };
  async function monterGarde() {
    const LG = await import("../account/liste-gardee");
    const x = { idb: compteIdb, h: H, serveur: () => serveur };
    // Compteur propre à cette page : les pages des essais précédents écoutent encore le document.
    activites = 0;
    const page = { vivante: true };
    pagePrecedente.vivante = false;
    pagePrecedente = page;
    C = await import("./confirmation.svelte");
    P = await import("../storage/partages.svelte");
    await P.passerAuCompte();
    await C.configurerConfirmation({
      derivation: deriver,
      maintenant: () => now,
      ouvert: () => compteOuvert,
      compte: { preparer, prete: () => true, confirmer: ceremonie, refaire },
      garde: {
        garder: (k) => LG.garder(x, k),
        activite: () => (page.vivante && activites++, LG.noterActivite(x)),
        rouvrir: () => LG.rouvrir(x),
        fermer: () => LG.fermer(x),
        surRestauree: () => () => undefined,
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
    serveur = T0;
    activites = 0;
  });

  it("rouverte après un rechargement à moins de 60 min : sans cérémonie ni requête ; la passkey au geste ne part pas", async () => {
    await monterGarde();
    await rejoindre();
    expect(await C.confirmer()).toBe("ok");
    expect(ceremonie).toHaveBeenCalledTimes(1);
    const requetes = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", requetes);
    serveur = T0 + 45 * MIN;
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
    // Fenêtre glissante : la visite à 45 min a remis 60 min ; 59 min plus tard, toujours ouverte.
    serveur = T0 + 45 * MIN + 59 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("ouverte");
  });

  it("fermée à 60 min pile, et au-delà : carte de confirmation, enregistrement effacé", async () => {
    await monterGarde();
    await rejoindre();
    await C.confirmer();
    serveur = T0 + 60 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
    expect(C.confirmation.prete).toBe(true);
    expect(await retourDe()).toBeNull();
    const { lireListe } = await import("../account/persist");
    expect(await lireListe(compteIdb, H)).toBeNull();
    serveur = T0 + 61 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
  });

  it("horloge reculée (heure du serveur avant la dernière activité) ou hors ligne : fermée", async () => {
    await monterGarde();
    await C.confirmer();
    serveur = T0 - 30 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
    serveur = T0;
    await C.confirmer();
    serveur = null;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
  });

  it("fermeture par inactivité : enregistrement effacé, un rechargement redemande la passkey", async () => {
    await monterGarde();
    await C.confirmer();
    now += 60 * MIN;
    serveur = T0 + 60 * MIN;
    C.verifierInactivite();
    expect(C.confirmation.statut).toBe("fermee");
    const { lireListe } = await import("../account/persist");
    await vi.waitFor(async () => expect(await lireListe(compteIdb, H)).toBeNull());
    serveur = T0 + 61 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
  });

  it("« Se déconnecter » : la base du compte (clé gardée comprise) part, plus rien ne se rouvre", async () => {
    await monterGarde();
    await C.confirmer();
    const { effacer } = await import("../account/persist");
    await effacer(compteIdb);
    serveur = T0 + 5 * MIN;
    await rechargerGarde();
    expect(C.confirmation.statut).toBe("fermee");
  });

  it("activité : l'heure gardée avance au plus une fois par minute ; un envoi ou un appel compte", async () => {
    await monterGarde();
    await C.confirmer();
    const n0 = activites;
    for (let i = 0; i < 5; i++) document.dispatchEvent(new Event("keydown"));
    expect(activites).toBe(n0); // la confirmation vient d'écrire l'heure
    now += 61_000;
    document.dispatchEvent(new Event("keydown"));
    document.dispatchEvent(new Event("pointerdown"));
    expect(activites).toBe(n0 + 1);
    const { retenirActivite } = await import("../app/activite");
    const lacher = retenirActivite();
    now += 61_000;
    C.verifierInactivite();
    expect(activites).toBe(n0 + 2);
    lacher();
  });
});
