// Le compte sur l'appareil (conception 2026-11-22-compte-passkey-design.md §3, §5, §17) contre
// un faux serveur en mémoire et un faux authentificateur (passkey.test-helper.ts) : connexion (enveloppes essayées une à une),
// repli par la clé locale ou la clé de récupération, réparation des enveloppes, passkeys,
// nouvelle clé, coffres, session gardée sur l'appareil (toujours, D42-65), déconnexion qui efface tout (clé locale comprise).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { b64u, unb64u } from "../engine/pure";
import { cleRecupDerivees, cleRecupLire, entreePrf } from "../engine/index";
import { clesDuCompte, ouvrirEnveloppesPrf, ouvrirRecup } from "./keys";
import { ouvrir, priveDeJson, priveEnJson, priveVide, profilDeJson, profilEnJson, sceller } from "./vaults";
import { accountFlag } from "../app/account-flag.svelte";
import { configurerNavigateur } from "./webauthn";
import { compteDeLApp, FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";
import * as C from "./session.svelte";
import { effacer as effacerCompteAppareil } from "./persist";

/** K_compte lues sur l'appareil (session gardée) : mises à zéro après usage. */
const kLues = vi.hoisted(() => [] as Uint8Array[]);
vi.mock("./persist", async (orig) => {
  const m = await orig<typeof import("./persist")>();
  return {
    ...m,
    lire: async (idb: IDBFactory) => {
      const s = await m.lire(idb);
      if (s) kLues.push(s.kCompte);
      return s;
    },
  };
});

/** Preuve anti-robot de connexion/fin et de recup : comptée, pour savoir QUAND elle est demandée. */
let preuvesDemandees = 0;
const P = async () => {
  preuvesDemandees++;
  return { altcha: `preuve-${preuvesDemandees}`, hp: "", shown_at: "t" };
};
const UA = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
type Bytes = Uint8Array<ArrayBuffer>;

let srv: ReturnType<typeof fauxServeur>;
let idb: FakeIdb;
let auth: FauxAuthentificateur;
let signalees: { rpId: string; credentialId: string }[];

function brancher(a: FauxAuthentificateur) {
  auth = a;
  configurerNavigateur(() => a.navigateur(signalees));
}

beforeEach(() => {
  srv = fauxServeur();
  idb = fakeIndexedDB();
  kLues.length = 0;
  signalees = [];
  C.configurerCompte({
    net: { origin: "https://shh.test", fetch: srv.fetch },
    idb: () => idb,
    agent: () => UA,
    rpId: () => "shh.test",
  });
  brancher(new FauxAuthentificateur({ prf: "creation" }));
});
afterEach(async () => {
  await C.seDeconnecter();
  configurerNavigateur(null);
  vi.restoreAllMocks();
});

/** Compte créé dans l'app, puis connexion ici ; rend sa clé de récupération. */
async function inscription(pseudo = "Lea"): Promise<string> {
  const cle = await compteDeLApp(srv, idb, pseudo);
  await C.preparerConnexion();
  if ((await C.seConnecter("defaut", P)) === "cle_requise") await C.ouvrirAvecCle(cle, P);
  preuvesDemandees = 0;
  return cle;
}
const compte = () => [...srv.comptes.values()][0]!;
/** Enregistrements de `shhdrop-compte` (identifiants seulement, hors clé de chiffrement de la base). */
const gardes = () => [...(idb.raw().get("shhdrop-compte")?.values() ?? [])].flatMap((m) => [...m.keys()]).filter((k) => ["session", "cle", "parcours", "gens"].includes(k as string));
/** Ce qu'aucune requête ne doit porter : sorties PRF, PRF annoncée en résultat, hmac-secret. */
function rienDePrf() {
  const tout = srv.requetes.map((r) => r.brut).join("\n");
  expect(tout).not.toMatch(/"results"|hmacGetSecret/);
  for (const s of auth.sorties) {
    expect(tout).not.toContain(b64u(s));
    expect(tout).not.toContain(Buffer.from(s).toString("base64"));
    expect(tout).not.toContain(Buffer.from(s).toString("hex"));
  }
}
/** Nouvel appareil (D42-119) : sa demande acceptée sur l'appareil connu (faux serveur). */
const accepterAilleurs = () => {
  for (const d of srv.demandes.values()) d.accepte = true;
};
/** Déconnexion de la page sans toucher au serveur ni à l'appareil (un rechargement). */
const recharger = () => C._oublierMemoire();

describe("1Password et sorties PRF non conformes", () => {
  for (const forme of ["uint8array", "dataview", "base64url"] as const)
    it(`sortie PRF en ${forme} : lue comme 32 octets, l'enveloppe est faite et rouverte`, async () => {
      brancher(new FauxAuthentificateur({ prf: "creation", forme }));
      await inscription();
      expect(compte().passkeys[0]!.envs).toHaveLength(1);
      recharger();
      expect(await C.seConnecter("defaut", P)).toBe("ouvert");
      expect(C.account.cleLocale).toBe(false);
      rienDePrf();
    });

  for (const forme of ["nombre", "court"] as const)
    it(`sortie PRF « ${forme} » : traitée comme absente (repli, jamais une enveloppe fausse)`, async () => {
      brancher(new FauxAuthentificateur({ prf: "creation", forme }));
      await inscription();
      expect(compte().passkeys[0]!.envs).toEqual([]);
      expect(C.account.cleLocale).toBe(true);
    });
});

describe("connexion et réparation des enveloppes", () => {
  it("connexion : la passkey ouvre les données ; toutes les enveloppes sont essayées", async () => {
    await inscription();
    const c = compte();
    c.passkeys[0]!.envs.unshift(b64u(new Uint8Array(60).fill(7))); // une enveloppe d'un autre appareil, d'abord
    recharger();
    await C.preparerConnexion();
    const n = srv.requetes.length;
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(srv.requetes[n]!.path).toBe("/api/account/signin/finish"); // aucune requête avant le geste
    expect(C.account.profil?.pseudo).toBe("Lea");
    expect(gardes()).toContain("session");
    expect(srv.requetes.some((r) => r.path.endsWith("passkeys/envelope"))).toBe(false);
    rienDePrf();
  });

  it("sortie PRF changée, clé locale sur l'appareil : données ouvertes par la clé locale, enveloppe ajoutée (vérifiée), connexion suivante par l'enveloppe", async () => {
    brancher(new FauxAuthentificateur({ prf: "absent" }));
    await inscription(); // clé locale gardée
    // La même passkey rend maintenant une sortie PRF (gestionnaire changé).
    auth.o.prf = "creation";
    auth.passkeys[0]!.secret = new Uint8Array(32).fill(3) as Bytes;
    recharger();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    const p = compte().passkeys[0]!;
    expect(p.envs).toHaveLength(1);
    const kc = await ouvrirEnveloppesPrf(auth.sortie(auth.passkeys[0]!, await entreePrf())!, compte().h, auth.passkeys[0]!.id, p.envs.map(unb64u));
    expect(kc).not.toBeNull();
    expect(C.account.cleLocale).toBe(false);
    // Sans la clé locale, la connexion suivante s'ouvre par l'enveloppe.
    await C.seDeconnecter();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(C.cleRequise()).toBe(false);
    rienDePrf();
  });

  it("sortie PRF changée sans clé locale : clé de récupération une fois ; enveloppe posée par la session de la passkey ; plus jamais redemandée", async () => {
    const texte = await inscription();
    await C.seDeconnecter();
    auth.changerSortie(auth.passkeys[0]!); // iCloud en QR, autre version d'iOS
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    expect(C.account.etat).toBe("absent");
    const avant = compte().passkeys[0]!.envs.length;
    expect(await C.ouvrirAvecCle(texte.toLowerCase(), P)).toBe("posee");
    expect(C.account.etat).toBe("ouvert");
    // COMPTE-14 (6 décembre) : clé retapée pour réparer, après une vraie connexion par passkey :
    // pas d'alerte « Votre clé de récupération a servi ».
    expect(C.account.recupere).toBe(false);
    expect(C.account.cleLocale).toBe(false);
    expect(compte().passkeys[0]!.envs).toHaveLength(avant + 1);
    // Un seul appareil par compte (13 décembre) : pas de recup, qui fermerait la session de la
    // passkey ; Env_r lue et l'enveloppe posée par cette session (liée), qui reste la seule.
    expect(srv.requetes.some((r) => r.path.endsWith("/recovery"))).toBe(false);
    const parPasskey = [...srv.sessions.values()];
    expect(parPasskey).toHaveLength(1);
    expect(parPasskey[0]!.cred).not.toBeNull();
    expect(parPasskey[0]!.parRecup).toBe(false);
    expect(srv.requetes.find((r) => r.path.endsWith("recovery/envelope"))!.headers["X-Shh-Session"]).toBe(srv.requetes.find((r) => r.path.endsWith("passkeys/envelope"))!.headers["X-Shh-Session"]);
    // La connexion suivante s'ouvre sans la clé.
    await C.seDeconnecter();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    rienDePrf();
  });

  it("4 enveloppes déjà : enveloppes_max ignoré sans bruit, la clé locale prend le relais", async () => {
    const texte = await inscription();
    await C.seDeconnecter();
    srv.reglages.enveloppesMax = 1; // plein
    auth.changerSortie(auth.passkeys[0]!);
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    expect(await C.ouvrirAvecCle(texte, P)).toBe("plein");
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.cleLocale).toBe(true);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil", "shhdrop-compte"]);
  });

  it("clé d'un autre compte après une connexion par passkey : refus cle_autre_compte, rien d'ouvert", async () => {
    await inscription("Lea");
    await C.seDeconnecter();
    const authLea = auth;
    brancher(new FauxAuthentificateur({ prf: "creation" }));
    const cleBob = await inscription("Bob");
    await C.seDeconnecter();
    brancher(authLea);
    authLea.changerSortie(authLea.passkeys[0]!);
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    await expect(C.ouvrirAvecCle(cleBob, P)).rejects.toThrow("cle_autre_compte");
    expect(C.account.etat).toBe("absent");
  });

  it("session fermée au serveur pendant que la clé est attendue : clé plus attendue, session dite fermée", async () => {
    const texte = await inscription();
    await C.seDeconnecter();
    auth.changerSortie(auth.passkeys[0]!);
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    srv.sessions.clear();
    await expect(C.ouvrirAvecCle(texte, P)).rejects.toMatchObject({ status: 401 });
    expect(C.cleRequise()).toBe(false);
    expect(C.account.sessionFermee).toBe(true);
    expect(C.account.etat).toBe("absent");
  });

  it("clé juste mais enveloppe illisible : erreur, et la session ouverte pour rien est fermée au serveur", async () => {
    const texte = await inscription();
    await C.seDeconnecter();
    compte().envR = b64u(new Uint8Array(60));
    await expect(C.ouvrirAvecCle(texte, P)).rejects.toThrow();
    await vi.waitFor(() => expect(srv.sessions.size).toBe(0));
    expect(C.account.etat).toBe("absent");
  });

  it("clé mal recopiée : erreur locale, aucune requête ; clé inconnue : identifiants", async () => {
    const n = srv.requetes.length;
    await expect(C.ouvrirAvecCle("ABCD", P)).rejects.toThrow("cle_recup_longueur");
    expect(srv.requetes.length).toBe(n);
    await expect(C.ouvrirAvecCle("0000-0000-0000-0000-0000-0000-000", P)).rejects.toMatchObject({ code: "identifiants" });
  });

  it("annuler la clé après une connexion par passkey : la session ouverte au serveur est fermée", async () => {
    await inscription();
    await C.seDeconnecter();
    auth.changerSortie(auth.passkeys[0]!);
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    expect(srv.sessions.size).toBe(1);
    await C.annulerCle();
    expect(srv.sessions.size).toBe(0);
    expect(C.cleRequise()).toBe(false);
  });
});

