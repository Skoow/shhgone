// @vitest-environment happy-dom
// Verrou de « Salons » (D42-70), écran et stockage ensemble (base de « Partages » sur un
// IndexedDB simulé) : activer, retour d'un clic caché une fois verrouillé, mauvais code, bon code,
// reverrouillage après 5 min onglet caché, Face ID par une passkey simulée (sortie PRF jamais
// gardée, cérémonie refusée : verrou mis sans Face ID, jamais proposé sur ordinateur),
// désactiver (code demandé), « Code oublié » (D42-91 : la déconnexion efface le code d'accès),
// code à 6 chiffres et passage d'un code à 4 chiffres d'avant (D42-105).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import type { Derivations } from "../storage/verrou";

const INV = "https://x.example/room#c" + "c".repeat(43);
const INV2 = "https://x.example/room#c" + "d".repeat(43);
const GESTION = "https://x.example/room#s" + "s".repeat(43);
const RETOUR = { jeton: "j".repeat(43), siege: 3, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 2 };
const RETOUR2 = { jeton: "t".repeat(43), siege: 0, kMaitre: "m".repeat(43), pseudo: "Admin", couleur: 1 };

const sha = async (...p: Uint8Array[]) => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(p.flatMap((x) => [...x]))));
const enc = (s: string) => new TextEncoder().encode(s);
const D: Derivations = { code: (c, sel) => sha(enc("code"), enc(c), sel), prf: (s) => sha(enc("prf"), s) };

