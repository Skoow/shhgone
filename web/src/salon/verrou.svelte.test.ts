// @vitest-environment happy-dom
// Verrou de « Salons » (D42-70), écran et stockage ensemble (base de « Partages » sur un
// IndexedDB simulé) : activer, retour d'un clic caché une fois verrouillé, mauvais code, bon code,
// reverrouillage après 5 min onglet caché, Face ID par une passkey simulée (sortie PRF jamais
// gardée, cérémonie refusée : verrou mis sans Face ID, jamais proposé sur ordinateur),
// désactiver (code demandé), « Code oublié » (salons rejoints oubliés, salons créés gardés).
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
    expect(await V.activer("4321", false)).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await retourDe()).toEqual(RETOUR);
    // Aucune trace en clair du code ni du jeton dans la base (même chiffrée par la clé de l'appareil).
    const brut = JSON.stringify([...(globalThis.indexedDB as unknown as ReturnType<typeof fakeIndexedDB>).raw().values()]);
    expect(brut).not.toContain("4321");
    V.verrouiller();
    expect(V.verrou.statut).toBe("verrouille");
    expect(await retourDe()).toBeNull();
    const [e] = await P.tousLesPartages();
    expect(e!.retour).toBeUndefined();
    expect(e!.nom).toBe("");
    expect(await V.deverrouiller("0000")).toBe("mauvais");
    expect(V.verrou).toMatchObject({ statut: "verrouille", echecs: 1 });
    expect(await V.deverrouiller("4321")).toBe("ok");
    expect(V.verrou).toMatchObject({ statut: "ouvert", echecs: 0 });
    expect(await retourDe()).toEqual(RETOUR);
    expect((await P.tousLesPartages())[0]!.nom).toBe("Projet");
  });

  it("rechargement de la page : la liste revient verrouillée (K_L n'est qu'en mémoire)", async () => {
    await monter();
    await rejoindre();
    await V.activer("1111", false);
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("verrouille");
    expect(await retourDe()).toBeNull();
    expect(await V.deverrouiller("1111")).toBe("ok");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("salon rejoint pendant que la liste est verrouillée : gardé sans retour, jamais en clair ; complété au déverrouillage par sa page", async () => {
    await monter();
    await V.activer("2222", false);
    V.verrouiller();
    await rejoindre(INV2, RETOUR2);
    const [e] = await P.tousLesPartages();
    expect(e!.sorte).toBe("rejoint");
    expect(e!.retour).toBeUndefined();
    expect(await V.deverrouiller("2222")).toBe("ok");
    // La page du salon (encore ouverte) réécrit son entrée : ici, à la main.
    await rejoindre(INV2, RETOUR2);
    expect(await retourDe(INV2)).toEqual(RETOUR2);
  });

  it("limite d'essais : après 5 échecs, attente (même le bon code est refusé) ; puis il passe", async () => {
    await monter();
    await V.activer("9876", false);
    V.verrouiller();
    for (let i = 0; i < 5; i++) expect(await V.deverrouiller("0000")).toBe("mauvais");
    expect(V.verrou.attenteJusqua).toBe(now + 30_000);
    expect(await V.deverrouiller("9876")).toBe("attente");
    now += 30_000;
    expect(await V.deverrouiller("9876")).toBe("ok");
  });

  it("reverrouillage : onglet caché plus de 5 min ; moins, il reste ouvert", async () => {
    await monter();
    await V.activer("5555", false);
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

  it("Face ID (passkey simulée) : proposé sur téléphone avec authentificateur intégré ; ouvre la liste ; la sortie PRF est effacée", async () => {
    await monter(true);
    expect(V.verrou.bioPossible).toBe(true);
    await rejoindre();
    expect(await V.activer("3141", true)).toBe("ok");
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
    expect(await V.deverrouiller("3141")).toBe("ok");
  });

  it("Face ID refusé à l'activation : verrou mis par le code seul (« bio ») ; jamais proposé sur ordinateur", async () => {
    await monter(true);
    passkey.creer.mockRejectedValueOnce(new Error("NotAllowedError"));
    expect(await V.activer("2718", true)).toBe("bio");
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
    await V.activer("6789", false);
    expect(await V.desactiver("1234")).toBe("mauvais");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await V.desactiver("6789")).toBe("ok");
    expect(V.verrou.statut).toBe("inactif");
    vi.resetModules();
    await monter();
    expect(V.verrou.statut).toBe("inactif");
    expect(await retourDe()).toEqual(RETOUR);
  });

  it("« Code oublié » : verrou retiré, salons rejoints oubliés, salons créés gardés (sans retour)", async () => {
    await monter();
    await rejoindre();
    await P.memoriserSalon({ gestion: GESTION, invitation: INV2, nom: "Le mien", retour: RETOUR2, echeance: Date.now() + 3600_000 });
    await V.activer("1357", false);
    V.verrouiller();
    expect(await V.reinitialiser()).toBe(1);
    expect(V.verrou.statut).toBe("inactif");
    const l = await P.tousLesPartages();
    expect(l.map((p) => p.sorte)).toEqual(["salon"]);
    expect(l[0]!.gestion).toBe(GESTION);
    expect(l[0]!.retour).toBeUndefined();
  });

  it("pages protégées (D42-88) : les trois à l'activation ; changées seulement verrou ouvert ; gardées au rechargement ; un seul déverrouillage", async () => {
    await monter();
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
    expect(await V.protegerPage("partages", true)).toBe(false); // aucun verrou : rien
    await V.activer("2468", false);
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
    expect(await V.deverrouiller("0000")).toBe("mauvais");
    expect(V.verrou.echecs).toBe(1);
    expect(await V.deverrouiller("2468")).toBe("ok");
    expect(V.verrou.statut).toBe("ouvert");
    expect(await V.desactiver("2468")).toBe("ok");
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
  });

  it("« Salons » non protégé (D42-88) : retours réécrits sans le scellé, lisibles verrou fermé ; reprotégé : scellés de nouveau", async () => {
    await monter();
    await rejoindre();
    await V.activer("2468", false);
    expect(await V.protegerPage("salons", false)).toBe(true);
    V.verrouiller();
    expect(await retourDe()).toEqual(RETOUR);
    vi.resetModules();
    await monter();
    expect(await retourDe()).toEqual(RETOUR); // rechargement : toujours lisible, sans le code
    expect(await V.deverrouiller("2468")).toBe("ok");
    expect(await V.protegerPage("salons", true)).toBe(true);
    V.verrouiller();
    expect(await retourDe()).toBeNull();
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

  // « Code oublié » : reçus oubliés seulement si « Partages » est protégé.
  const LIEN_RECU = "https://x.example/s#" + "r".repeat(43);
  const recevoir = async () => {
    await P.memoriserRecu({ lien: LIEN_RECU, nom: "Photos", taille: 10, elements: 2, echeance: Date.now() + 3600_000, restantes: 1 });
    return (await P.tousLesPartages()).filter((p) => p.sorte === "recu").length;
  };

  it("« Code oublié » : oublie les salons rejoints (Salons protégé) et les reçus (Partages protégé), rien d'une page non protégée", async () => {
    await monter();
    await rejoindre();
    expect(await recevoir()).toBe(1);
    await V.activer("1357", false);
    expect(await V.protegerPage("partages", false)).toBe(true);
    V.verrouiller();
    expect(await V.reinitialiser()).toBe(1);
    expect((await P.tousLesPartages()).map((p) => p.sorte)).toEqual(["recu"]);
    await rejoindre(INV2, RETOUR2);
    await V.activer("1357", false);
    V.verrouiller();
    expect(await V.reinitialiser()).toBe(2);
    expect(await P.tousLesPartages()).toEqual([]);
    expect(V.verrou.pages).toEqual({ parametres: false, salons: false, partages: false });
  });
});