describe("récupération et nouvelle clé", () => {
  it("par la clé seule : session marquée, coffres ouverts ; nouvelle clé enregistrée, l'ancienne ne sert plus", async () => {
    const texte = await inscription();
    await C.seDeconnecter();
    expect(await C.ouvrirAvecCle(texte, P)).toBe("recup");
    expect(C.account.recupere).toBe(true);
    expect(gardes()).toContain("session");
    expect((await C.appareils()).filter((a) => a.parRecup)).toHaveLength(1);
    const nouvelle = await C.preparerNouvelleCle();
    expect(nouvelle).not.toBe(texte);
    await C.enregistrerNouvelleCle();
    expect(C.account.recupere).toBe(false);
    await C.seDeconnecter();
    await expect(C.ouvrirAvecCle(texte, P)).rejects.toMatchObject({ code: "identifiants" });
    expect(await C.ouvrirAvecCle(nouvelle, P)).toBe("recup");
  });

  it("nouvelle clé sans session récente : recent, puis confirmerParPasskey et c'est fait", async () => {
    await inscription();
    await C.preparerNouvelleCle();
    srv.vieillir();
    expect(C.sessionRecente()).toBe(true); // tout juste ouverte
    await expect(C.enregistrerNouvelleCle()).rejects.toMatchObject({ code: "recent" });
    await C.preparerReauth();
    const n = srv.requetes.length;
    await C.confirmerParPasskey();
    expect(srv.requetes[n]!.path).toBe("/api/account/reauth/finish"); // cérémonie chargée d'avance
    await C.enregistrerNouvelleCle();
  });
});