let V: typeof import("./verrou.svelte");
let P: typeof import("../storage/partages.svelte");
let now = 1_000_000;
const sortiesDonnees: Uint8Array[] = [];
const passkey = {
  plateforme: vi.fn(async () => true),
  creer: vi.fn(async (sel: Uint8Array<ArrayBuffer>) => {
    const sortie = await sha(enc("authentificateur"), sel);
    sortiesDonnees.push(sortie);
    return { id: new Uint8Array([7, 7, 7]), sortie };
  }),
  obtenir: vi.fn(async (_id: Uint8Array<ArrayBuffer>, sel: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> => {
    const sortie = await sha(enc("authentificateur"), sel);
    sortiesDonnees.push(sortie);
    return sortie;
  }),
};

async function monter(mobile = true) {
  V = await import("./verrou.svelte");
  P = await import("../storage/partages.svelte");
  // Liste des salons : seulement avec un compte (D42-73).
  await P.passerAuCompte();
  V.configurerVerrou({ derivations: D, passkey, maintenant: () => now, mobile: () => mobile });
  await V.chargerVerrou();
}
const rejoindre = (invitation = INV, retour = RETOUR) => P.memoriserSalon({ invitation, nom: "Projet", retour, echeance: Date.now() + 3600_000 });
const retourDe = async (inv = INV) => (await P.retourPour(inv))?.retour ?? null;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", fakeIndexedDB());
  passkey.plateforme.mockClear();
  passkey.creer.mockClear();
  passkey.obtenir.mockClear();
  sortiesDonnees.length = 0;
  now = 1_000_000;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("verrou de Salons", () => {
  it("désactivé par défaut : rien n'est créé, le retour d'un clic marche", async () => {
    await monter();
    expect(V.verrou.statut).toBe("inactif");
    await rejoindre();
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("activer, verrouiller : retour et nom cachés (scellés, pas seulement masqués) ; mauvais code refusé ; bon code rouvre", async () => {
    await monter();
    await rejoindre();
    expect(await V.activer("432100", false)).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await retourDe()).toEqual(RETOUR);
    // Aucune trace en clair du code ni du jeton dans la base (même chiffrée par la clé de l'appareil).
    const brut = JSON.stringify([...(globalThis.indexedDB as unknown as ReturnType<typeof fakeIndexedDB>).raw().values()]);
    expect(brut).not.toContain("432100");
    V.verrouiller();
    expect(V.verrou.statut).toBe("verrouille");
    expect(await retourDe()).toBeNull();
    const [e] = await P.tousLesPartages();
    expect(e!.retour).toBeUndefined();
    expect(e!.nom).toBe("");
    expect(await V.deverrouiller("000000")).toBe("mauvais");
    expect(V.verrou).toMatchObject({ statut: "verrouille", echecs: 1 });
    expect(await V.deverrouiller("432100")).toBe("ok");
    expect(V.verrou).toMatchObject({ statut: "ouvert", echecs: 0 });
    expect(await retourDe()).toEqual(RETOUR);
    expect((await P.tousLesPartages())[0]!.nom).toBe("Projet");
  });

  it("rechargement de la page : la liste revient verrouillée (K_L n'est qu'en mémoire)", async () => {
    await monter();
    await rejoindre();
    await V.activer("111100", false);
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("verrouille");
    expect(await retourDe()).toBeNull();
    expect(await V.deverrouiller("111100")).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("salon rejoint pendant que la liste est verrouillée : gardé sans retour, jamais en clair ; complété au déverrouillage par sa page", async () => {
    await monter();
    await V.activer("222200", false);
    V.verrouiller();
    await rejoindre(INV2, RETOUR2);
    const [e] = await P.tousLesPartages();
    expect(e!.sorte).toBe("rejoint");
    expect(e!.retour).toBeUndefined();
    expect(await V.deverrouiller("222200")).toBe("ok");
    // La page du salon (encore ouverte) réécrit son entrée : ici, à la main.
    await rejoindre(INV2, RETOUR2);
    expect(await retourDe(INV2)).toEqual(RETOUR2);
  });

  it("limite d'essais : après 5 échecs, attente (même le bon code est refusé) ; puis il passe", async () => {
    await monter();
    await V.activer("987600", false);
    V.verrouiller();
    for (let i = 0; i < 5; i++) expect(await V.deverrouiller("000000")).toBe("mauvais");
    expect(V.verrou.attenteJusqua).toBe(now + 30_000);
    expect(await V.deverrouiller("987600")).toBe("attente");
    now += 30_000;
    expect(await V.deverrouiller("987600")).toBe("ok");
  });

  it("reverrouillage : onglet caché plus de 5 min ; moins, il reste ouvert", async () => {
    await monter();
    await V.activer("555500", false);
    let vis: DocumentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => vis });
    const bascule = (v: DocumentVisibilityState) => {
      vis = v;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    bascule("hidden");
    now += 4 * 60_000;
    bascule("visible");
    expect(V.verrou.statut).toBe("ouvert");
    bascule("hidden");
    now += 5 * 60_000;
    bascule("visible");
    expect(V.verrou.statut).toBe("verrouille");
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais, n° 11 ; TRANS-6).
  it("reverrouillage après 1 h sans activité même onglet visible ; un geste repousse ; jamais pendant un envoi ou un appel", async () => {
    await monter();
    const A = await import("../app/activite");
    await V.activer("555500", false);
    now += 59 * 60_000;
    document.dispatchEvent(new Event("pointerdown"));
    now += 59 * 60_000;
    V.verifierInactivite();
    expect(V.verrou.statut).toBe("ouvert");
    const fin = A.retenirActivite(); // envoi ou appel en cours
    now += 2 * 3600_000;
    V.verifierInactivite();
    expect(V.verrou.statut).toBe("ouvert");
    fin();
    now += 3600_000;
    V.verifierInactivite();
    expect(V.verrou.statut).toBe("verrouille");
  });

  it("« Verrouiller » (n° 11) : referme tout de suite ; le code rouvre", async () => {
    await monter();
    await V.activer("555500", false);
    V.verrouiller();
    expect(V.verrou.statut).toBe("verrouille");
    expect(await V.deverrouiller("555500")).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
  });

  it("Face ID (passkey simulée) : proposé sur téléphone avec authentificateur intégré ; ouvre la liste ; la sortie PRF est effacée", async () => {
    await monter(true);
    expect(V.verrou.bioPossible).toBe(true);
    await rejoindre();
    expect(await V.activer("314100", true)).toBe("ok");
    expect(V.verrou.bio).toBe(true);
    expect(passkey.creer).toHaveBeenCalledTimes(1);
    V.verrouiller();
    expect(await V.deverrouillerBio()).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await retourDe()).toEqual(RETOUR);
    expect(passkey.obtenir).toHaveBeenCalledTimes(1);
    // Les sorties PRF données par l'authentificateur ont été effacées après usage.
    for (const s of sortiesDonnees) expect(s.every((x) => x === 0)).toBe(true);
    // Une passkey qui ne rend pas de sortie PRF n'ouvre pas ; le code marche toujours.
    V.verrouiller();
    passkey.obtenir.mockResolvedValueOnce(null);
    expect(await V.deverrouillerBio()).toBe("echec");
    expect(await V.deverrouiller("314100")).toBe("ok");
  });

  it("Face ID refusé à l'activation : verrou mis par le code seul (« bio ») ; jamais proposé sur ordinateur", async () => {
    await monter(true);
    passkey.creer.mockRejectedValueOnce(new Error("NotAllowedError"));
    expect(await V.activer("271800", true)).toBe("bio");
    expect(V.verrou).toMatchObject({ statut: "ouvert", bio: false });
    vi.resetModules();
    passkey.plateforme.mockClear();
    await monter(false);
    expect(V.verrou.bioPossible).toBe(false);
    expect(passkey.plateforme).not.toHaveBeenCalled();
  });

  it("désactiver : code demandé ; mauvais code refusé ; bon code : retours de nouveau lisibles sans code", async () => {
    await monter();
    await rejoindre();
    await V.activer("678900", false);
    expect(await V.desactiver("123400")).toBe("mauvais");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await V.desactiver("678900")).toBe("ok");
    expect(V.verrou.statut).toBe("inactif");
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("inactif");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("« Code oublié » (D42-91) : la déconnexion efface le code d'accès (base et mémoire) ; reconnecté, il est à refaire", async () => {
    await monter();
    await rejoindre();
    await P.memoriserSalon({ gestion: GESTION, invitation: INV2, nom: "Le mien", retour: RETOUR2, echeance: Date.now() + 3600_000 });
    await V.activer("135700", true);
    expect(V.verrou.bio).toBe(true);
    V.verrouiller();
    expect(V.verrou.statut).toBe("verrouille");
    expect(V.verrou.pages).toEqual({ parametres: true, salons: true, partages: true });
    const cle = await import("../storage/verrou-cle");
    await P.quitterCompte();
    // Mémoire : plus d'état, plus de K_L, plus de page protégée, écran du code fermé.
    expect(V.verrou.statut).toBe("inactif");
    expect(V.verrou.bio).toBe(false);
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
    expect(cle.cleListe()).toBeNull();
    expect(cle.verrouActif()).toBeUndefined();
    // Reconnexion avec la passkey : base du compte neuve, aucun code d'accès (ni code, ni Face ID).
    await P.passerAuCompte();
    expect(await P.lireReglage(P.REGLAGE_VERROU)).toBeUndefined();
    await V.chargerVerrou();
    expect(V.verrou.statut).toBe("inactif");
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("inactif");
    // À refaire : un nouveau code s'active normalement.
    expect(await V.activer("246800", false)).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
  });

  it("pages protégées (D42-88) : les trois à l'activation ; changées seulement verrou ouvert ; gardées au rechargement ; un seul déverrouillage", async () => {
    await monter();
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
    expect(await V.protegerPage("partages", true)).toBe(false); // aucun verrou : rien
    await V.activer("246800", false);
    expect(V.verrou.pages).toEqual({ parametres: true, salons: true, partages: true });
    expect(await V.protegerPage("parametres", false)).toBe(true);
    expect(V.verrou.pages.parametres).toBe(false);
    V.verrouiller();
    // Verrou fermé : impossible de retirer (ni d'ajouter) une protection sans le code.
    expect(await V.protegerPage("partages", false)).toBe(false);
    expect(await V.protegerPage("parametres", true)).toBe(false);
    expect(V.verrou.pages).toEqual({ parametres: false, salons: true, partages: true });
    // Rechargement : réglage gardé, verrou fermé.
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("verrouille");
    expect(V.verrou.pages).toEqual({ parametres: false, salons: true, partages: true });
    expect(await V.deverrouiller("000000")).toBe("mauvais");
    expect(V.verrou.echecs).toBe(1);
    expect(await V.deverrouiller("246800")).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await V.desactiver("246800")).toBe("ok");
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
  });

  it("« Salons » non protégé (D42-88) : retours réécrits sans le scellé, lisibles verrou fermé ; reprotégé : scellés de nouveau", async () => {
    await monter();
    await rejoindre();
    await V.activer("246800", false);
    expect(await V.protegerPage("salons", false)).toBe(true);
    V.verrouiller();
    expect(await retourDe()).toEqual(RETOUR);
    vi.resetModules();
    await monter();
    expect(await retourDe()).toEqual(RETOUR); // rechargement : toujours lisible, sans le code
    expect(await V.deverrouiller("246800")).toBe("ok");
    expect(await V.protegerPage("salons", true)).toBe(true);
    V.verrouiller();
    expect(await retourDe()).toBeNull();
  });

  it("D42-105 : 6 chiffres exigés à l'activation ; un code à 4 chiffres d'avant s'ouvre toujours, puis « Passer à 6 chiffres » garde salons et Face ID", async () => {
    await monter();
    await rejoindre();
    await expect(V.activer("4826", false)).rejects.toThrow("code_invalide");
    expect(V.verrou.statut).toBe("inactif");
    // État d'avant D42-105 : même format, sans `chiffres`. Dérivation de test : « 4826 » donne la
    // clé que « 482600 » donne avec D (la clé ne dépend que du code et du sel).
    const d4: Derivations = { ...D, code: (c, sel) => D.code(c === "4826" ? "482600" : c + "x", sel) };
    expect(await V.activer("482600", true)).toBe("ok");
    const { chiffres, ...ancien } = (await P.lireReglage(P.REGLAGE_VERROU)) as Record<string, unknown>;
    expect(chiffres).toBe(6);
    expect(await P.ecrireReglage(P.REGLAGE_VERROU, ancien)).toBe(true);
    vi.resetModules();
    await monter();
    V.configurerVerrou({ derivations: d4, passkey, maintenant: () => now, mobile: () => true });
    await V.chargerVerrou();
    expect(V.verrou.statut).toBe("verrouille");
    expect(V.verrou.chiffres).toBe(4);
    expect(await retourDe()).toBeNull();
    // Le code à 4 chiffres ouvre toujours ; 6 chiffres sur cet état : refusé.
    expect(await V.deverrouiller("482600")).toBe("mauvais");
    expect(await V.deverrouiller("4826")).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
    // Nouveau code : mal formé refusé avant tout essai ; mauvais ancien code compté.
    await expect(V.changerCode("4826", "1234")).rejects.toThrow("code_invalide");
    expect(V.verrou.echecs).toBe(0);
    expect(await V.changerCode("1111", "918273")).toBe("mauvais");
    expect(V.verrou.echecs).toBe(1);
    expect(await V.changerCode("4826", "918273")).toBe("ok");
    expect(V.verrou).toMatchObject({ statut: "ouvert", chiffres: 6, echecs: 0, bio: true });
    expect(JSON.stringify(await P.lireReglage(P.REGLAGE_VERROU))).not.toContain("918273");
    // Rechargement : le nouveau code ouvre, l'ancien non ; mêmes salons ; Face ID gardée.
    vi.resetModules();
    await monter();
    expect(V.verrou.chiffres).toBe(6);
    expect(await V.deverrouiller("4826")).toBe("mauvais");
    expect(await V.deverrouiller("918273")).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
    V.verrouiller();
    expect(await V.deverrouillerBio()).toBe("ok");
  });

  it("migration douce (D42-88) : un verrou d'avant (sans pages) protège Salons, et Partages si « Reçus » était verrouillé", async () => {
    const { lireEtat } = await import("../storage/verrou");
    const ancien = { v: 1, sel: "AA", code: { iv: "AA", ct: "AA" }, echecs: 0, attenteJusqua: 0 };
    expect(lireEtat(ancien)?.pages).toEqual({ parametres: false, salons: true, partages: false });
    expect(lireEtat({ ...ancien, recus: true })?.pages).toEqual({ parametres: false, salons: true, partages: true });
    expect(lireEtat({ ...ancien, pages: { parametres: true, salons: false, partages: false } })?.pages).toEqual({ parametres: true, salons: false, partages: false });
    // Mal formé : tout protégé, jamais moins.
    expect(lireEtat({ ...ancien, pages: { parametres: "oui" } })?.pages).toEqual({ parametres: true, salons: true, partages: true });
  });
});