describe("passkeys du compte", () => {
  it("ajout (session récente), libellé chiffré, « cette passkey » ; retrait (jamais la dernière) signalé au gestionnaire", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "creation" })); // un autre appareil (le premier refuserait : excludeCredentials)
    expect(await C.preparerAjout()).toBe("pret");
    const n = srv.requetes.length;
    expect(await C.ajouterPasskey("YubiKey bleue")).toBe("ajoutee");
    expect(srv.requetes[n]!.path).toBe("/api/account/passkeys/finish");
    expect(compte().passkeys).toHaveLength(2);
    expect(compte().passkeys[1]!.envs).toHaveLength(1);
    expect(JSON.stringify(srv.requetes)).not.toContain("YubiKey");
    const l = await C.listePasskeys();
    expect(l.map((p) => p.nom)).toEqual(["Firefox · Linux", "YubiKey bleue"]);
    expect(l.map((p) => p.courante)).toEqual([true, false]);
    expect(l.every((p) => p.ouvre && p.synchronisable)).toBe(true);
    await C.nommerPasskey(l[1]!.id, "Clé du bureau");
    expect((await C.listePasskeys())[1]!.nom).toBe("Clé du bureau");
    expect(await C.retirerPasskey(l[1]!.id)).toBe(true);
    expect(signalees).toEqual([{ rpId: "shh.test", credentialId: l[1]!.id }]);
    await expect(C.retirerPasskey(l[0]!.id)).rejects.toMatchObject({ code: "derniere" });
    rienDePrf();
  });

  it("session plus récente : preparerAjout rend « recent » ; après confirmerParPasskey, prêt", async () => {
    await inscription();
    srv.vieillir();
    expect(await C.preparerAjout()).toBe("recent");
    await C.confirmerParPasskey();
    expect(await C.preparerAjout()).toBe("pret");
  });

  it("ajout avec PRF seulement annoncé : deuxième geste ; refusé, la passkey est ajoutée sans enveloppe", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "annonce" }));
    await C.preparerAjout();
    expect(await C.ajouterPasskey("")).toBe("second");
    auth.o.annuler = true;
    expect(await C.deuxiemeGesteAjout()).toBe(false);
    expect(compte().passkeys).toHaveLength(2);
    expect(compte().passkeys[1]!.envs).toEqual([]);
  });

  it("confirmerParPasskey répare aussi l'enveloppe de la passkey qui signe", async () => {
    brancher(new FauxAuthentificateur({ prf: "absent" }));
    await inscription();
    auth.o.prf = "creation";
    auth.passkeys[0]!.secret = new Uint8Array(32).fill(9) as Bytes;
    await C.confirmerParPasskey();
    expect(compte().passkeys[0]!.envs).toHaveLength(1);
    expect(C.account.cleLocale).toBe(false);
  });
});

// Décision du 25 novembre (conception §18) : sur ordinateur, la passkey est demandée au téléphone
// (QR du navigateur, indice « hybrid ») ; « Ajouter mon téléphone » est l'ajout de passkey standard.
describe("parcours téléphone (QR) sur ordinateur", () => {
  const indices = (o: { hints?: string[] } | undefined) => o?.hints;

  it("PRF absent par le QR : compte utilisable (clé gardée sur l'ordinateur, aucune enveloppe), clé de récupération demandée une fois ailleurs", async () => {
    brancher(new FauxAuthentificateur({ prf: "absent", attachement: "cross-platform" }));
    const cle = await inscription();
    expect(C.account.cleLocale).toBe(true);
    expect(compte().passkeys[0]!.envs).toEqual([]);
    // Le téléphone (autre appareil, sans clé locale) : la passkey connecte, la clé de récupération ouvre.
    C._oublierMemoire();
    idb = fakeIndexedDB();
    expect(await C.seConnecter("defaut", P)).toBe("attente");
    accepterAilleurs();
    expect(await C.verifierAttente()).toBe("cle_requise");
    expect(await C.ouvrirAvecCle(cle, P)).toBe("sans_prf");
    expect(C.account.etat).toBe("ouvert");
    rienDePrf();
  });

  it("connexion : « hybride » sur ordinateur, « local » pour cet ordinateur, rien par défaut", async () => {
    await inscription();
    for (const [p, h] of [["hybride", ["hybrid"]], ["local", ["client-device"]], ["defaut", undefined]] as const) {
      await C.seDeconnecter();
      expect(await C.seConnecter(p, P)).toBe("ouvert");
      expect(indices(auth.assertions.at(-1) as never)).toEqual(h);
    }
  });

  it("« Ajouter mon téléphone » : ajout standard par le QR ; enveloppe posée si la sortie PRF revient, sinon « sans_prf » (la passkey est ajoutée et connecte)", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "creation", attachement: "cross-platform" })); // le téléphone : un autre authentificateur
    expect(await C.preparerAjout()).toBe("pret");
    expect(await C.ajouterPasskey("Téléphone", "hybride")).toBe("ajoutee");
    expect(indices(auth.creations[0] as never)).toEqual(["hybrid"]);
    expect(auth.creations[0]!.authenticatorSelection?.authenticatorAttachment).toBe("cross-platform");
    expect(compte().passkeys).toHaveLength(2);
    expect(compte().passkeys[1]!.envs).toHaveLength(1);
    expect((await C.listePasskeys()).map((p) => p.nom)).toEqual(["Firefox · Linux", "Téléphone"]);
    // Le téléphone ouvre ensuite les données avec sa propre sortie PRF.
    await C.seDeconnecter();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(C.account.cleLocale).toBe(false);
    rienDePrf();
  });

  it("ajout par le QR sans sortie PRF : « sans_prf », passkey ajoutée sans enveloppe", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "absent", attachement: "cross-platform" }));
    await C.preparerAjout();
    expect(await C.ajouterPasskey("Téléphone", "hybride")).toBe("sans_prf");
    expect(compte().passkeys).toHaveLength(2);
    expect(compte().passkeys[1]!.envs).toEqual([]);
  });
});

describe("saisie et état", () => {
  it("verifierSaisie : erreur du pseudo, sans requête", async () => {
    expect(await C.verifierSaisie({ pseudo: "Lea" })).toEqual({});
    expect(await C.verifierSaisie({ pseudo: "a" })).toEqual({ pseudo: "pseudo_longueur" });
    expect(await C.verifierSaisie({ pseudo: "Admin" })).toEqual({ pseudo: "pseudo_reserve" });
    expect(srv.requetes).toEqual([]);
  });

  it("etatCompte : GET /api/account avec la session ; sans session, erreur", async () => {
    await expect(C.etatCompte()).rejects.toThrow("aucune_session");
    await inscription();
    expect(await C.etatCompte()).toMatchObject({ creeLe: "2026-11-14" });
    expect(srv.requetes.at(-1)!.headers["X-Shh-Session"]).toBeTruthy();
  });
});

describe("coffres", () => {
  it("ecrireProfil : écrit tout de suite ; retour en arrière du serveur refusé", async () => {
    await inscription();
    const c = compte();
    const old = c.coffres.profil.blob;
    await C.ecrireProfil({ langue: "en" });
    expect(c.coffres.profil.gen).toBe(2);
    c.coffres.profil = { blob: old, gen: 1 };
    await expect(C.ecrireProfil({ pseudo: "Zoe" })).rejects.toThrow("coffre_recule");
    expect(C.account.erreur).toBe("coffre_recule");
  });

  // Campagne d'essais du 6 décembre (COMPTE-1 et 2 ; décision du propriétaire n° 12) : une écriture
  // faite pendant la session, puis l'ancien coffre servi au rechargement (session gardée) : refusé,
  // rien d'ouvert ni d'écrit, l'erreur dédiée ; le bon coffre revenu, la session rouvre.
  it("session gardée : un coffre plus ancien servi au rechargement est refusé, rien n'est écrit", async () => {
    await inscription();
    const c = compte();
    const ancien = { ...c.coffres.profil }; // copie : le faux serveur réécrit l'objet en place
    await C.ecrireProfil({ langue: "en" });
    expect(c.coffres.profil.gen).toBe(2);
    const bon = c.coffres.profil;
    recharger();
    c.coffres.profil = ancien;
    await expect(C.restaurer()).rejects.toThrow("coffre_recule");
    expect(C.account.erreur).toBe("coffre_recule");
    expect(C.account.profil).toBeUndefined();
    expect(C.account.etat).not.toBe("ouvert");
    expect(c.coffres.profil.gen).toBe(1);
    c.coffres.profil = bon;
    recharger();
    await C.restaurer();
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.erreur).toBeUndefined();
    expect(C.account.profil?.langue).toBe("en");
  });

  // D42-43 : l'appareil retient les plus grands gen vus ; à la connexion suivante, un coffre plus
  // ancien donné par le serveur est refusé.
  it("retour en arrière d'une connexion à l'autre : refusé ; « Se déconnecter » l'oublie", async () => {
    await inscription();
    const c = compte();
    const old = c.coffres.profil.blob;
    await C.ecrireProfil({ langue: "en" });
    expect(c.coffres.profil.gen).toBe(2);
    const bon = c.coffres.profil;
    recharger();
    // Le même coffre : la connexion marche.
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    recharger();
    // Le serveur rend l'ancien coffre : refusé, rien d'ouvert.
    c.coffres.profil = { blob: old, gen: 1 };
    await C.preparerConnexion();
    await expect(C.seConnecter("defaut", P)).rejects.toThrow("coffre_recule");
    expect(C.account.profil).toBeUndefined();
    // La session ouverte pour rien au serveur est fermée.
    await vi.waitFor(() => expect(srv.sessions.size).toBe(0));
    // Ni h, ni clé, ni jeton dans ce que l'appareil garde pour cela ; « Se déconnecter » l'efface.
    c.coffres.profil = bon;
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    await C.seDeconnecter();
    c.coffres.profil = { blob: old, gen: 1 };
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
  });

  // Rappel des 6 mois (28 novembre) : un
  // compte d'avant (coffre sans ce mois) le reçoit à l'ouverture (le compte à rebours part de là).
  it("rappel de la clé : compte sans mois noté : noté à l'ouverture", async () => {
    const texte = await inscription("Lea");
    const c = compte();
    const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
    const cles = await clesDuCompte(k);
    expect(C.rappelCle()).toBe(false);
    c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, 2, priveEnJson(priveVide())), gen: 2 };
    recharger();
    await C.restaurer();
    await vi.waitFor(() => expect(c.coffres.prive.gen).toBe(3));
    expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 3)).cleVerifiee).toBe(C.moisDe(Date.now()));
  });

  it("ecrireTheme : dans les réglages du profil chiffré ; null : suivre l'appareil", async () => {
    await inscription();
    await C.ecrireTheme("light");
    expect(C.themeDuCompte()).toBe("light");
    recharger();
    await C.restaurer();
    expect(C.themeDuCompte()).toBe("light");
    await C.ecrireTheme(null);
    recharger();
    await C.restaurer();
    expect(C.themeDuCompte()).toBeNull();
  });

  it("retour sur l'onglet : pseudo changé ailleurs affiché ici", async () => {
    let t = Date.now();
    C.configurerCompte({ maintenant: () => t });
    try {
      const texte = await inscription();
      const c = compte();
      const cles = await clesDuCompte(await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR)));
      const p = profilDeJson(await ouvrir("profil", cles.profil, c.h, c.coffres.profil.blob, c.coffres.profil.gen));
      const gen = c.coffres.profil.gen + 1;
      c.coffres.profil = { blob: await sceller("profil", cles.profil, c.h, gen, profilEnJson({ ...p, pseudo: "Zoe" })), gen };
      t += 600_000; // au-delà de la relecture du test d'avant
      await C.verifierAuRetour();
      expect(C.account.profil?.pseudo).toBe("Zoe");
    } finally {
      C.configurerCompte({ maintenant: () => Date.now() });
    }
  });

  it("changerPseudo : p_canon envoyé, puis le profil chiffré porte le nouveau pseudo", async () => {
    await inscription();
    await C.changerPseudo("Zoe");
    expect(srv.requetes.find((r) => r.path.endsWith("/username"))!.body).toEqual({ p_canon: "zoe", pseudo: "zoe" });
    expect(C.account.profil?.pseudo).toBe("Zoe");
    expect(compte().coffres.profil.gen).toBe(2);
  });
});

// D42-119 : clé d'appareil ECDSA P-256 non extractible (base shhdrop-appareil, gardée après « Se
// déconnecter ») ; un nouvel appareil attend l'accord de l'appareil connu, qui accepte ou refuse.
describe("appareil connu (D42-119)", () => {
  it("clé d'appareil : signature vérifiée par le serveur, clé privée non extractible, gardée après la déconnexion ; même appareil : aucune attente", async () => {
    const texte = await inscription();
    const fin = srv.requetes.find((r) => r.path.endsWith("signin/finish"))!;
    const cle = (fin.body.appareil as { cle: string }).cle;
    expect(unb64u(cle)).toHaveLength(65);
    expect([...srv.appareils.values()][0]).toEqual(new Set([cle]));
    const meta = idb.raw().get("shhdrop-appareil")!.get("meta")!;
    const prive = meta.get("key") as CryptoKey;
    expect([prive.type, prive.extractable, prive.algorithm.name]).toEqual(["private", false, "ECDSA"]);
    await C.seDeconnecter();
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]);
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(await C.ouvrirAvecCle(texte, P)).toBe("recup");
    const app = srv.requetes.filter((r) => r.path.endsWith("signin/finish") || r.path.endsWith("recovery")).map((r) => (r.body.appareil as { cle: string }).cle);
    expect(app).toEqual([cle, cle, cle]);
  });

  it("nouvel appareil par passkey : en attente sans session ; l'appareil connu reste connecté ; refus : appareil_refuse, attente oubliée", async () => {
    await inscription();
    const jetonA = [...srv.sessions.keys()][0]!;
    recharger();
    idb = fakeIndexedDB();
    expect(await C.seConnecter("defaut", P)).toBe("attente");
    expect(C.account.attente).toEqual({ fin: 1_797_984_000 });
    expect(C.account.etat).toBe("absent");
    expect(srv.sessions.has(jetonA)).toBe(true);
    expect(await C.verifierAttente()).toBe("attente");
    const r = await srv.fetch("https://shh.test/api/account/device/answer" as never, { method: "POST", headers: { "X-Shh-Session": jetonA }, body: JSON.stringify({ accepter: false }) } as never);
    expect(r.status).toBe(200);
    await expect(C.verifierAttente()).rejects.toMatchObject({ code: "appareil_refuse" });
    expect(C.account.attente).toBeNull();
    await expect(C.verifierAttente()).rejects.toThrow("aucune_etape");
    rienDePrf();
  });

  it("une seule demande à la fois ; appareil refusé : refusé pour toujours ; les autres : pause", async () => {
    await inscription();
    const jetonA = [...srv.sessions.keys()][0]!;
    recharger();
    const b = (idb = fakeIndexedDB());
    expect(await C.seConnecter("defaut", P)).toBe("attente");
    recharger();
    idb = fakeIndexedDB();
    await expect(C.seConnecter("defaut", P)).rejects.toMatchObject({ code: "demande_en_cours", fin: 1_797_984_000 });
    expect(C.account.attente).toBeNull();
    await srv.fetch("https://shh.test/api/account/device/answer" as never, { method: "POST", headers: { "X-Shh-Session": jetonA }, body: JSON.stringify({ accepter: false }) } as never);
    await expect(C.seConnecter("defaut", P)).rejects.toMatchObject({ code: "pause_appareil", fin: 1_797_984_000 });
    recharger();
    idb = b;
    await expect(C.seConnecter("defaut", P)).rejects.toMatchObject({ code: "appareil_refuse" });
    expect(C.account.etat).toBe("absent");
  });

  it("lireDemande : pas relancée tant que la précédente court", async () => {
    await inscription();
    let lacher!: () => void;
    const porte = new Promise<void>((r) => (lacher = r));
    C.configurerCompte({ net: { origin: "https://shh.test", fetch: (async (...a: Parameters<typeof fetch>) => (await porte, srv.fetch(...a))) as typeof fetch } });
    const n = srv.requetes.length;
    const l = [C.lireDemande(), C.lireDemande()];
    lacher();
    await Promise.all(l);
    expect(srv.requetes.length).toBe(n + 1);
    await C.lireDemande();
    expect(srv.requetes.length).toBe(n + 2);
  });

  it("nouvel appareil par la clé : accepté ailleurs, la session s'ouvre par la clé ; annuler oublie l'attente", async () => {
    const cle = await inscription();
    recharger();
    idb = fakeIndexedDB();
    expect(await C.ouvrirAvecCle(cle, P)).toBe("attente");
    C.annulerAttente();
    expect(C.account.attente).toBeNull();
    // Refaite sur le même appareil : la demande est retrouvée (une seule par compte).
    expect(await C.ouvrirAvecCle(cle, P)).toBe("attente");
    expect(srv.demandes.size).toBe(1);
    accepterAilleurs();
    expect(await C.verifierAttente()).toBe("recup");
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.recupere).toBe(true);
    expect(srv.appareils.get(b64u(compte().h))!.size).toBe(2);
  });

  it("appareil connu : la demande se lit avec l'état ; refuser sans geste l'efface", async () => {
    await inscription();
    const h = b64u(compte().h);
    srv.demandes.set("j", { h, cle: "x", sorte: "cle", accepte: false, fin: 1_797_984_000, ouvrir: () => ({}) });
    await C.lireDemande();
    expect(C.account.demande).toEqual({ sorte: "cle", fin: 1_797_984_000 });
    const n = srv.requetes.length;
    await C.repondreDemande(false);
    expect(srv.requetes.slice(n).map((r) => r.path)).toEqual(["/api/account/device/answer"]);
    expect(C.account.demande).toBeNull();
    expect(srv.demandes.size).toBe(0);
  });

  it("accepter : toujours un geste de passkey, même session récente (juste inscrite) ; geste annulé : rien n'est envoyé", async () => {
    await inscription();
    const h = b64u(compte().h);
    srv.demandes.set("j", { h, cle: "x", sorte: "cle", accepte: false, fin: 1_797_984_000, ouvrir: () => ({}) });
    await C.lireDemande();
    await C.preparerReauth();
    auth.o.annuler = true;
    const n0 = srv.requetes.length;
    await expect(C.repondreDemande(true)).rejects.toBeDefined();
    expect(srv.requetes.slice(n0).some((r) => r.path.endsWith("device/answer"))).toBe(false);
    expect(srv.demandes.get("j")!.accepte).toBe(false);
    await C.preparerReauth();
    const n = srv.requetes.length;
    await C.repondreDemande(true);
    expect(srv.requetes.slice(n).map((r) => r.path)).toEqual(["/api/account/reauth/finish", "/api/account/device/answer"]);
    expect(srv.demandes.get("j")!.accepte).toBe(true);
    expect(C.account.demande).toBeNull();
    // Pas encore entré : relu comme accepté, se refuse encore, sans geste.
    await C.lireDemande();
    expect(C.account.demande).toEqual({ sorte: "cle", fin: 1_797_984_000, acceptee: true });
    await C.repondreDemande(false);
    expect(srv.demandes.size).toBe(0);
  });
});

describe("session et déconnexion", () => {
  it("session toujours gardée (D42-65) : restaurer après un rechargement rouvre le compte sans geste", async () => {
    await inscription("Lea");
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil", "shhdrop-compte"]);
    recharger();
    expect(C.account.etat).toBe("absent");
    const n = srv.requetes.length;
    await C.restaurer();
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.profil?.pseudo).toBe("Lea");
    expect(srv.requetes.slice(n).some((r) => r.path.includes("signin"))).toBe(false);
    expect((await C.listePasskeys())[0]!.courante).toBe(true);
  });

  it("restaurer avec une session échue : base effacée, état absent", async () => {
    await inscription("Lea");
    srv.sessions.clear();
    recharger();
    await C.restaurer();
    expect(C.account.etat).toBe("absent");
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    // COMPTE-7 (6 décembre) : la page de connexion le dira ; remis à faux à l'ouverture suivante.
    expect(C.account.sessionFermee).toBe(true);
    await inscription("Lea2");
    expect(C.account.sessionFermee).toBe(false);
  });

  it("déconnexion : le serveur oublie la session, shhdrop-compte effacée, K_compte mise à zéro", async () => {
    await inscription("Lea");
    recharger();
    await C.restaurer();
    expect(kLues).toHaveLength(1);
    await C.seDeconnecter();
    expect(srv.sessions.size).toBe(0);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    expect(C.account.etat).toBe("absent");
    expect(C.account.profil).toBeUndefined();
    expect(kLues[0]!.every((x) => x === 0)).toBe(true);
  });

  it("aucune requête hors de /api/account/* ; jeton seulement en X-Shh-Session", async () => {
    await inscription("Lea");
    await C.ecrireProfil({ langue: "en" });
    const [jeton] = srv.sessions.keys();
    await C.seDeconnecter();
    expect(srv.requetes.filter((r) => r.headers["X-Shh-Session"] === jeton).length).toBeGreaterThan(1);
    for (const r of srv.requetes) {
      expect(r.path).toMatch(/^\/api\/account(\/|$)/);
      const { "X-Shh-Session": _, ...autres } = r.headers;
      expect(r.url + r.brut + JSON.stringify(autres)).not.toContain(jeton);
    }
  });

  it("« Se déconnecter » prévient les autres onglets, d'un signal sans rien d'autre", async () => {
    await inscription();
    const vus: unknown[] = [];
    const autre = new BroadcastChannel("shh-compte-onglets");
    autre.onmessage = (e) => vus.push(e.data);
    try {
      await C.seDeconnecter();
      await vi.waitFor(() => expect(vus).toEqual(["deconnexion"]));
    } finally {
      autre.close();
    }
  });

  it("validité : session récente 3 min ; cérémonie chargée refaite après 4 min 30", async () => {
    await inscription();
    let t = Date.now();
    C.configurerCompte({ maintenant: () => t });
    try {
      await C.confirmerParPasskey();
      t += 179_999;
      expect(C.sessionRecente()).toBe(true);
      t += 1;
      expect(C.sessionRecente()).toBe(false);
      await C.seDeconnecter();
      const debuts = () => srv.requetes.filter((r) => r.path.endsWith("signin/begin")).length;
      for (const [age, refaites] of [[269_999, 0], [270_000, 1]] as const) {
        await C.preparerConnexion();
        const n = debuts();
        t += age;
        expect(await C.seConnecter("defaut", P)).toBe("ouvert");
        expect(debuts() - n).toBe(refaites);
        await C.seDeconnecter();
      }
    } finally {
      C.configurerCompte({ maintenant: () => Date.now() });
    }
  });

  it("« Vérifier ma clé » : la bonne est juste et notée ; celle d'un autre compte, bien formée, est refusée", async () => {
    const autre = await inscription("Zoe");
    await C.seDeconnecter();
    const cle = await inscription("Lea");
    const gen = () => [...srv.comptes.values()].find((c) => c.pCanon === "lea")!.coffres.prive.gen;
    const g = gen();
    expect(await C.verifierCle(autre)).toBe(false);
    expect(gen()).toBe(g);
    expect(await C.verifierCle(cle)).toBe(true);
  });

  it("appareils : noms déchiffrés sur l'appareil, « cet appareil » ; déconnecter un appareil ou tous les autres", async () => {
    srv.reglages.sessionsMax = 2; // sessions ouvertes avant le 13 décembre
    await inscription();
    recharger();
    await C.seConnecter("defaut", P);
    const l = await C.appareils();
    expect(l).toHaveLength(2);
    expect(l.map((a) => a.nom)).toEqual(["Firefox · Linux", "Firefox · Linux"]);
    const autre = l.find((a) => !a.courante)!;
    await C.deconnecterAppareil(autre.sid);
    expect(srv.requetes.at(-1)!.body).toEqual({ sid: autre.sid });
    expect(await C.appareils()).toHaveLength(1);
    recharger();
    await C.seConnecter("defaut", P);
    expect(await C.appareils()).toHaveLength(2);
    await C.deconnecterAutres();
    expect((await C.appareils()).map((a) => a.courante)).toEqual([true]);
  });

  it("suppression : après un geste de passkey, le serveur efface le compte ; passkeys signalées ; l'écran de fin reste", async () => {
    await inscription("Lea");
    srv.vieillir();
    await C.confirmerParPasskey();
    await C.supprimerTout();
    expect(srv.comptes.size).toBe(0);
    expect(C.account.supprime).toBe(true);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    expect(signalees.map((s) => s.credentialId)).toEqual([b64u(auth.passkeys[0]!.id)]);
  });

  it("suppression dont la réponse se perd : le premier 401 suivant la finit (données de l'appareil effacées, passkeys signalées, autres onglets prévenus)", async () => {
    await inscription("Lea");
    C.configurerCompte({
      net: {
        origin: "https://shh.test",
        fetch: (async (u: string, i: RequestInit) => {
          const r = await srv.fetch(u, i);
          if (u.endsWith("/account/delete")) throw new TypeError("coupure");
          return r;
        }) as never,
      },
    });
    const vus: unknown[] = [];
    const espion = new BroadcastChannel("shh-compte-onglets");
    espion.onmessage = (e) => vus.push(e.data);
    try {
      await expect(C.supprimerTout()).rejects.toThrow("reseau");
      expect(srv.comptes.size).toBe(0);
      expect(C.account.supprime).toBe(false);
      await C.lireDemande();
      expect(C.account.supprime).toBe(true);
      expect(C.account.sessionFermee).toBe(false);
      expect(signalees.map((s) => s.credentialId)).toEqual([b64u(auth.passkeys[0]!.id)]);
      expect(gardes()).toEqual([]);
      await vi.waitFor(() => expect(vus).toEqual(["deconnexion"]));
    } finally {
      espion.close();
    }
  });

  it("autre onglet : un signal de déconnexion efface la mémoire du compte ici ; aucun secret sur le canal", async () => {
    await inscription();
    const arret = C.ecouterAutresOnglets();
    const vus: unknown[] = [];
    const espion = new BroadcastChannel("shh-compte-onglets");
    espion.onmessage = (e) => vus.push(e.data);
    try {
      const autre = new BroadcastChannel("shh-compte-onglets");
      expect(accountFlag.connected).toBe(true);
      autre.postMessage("deconnexion");
      autre.close();
      await vi.waitFor(() => expect(C.account.etat).toBe("absent"));
      // La coque suit : plus de « Mon compte » ni de « Déconnexion » (le drapeau restait vrai).
      expect(accountFlag.connected).toBe(false);
      expect(vus).toEqual(["deconnexion"]);
    } finally {
      arret();
      espion.close();
    }
  });

  it("déconnexion : part avec keepalive ; sans réseau, réessayée ; l'appareil efface quand même tout", async () => {
    await inscription("Lea");
    const f = srv.fetch;
    let tentatives = 0;
    const vues: RequestInit[] = [];
    C.configurerCompte({
      net: {
        origin: "https://shh.test",
        fetch: (async (u: string, i: RequestInit) => {
          if (u.endsWith("/signout")) {
            vues.push(i);
            if (++tentatives < 3) throw new TypeError("réseau");
          }
          return f(u, i);
        }) as never,
      },
    });
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      await C.seDeconnecter();
      expect(C.account.etat).toBe("absent");
      expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
      await vi.advanceTimersByTimeAsync(20_000);
    } finally {
      vi.useRealTimers();
    }
    expect(tentatives).toBe(3);
    expect(vues.every((i) => i.keepalive === true)).toBe(true);
  });
});

// D42-148 (24 décembre) : plus aucun chemin de passkey retenu sur l'appareil, sur ordinateur comme
// sur téléphone.
describe("aucun chemin de passkey retenu", () => {
  it("ordinateur : connexion « local » puis « hybride » : rien de gardé ni d'envoyé", async () => {
    await inscription();
    expect(gardes()).not.toContain("parcours");
    recharger();
    expect(await C.seConnecter("local", P)).toBe("ouvert");
    recharger();
    expect(await C.seConnecter("hybride", P)).toBe("ouvert");
    expect(gardes().sort()).toEqual(["gens", "session"]);
    expect(srv.requetes.map((r) => r.brut).join("\n")).not.toMatch(/parcours|hybride|"local"/);
    expect("parcoursRetenu" in C).toBe(false);
  });

  it("parcours « defaut » (téléphone) : seuls les gen vus (D42-43) et la session gardée (D42-65)", async () => {
    await inscription();
    recharger();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(gardes().sort()).toEqual(["gens", "session"]);
  });
});

// Anti-robot du compte (décision du 26 novembre) : la preuve de la connexion n'est demandée
// qu'APRÈS navigator.credentials.get et part avec connexion/fin ; celle de recup après le
// contrôle local de la clé. Rien entre le geste et la cérémonie.
describe("preuve anti-robot de la connexion et de la récupération", () => {
  /** Branche un navigateur qui note, au moment de la cérémonie, les requêtes et preuves déjà faites. */
  function noterAuGeste(a: FauxAuthentificateur) {
    const vu: { requetes: number; preuves: number }[] = [];
    auth = a;
    configurerNavigateur(() => {
      const n = a.navigateur(signalees);
      return {
        ...n,
        credentials: {
          create: (o) => n.credentials!.create(o),
          get: (o) => {
            vu.push({ requetes: srv.requetes.length, preuves: preuvesDemandees });
            return n.credentials!.get(o);
          },
        },
      };
    });
    return vu;
  }

  it("connexion : aucune requête ni preuve entre le geste et la cérémonie ; la preuve part avec connexion/fin", async () => {
    await inscription();
    recharger();
    const vu = noterAuGeste(auth);
    await C.preparerConnexion();
    const n = srv.requetes.length;
    const p0 = preuvesDemandees;
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(vu).toEqual([{ requetes: n, preuves: p0 }]); // rien avant navigator.credentials.get
    expect(preuvesDemandees).toBe(p0 + 1); // une seule, après
    const fin = srv.requetes[n]!;
    expect(fin.path).toBe("/api/account/signin/finish");
    expect(fin.body).toMatchObject({ altcha: `preuve-${p0 + 1}`, hp: "", shown_at: "t" });
    // connexion/debut, chargée avant le geste, ne porte aucune preuve.
    expect(srv.requetes.filter((r) => r.path.endsWith("signin/begin")).every((r) => !("altcha" in r.body))).toBe(true);
  });

  it("connexion : preuve impossible après la cérémonie → erreur, connexion/fin jamais envoyée", async () => {
    await inscription();
    recharger();
    await C.preparerConnexion();
    const n = srv.requetes.length;
    await expect(C.seConnecter("defaut", () => Promise.reject(new Error("pow_indisponible")))).rejects.toThrow("pow_indisponible");
    expect(srv.requetes.length).toBe(n);
    expect(C.account.etat).toBe("absent");
  });

  it("connexion : sans preuve, le serveur refuse (bad_request) et rien n'est ouvert", async () => {
    await inscription();
    recharger();
    await C.preparerConnexion();
    await expect(C.seConnecter("defaut", async () => ({ altcha: "", hp: "", shown_at: "" }))).rejects.toMatchObject({ code: "bad_request" });
    expect(C.account.etat).toBe("absent");
  });

  it("récupération : preuve jointe à recup ; clé mal recopiée : aucune preuve demandée", async () => {
    const cle = await inscription();
    await C.seDeconnecter();
    const p0 = preuvesDemandees;
    await expect(C.ouvrirAvecCle("ABCD", P)).rejects.toThrow("cle_recup_longueur");
    expect(preuvesDemandees).toBe(p0);
    expect(await C.ouvrirAvecCle(cle, P)).toBe("recup");
    expect(preuvesDemandees).toBe(p0 + 1);
    const r = srv.requetes.filter((x) => x.path === "/api/account/recovery").at(-1)!;
    expect(r.body).toMatchObject({ altcha: `preuve-${p0 + 1}`, hp: "", shown_at: "t" });
  });
});

describe("suppression du compte", () => {
  // Décision du propriétaire, 26 décembre 2026 : « Supprimer mon compte » supprime toutes les identités.
  it("suppression : identités ajoutées par une app (coffre relu) supprimées AVANT le compte, sans session ; échec : le compte reste, réessai possible", async () => {
    const texte = await inscription();
    const c = compte();
    const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
    const cles = await clesDuCompte(k);
    const v = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, c.coffres.prive.gen));
    const gen = c.coffres.prive.gen + 1;
    const boites = [1, 2].map((n) => b64u(new Uint8Array(32).fill(n)));
    c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, gen, priveEnJson({ ...v, inconnus: { identites: boites.map((boite) => ({ boite })) } })), gen };
    srv.vieillir();
    await C.confirmerParPasskey();
    srv.reglages.identitesEnPanne = true;
    await expect(C.supprimerTout()).rejects.toThrow();
    expect([srv.comptes.size, C.account.etat, srv.identitesSupprimees]).toEqual([1, "ouvert", []]);
    srv.reglages.identitesEnPanne = false;
    await C.supprimerTout();
    expect(srv.identitesSupprimees).toEqual(boites);
    const envois = srv.requetes.filter((r) => r.path === "/api/identities/delete");
    expect(envois.every((r) => r.headers["X-Shh-Session"] === undefined)).toBe(true);
    expect(srv.comptes.size).toBe(0);
  });
});

describe("redémarrage du serveur pendant une cérémonie (D42-32)", () => {
  it("ajout : étape perdue au redémarrage → 404, la passkey neuve est signalée inconnue au gestionnaire", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "creation" }));
    expect(await C.preparerAjout()).toBe("pret");
    srv.redemarrer();
    await expect(C.ajouterPasskey("Téléphone")).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(signalees).toEqual([{ rpId: "shh.test", credentialId: b64u(auth.passkeys[0]!.id) }]);
    expect(compte().passkeys).toHaveLength(1);
  });

  it("ajout abandonné avant le deuxième geste → signalée ; rien ne reste en cours", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "annonce" }));
    expect(await C.preparerAjout()).toBe("pret");
    expect(await C.ajouterPasskey("Clé", "defaut")).toBe("second");
    await C.abandonnerAjout();
    expect(signalees).toHaveLength(1);
    await expect(C.deuxiemeGesteAjout()).rejects.toThrow("aucune_etape");
  });
});

describe("déconnexion et réseau : rien ne revient après l'oubli", () => {
  const ORIGINE = "https://shh.test";
  /** Requêtes retenues jusqu'à `lacher()` (`une` : la première seulement). */
  function porte(une = false) {
    let lacher!: () => void;
    const p = new Promise<void>((r) => (lacher = r));
    const x = { vues: 0, lacher };
    C.configurerCompte({
      net: {
        origin: ORIGINE,
        fetch: (async (...a: Parameters<typeof fetch>) => {
          if (x.vues++ === 0 || !une) await p;
          return srv.fetch(...a);
        }) as typeof fetch,
      },
    });
    return x;
  }
  const horsLigne = () =>
    C.configurerCompte({
      net: {
        origin: ORIGINE,
        fetch: (async () => {
          throw new TypeError("Failed to fetch");
        }) as typeof fetch,
      },
    });
  const enLigne = () => C.configurerCompte({ net: { origin: ORIGINE, fetch: srv.fetch } });

  it("« Se déconnecter » pendant la restauration : ni rouverte ni réécrite, K_compte effacée", async () => {
    await inscription();
    recharger();
    const r = porte();
    const p = C.restaurer();
    await vi.waitFor(() => expect(r.vues).toBeGreaterThan(0));
    const d = C.seDeconnecter();
    await vi.waitFor(() => expect(gardes()).toEqual([]));
    r.lacher();
    await Promise.all([p, d]);
    expect(kLues.length).toBeGreaterThan(0);
    expect(kLues.every((k) => k.every((x) => x === 0))).toBe(true);
    expect(C.account.etat).toBe("absent");
    expect(C.account.sessionGardee).toBe(false);
    expect(gardes()).toEqual([]);
  });

  it("déconnexion dans un autre onglet pendant la restauration : même oubli", async () => {
    await inscription();
    recharger();
    const stop = C.ecouterAutresOnglets();
    const onglet = new BroadcastChannel("shh-compte-onglets");
    try {
      const r = porte();
      const p = C.restaurer();
      await vi.waitFor(() => expect(r.vues).toBeGreaterThan(0));
      await effacerCompteAppareil(idb);
      onglet.postMessage("deconnexion");
      await vi.waitFor(() => expect(C.account.sessionGardee).toBe(false));
      r.lacher();
      await p;
      expect(C.account.etat).toBe("absent");
      expect(gardes()).toEqual([]);
    } finally {
      onglet.close();
      stop();
    }
  });

  it("déconnexion à n'importe quel moment d'une restauration : rien ne reste sur l'appareil", async () => {
    await inscription();
    const restes: number[] = [];
    for (let tours = 0; tours < 60; tours++) {
      if (tours > 0) await C.seConnecter("defaut", P);
      recharger();
      const p = C.restaurer().catch(() => undefined);
      for (let i = 0; i < tours; i++) await new Promise((r) => setImmediate(r));
      await C.seDeconnecter();
      await p;
      if (C.account.etat !== "absent" || gardes().length > 0) restes.push(tours);
    }
    expect(restes).toEqual([]);
  }, 30_000);

  it("hors ligne au démarrage puis « Se déconnecter » : la session gardée est révoquée au serveur", async () => {
    await inscription();
    recharger();
    horsLigne();
    await C.restaurer().catch(() => undefined);
    expect(srv.sessions.size).toBe(1);
    enLigne();
    await C.seDeconnecter();
    expect(srv.sessions.size).toBe(0);
    expect(gardes()).toEqual([]);
  });

  it("réseau figé pendant l'écriture du coffre : l'appareil est effacé, et rien n'y revient quand elle finit", async () => {
    await inscription();
    const r = porte();
    const e = C.ecrireTheme("light").catch(() => undefined);
    await vi.waitFor(() => expect(r.vues).toBe(1));
    const d = C.seDeconnecter();
    await vi.waitFor(() => expect(gardes()).toEqual([]), { timeout: 7_000 });
    expect(C.account.etat).toBe("absent");
    r.lacher();
    await Promise.all([d, e]);
    await new Promise((x) => setTimeout(x, 20));
    expect(gardes()).toEqual([]);
  }, 10_000);

  it("401 tardif d'une session fermée : la nouvelle session reste", async () => {
    await inscription();
    const r = porte(true);
    const q = C.etatCompte().catch(() => undefined);
    await vi.waitFor(() => expect(r.vues).toBe(1));
    await C.seDeconnecter();
    await C.seConnecter("defaut", P);
    expect(C.account.etat).toBe("ouvert");
    r.lacher();
    await q;
    expect(C.account.etat).toBe("ouvert");
    expect(gardes()).toContain("session");
  });

  it("réseau revenu : la session gardée est rouverte sans recharger la page", async () => {
    await inscription();
    recharger();
    horsLigne();
    await C.restaurer().catch(() => undefined);
    expect(C.account.etat).toBe("absent");
    enLigne();
    await C.verifierAuRetour();
    expect(C.account.etat).toBe("ouvert");
  });
});
