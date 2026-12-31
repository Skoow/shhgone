// Le compte sur l'appareil (conception 2026-11-22-compte-passkey-design.md §3, §5, §17) contre
// un faux serveur en mémoire et un faux authentificateur (passkey.test-helper.ts) : connexion (enveloppes essayées une à une),
// repli par la clé locale ou la clé de récupération, réparation des enveloppes, passkeys,
// nouvelle clé, coffres, session gardée sur l'appareil (toujours, D42-65), déconnexion qui efface tout (clé locale comprise).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { b64u, unb64u } from "../engine/pure";
import { cleRecupDerivees, cleRecupLire, entreePrf } from "../engine/index";
import { clesDuCompte, ouvrirEnveloppesPrf, ouvrirRecup } from "./keys";
import { ouvrir, priveDeJson } from "./vaults";
import { priveEnJson, sceller } from "./vaults.test-helper";
import { accountFlag } from "../app/account-flag.svelte";
import { configurerNavigateur } from "./webauthn";
import { compteDeLApp, ecrireParLApp, FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";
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
  const cle = await compteDeLApp(srv, pseudo);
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
    expect(gardes()).not.toContain("cle");
    recharger();
    await C.restaurer();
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
    // pas d'alerte « Ta clé de récupération a servi ».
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
    expect([...idb.raw().keys()]).toEqual(["shhdrop-compte"]);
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
    expect(C.account.sessionFermee).toBe("session");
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
    expect([...srv.sessions.values()].map((x) => x.parRecup)).toEqual([true]);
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

/** Requêtes vers `route` faites par le serveur, réponse perdue tant que `perdre()` ; avant : coupure à l'aller. */
function coupure(route: string, perdre: () => boolean, avant = false) {
  C.configurerCompte({
    net: {
      origin: "https://shh.test",
      fetch: (async (u: string, i: RequestInit) => {
        const coupe = u.endsWith(route) && perdre();
        if (coupe && avant) throw new TypeError("coupure");
        const r = await srv.fetch(u, i);
        if (coupe) throw new TypeError("coupure");
        return r;
      }) as never,
    },
  });
}

describe("nouvelle clé dont la réponse se perd", () => {
  it("renvoyée une fois d'elle-même, telle quelle : enregistrée", async () => {
    await inscription();
    let n = 0;
    coupure("recovery/renew", () => ++n === 1);
    await C.preparerNouvelleCle();
    await C.enregistrerNouvelleCle();
    const envois = srv.requetes.filter((r) => r.path.endsWith("recovery/renew"));
    expect(envois).toHaveLength(2);
    expect(envois[1]!.brut).toBe(envois[0]!.brut);
    expect(C.account.cleIncertaine).toBe(false);
  });

  it("toujours perdue : on ne sait pas, dit ; le nouvel essai finit", async () => {
    await inscription();
    let coupe = true;
    coupure("recovery/renew", () => coupe);
    const neuve = await C.preparerNouvelleCle();
    await expect(C.enregistrerNouvelleCle()).rejects.toThrow("reseau");
    expect(C.account.cleIncertaine).toBe(true);
    coupe = false;
    await C.enregistrerNouvelleCle();
    expect(C.account.cleIncertaine).toBe(false);
    expect(await C.verifierCle(neuve)).toBe(true);
  });

  it("refus clair du serveur : pas renvoyée, l'ancienne sert toujours", async () => {
    const ancienne = await inscription();
    srv.vieillir();
    await C.preparerNouvelleCle();
    await expect(C.enregistrerNouvelleCle()).rejects.toMatchObject({ code: "recent" });
    expect(srv.requetes.filter((r) => r.path.endsWith("recovery/renew"))).toHaveLength(1);
    expect(C.account.cleIncertaine).toBe(false);
    expect(await C.verifierCle(ancienne)).toBe(true);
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

  it("ajout refusé après la création (preuve trop vieille) : la passkey neuve est signalée, rien ne reste en cours", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "creation" }));
    await C.preparerAjout();
    srv.vieillir();
    await expect(C.ajouterPasskey("Clé")).rejects.toMatchObject({ code: "recent" });
    expect(signalees).toEqual([{ rpId: "shh.test", credentialId: b64u(auth.passkeys[0]!.id) }]);
    await C.abandonnerAjout();
    expect(signalees).toHaveLength(1);
  });

  it("ajout dont la réponse se perd : la liste relue dit s'il est fait ; illisible ou absente, l'erreur, rien de signalé", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "creation" }));
    coupure("passkeys/finish", () => true);
    await C.preparerAjout();
    expect(await C.ajouterPasskey("Clé")).toBe("ajoutee");
    expect(compte().passkeys).toHaveLength(2);
    brancher(new FauxAuthentificateur({ prf: "creation" }));
    coupure("passkeys/finish", () => true, true);
    await C.preparerAjout();
    await expect(C.ajouterPasskey("Clé")).rejects.toThrow("reseau");
    expect(compte().passkeys).toHaveLength(2);
    expect(signalees).toEqual([]);
  });

  it("deuxième geste, réponse et liste perdues : le nouvel essai trouve la passkey au compte", async () => {
    await inscription();
    brancher(new FauxAuthentificateur({ prf: "annonce" }));
    let coupe = false;
    coupure("", () => coupe);
    await C.preparerAjout();
    expect(await C.ajouterPasskey("Clé")).toBe("second");
    coupe = true;
    await expect(C.deuxiemeGesteAjout()).rejects.toThrow("reseau");
    coupe = false;
    expect(await C.deuxiemeGesteAjout()).toBe(true);
    expect(compte().passkeys).toHaveLength(2);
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
    expect(gardes()).not.toContain("cle");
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
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    expect(await C.ouvrirAvecCle(cle, P)).toBe("sans_prf");
    expect(C.account.etat).toBe("ouvert");
    rienDePrf();
  });

  it("connexion : « hybride » sur ordinateur, rien par défaut", async () => {
    await inscription();
    for (const [p, h] of [["hybride", ["hybrid"]], ["defaut", undefined]] as const) {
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

describe("état", () => {
  it("etatCompte : GET /api/account avec la session ; sans session, erreur", async () => {
    await expect(C.etatCompte()).rejects.toThrow("aucune_session");
    await inscription();
    await C.etatCompte();
    expect(C.account.infos).toMatchObject({ creeLe: "2026-11-14", genProfil: 1 });
    expect(srv.requetes.at(-1)!.headers["X-Shh-Session"]).toBeTruthy();
  });
});

describe("coffres", () => {
  it("profil changé par l'app : l'état le dit, le coffre est relu une fois ; retour en arrière du serveur refusé", async () => {
    await inscription();
    const c = compte();
    const ancien = c.coffres.profil;
    await ecrireParLApp(c, { pseudo: "Zoe", telephone: { marque: "Google", modele: "Pixel 9" } });
    const lectures = () => srv.requetes.filter((r) => r.path.endsWith("vault/profile")).length;
    const n = lectures();
    await C.etatCompte();
    await C.etatCompte();
    expect(lectures()).toBe(n + 1);
    expect(C.account.profil?.pseudo).toBe("Zoe");
    expect(C.account.telephone).toMatchObject({ marque: "Google", modele: "Pixel 9", systeme: null });
    c.coffres.profil = ancien;
    await expect(C.etatCompte()).rejects.toThrow("coffre_recule");
    expect(C.account.erreur).toBe("coffre_recule");
    expect(C.account.profil?.pseudo).toBe("Zoe");
  });

  it("le site n'écrit jamais le coffre de profil ni le nom de compte", async () => {
    const cle = await inscription();
    await C.verifierCle(cle);
    await C.confirmerParPasskey();
    await C.preparerNouvelleCle();
    await C.enregistrerNouvelleCle();
    await C.seDeconnecter();
    await C.ouvrirAvecCle(cle, P).catch(() => undefined);
    expect(srv.requetes.filter((r) => r.method === "PUT" || r.path.includes("username"))).toEqual([]);
  });

  // Campagne d'essais du 6 décembre (COMPTE-1 et 2 ; décision du propriétaire n° 12) : une écriture
  // faite pendant la session, puis l'ancien coffre servi au rechargement (session gardée) : refusé,
  // rien d'ouvert ni d'écrit, l'erreur dédiée ; le bon coffre revenu, la session rouvre.
  it("session gardée : un coffre plus ancien servi au rechargement est refusé, rien n'est écrit", async () => {
    await inscription();
    const c = compte();
    const ancien = c.coffres.profil;
    await ecrireParLApp(c, { langue: "en" });
    await C.etatCompte();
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
    await ecrireParLApp(c, { langue: "en" });
    await C.etatCompte();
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

  it("session fermée par le serveur (401), puis reconnexion : un coffre plus ancien est encore refusé (D42-43)", async () => {
    await inscription();
    const c = compte();
    const ancien = { ...c.coffres.profil };
    await ecrireParLApp(c, { langue: "en" });
    await C.etatCompte();
    srv.sessions.clear();
    await expect(C.etatCompte()).rejects.toMatchObject({ status: 401 });
    c.coffres.profil = ancien;
    await expect(C.seConnecter("defaut", P)).rejects.toThrow("coffre_recule");
  });

  it("retour sur l'onglet : nom de compte changé dans l'app affiché ici", async () => {
    await inscription();
    await ecrireParLApp(compte(), { pseudo: "Zoe" });
    await C.verifierAuRetour();
    expect(C.account.profil?.pseudo).toBe("Zoe");
  });
});

// 30 décembre 2026 : « Ton téléphone ». Le site n'a ni clé d'appareil ni coffre privé.
describe("téléphone", () => {
  it("connecté, code, déconnexion : session récente exigée par le serveur ; les requêtes exactes", async () => {
    const cle = await inscription();
    srv.reglages.telephone = { depuis: "2026-10", passkey: "AQ" };
    await C.etatCompte();
    expect(C.account.infos?.telephone).toEqual({ depuis: "2026-10", passkey: "AQ" });
    srv.vieillir();
    await expect(C.codeTelephone()).rejects.toMatchObject({ code: "recent" });
    await expect(C.fermerTelephone(false)).rejects.toMatchObject({ code: "recent" });
    await C.confirmerParPasskey();
    expect(await C.codeTelephone()).toBe("01234567");
    await expect(C.fermerTelephone(true)).rejects.toMatchObject({ code: "derniere" });
    await C.confirmerParCle(cle);
    await C.fermerTelephone(true);
    expect(srv.requetes.at(-1)!.body).toEqual({ passkey: true });
    await C.etatCompte();
    expect(C.account.infos?.telephone).toBeNull();
    expect(C.account.etat).toBe("ouvert");
  });

  it("geste grave (D42-225) : demandé, vu par l'état, annulé ; une autre demande refusée ; clé prouvée : A_r seulement", async () => {
    const cle = await inscription();
    expect(await C.demander("telephone")).toBe(true); // aucun téléphone à prévenir
    srv.reglages.attend = true;
    await expect(C.fermerTelephone(false)).rejects.toMatchObject({ code: "attente" });
    expect(await C.preparerAjout()).toBe("attente");
    expect(await C.demander("telephone")).toBe(false);
    expect(C.account.demande).toEqual({ geste: "telephone", fin: 1_798_000_020, accord: false, passkey: "" });
    await expect(C.demander("cle")).rejects.toMatchObject({ code: "demande" });
    await C.annulerDemande();
    expect(C.account.demande).toBeNull();
    srv.reglages.demande = { geste: "code", fin: 1_798_000_020, accord: true, passkey: "" };
    await C.etatCompte();
    expect(C.account.demande?.accord).toBe(true);
    expect(await C.demander("code")).toBe(true);
    srv.vieillir();
    expect(C.cleProuvee()).toBe(false);
    await expect(C.confirmerParCle(cle.slice(0, 8))).rejects.toThrow("cle_recup_longueur");
    await C.confirmerParCle(cle);
    expect(C.cleProuvee()).toBe(true);
    const { path, body, brut } = srv.requetes.at(-1)!;
    expect([path, Object.keys(body)]).toEqual(["/api/account/reauth/key", ["a_r"]]);
    expect(brut).not.toContain(cle);
    await C.codeTelephone(); // de nouveau récente
    await C.seDeconnecter();
    expect(C.account.demande).toBeNull();
  });

  it("le coffre privé n'est lu à aucune ouverture ; aucune clé d'appareil envoyée ni gardée", async () => {
    const cle = await inscription();
    recharger();
    await C.restaurer();
    await C.verifierAuRetour();
    await C.seDeconnecter();
    await C.ouvrirAvecCle(cle, P);
    expect(srv.requetes.some((r) => r.path.endsWith("vault/private") || r.brut.includes("appareil"))).toBe(false);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-compte"]);
  });
});

describe("session et déconnexion", () => {
  it("session toujours gardée (D42-65) : restaurer après un rechargement rouvre le compte sans geste", async () => {
    await inscription("Lea");
    expect([...idb.raw().keys()]).toEqual(["shhdrop-compte"]);
    recharger();
    expect(C.account.etat).toBe("absent");
    const n = srv.requetes.length;
    await C.restaurer();
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.profil?.pseudo).toBe("Lea");
    expect(srv.requetes.slice(n).some((r) => r.path.includes("signin"))).toBe(false);
    expect((await C.listePasskeys())[0]!.courante).toBe(true);
  });

  it("restaurer avec une session échue : session effacée, seuls restent les gen vus ; état absent", async () => {
    await inscription("Lea");
    srv.sessions.clear();
    recharger();
    await C.restaurer();
    expect(C.account.etat).toBe("absent");
    expect(gardes()).toEqual(["gens"]);
    // COMPTE-7 (6 décembre) : la page de connexion le dira ; remis à faux à l'ouverture suivante.
    expect(C.account.sessionFermee).toBe("session");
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
    expect([...idb.raw().keys()]).toEqual([]);
    expect(C.account.etat).toBe("absent");
    expect(C.account.profil).toBeUndefined();
    expect(kLues[0]!.every((x) => x === 0)).toBe(true);
  });

  it("aucune requête hors de /api/account/* ; jeton seulement en X-Shh-Session", async () => {
    await inscription("Lea");
    await C.etatCompte();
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

  it("« Vérifier ma clé » : la bonne est juste ; celle d'un autre compte, bien formée, est refusée", async () => {
    const autre = await inscription("Zoe");
    await C.seDeconnecter();
    const cle = await inscription("Lea");
    expect(await C.verifierCle(autre)).toBe(false);
    expect(await C.verifierCle(cle)).toBe(true);
  });

  it("suppression : après un geste de passkey, le serveur efface le compte ; passkeys signalées ; l'écran de fin reste", async () => {
    await inscription("Lea");
    srv.vieillir();
    await C.confirmerParPasskey();
    expect(C.gesteRecent()).toBe(true);
    await C.supprimerTout();
    expect(srv.comptes.size).toBe(0);
    expect(C.account.supprime).toBe(true);
    expect([...idb.raw().keys()]).toEqual([]);
    expect(signalees.map((s) => s.credentialId)).toEqual([b64u(auth.passkeys[0]!.id)]);
  });

  it("compte sans passkey : la seule se retire avec la clé, puis le compte se supprime avec elle", async () => {
    const cle = await inscription("Lea");
    const [p] = await C.listePasskeys();
    await expect(C.retirerPasskey(p!.id)).rejects.toMatchObject({ code: "derniere" });
    await C.confirmerParCle(cle);
    await C.retirerPasskey(p!.id);
    expect(C.account.passkeyIci).toBe(false);
    expect(await C.listePasskeys()).toEqual([]);
    expect(C.account.passkeys).toEqual([]);
    await C.supprimerTout();
    expect(C.account.supprime).toBe(true);
  });

  it("session fermée par le téléphone : demande refusée, ou compte supprimé ; dit ; rien ne reste que les gen vus, tant que le compte existe", async () => {
    for (const raison of ["refus", "supprime"] as const) {
      await inscription(raison);
      srv.fermer(raison);
      await expect(C.etatCompte()).rejects.toMatchObject({ code: raison });
      expect(C.account.sessionFermee).toBe(raison);
      expect(gardes()).toEqual(raison === "refus" ? ["gens"] : []);
    }
  });

  it("suppression dont la réponse se perd : le premier 401 suivant la finit (données de l'appareil effacées, passkeys signalées, autres onglets prévenus)", async () => {
    await inscription("Lea");
    await C.confirmerParPasskey();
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
      await C.verifierAuRetour();
      expect(C.account.supprime).toBe(true);
      expect(C.account.sessionFermee).toBe(false);
      expect(signalees.map((s) => s.credentialId)).toEqual([b64u(auth.passkeys[0]!.id)]);
      expect(gardes()).toEqual([]);
      await vi.waitFor(() => expect(vus).toEqual(["deconnexion"]));
    } finally {
      espion.close();
    }
  });

  it("suppression jamais arrivée au serveur : une session échue ensuite n'est pas un compte supprimé", async () => {
    await inscription("Lea");
    await C.confirmerParPasskey();
    coupure("/account/delete", () => true, true);
    await expect(C.supprimerTout()).rejects.toThrow("reseau");
    srv.sessions.clear();
    await C.verifierAuRetour();
    expect(C.account.supprime).toBe(false);
    expect(C.account.sessionFermee).toBe("session");
    expect(signalees).toEqual([]);
  });

  it("suppression ratée puis une requête réussie : oubliée", async () => {
    await inscription("Lea");
    await C.confirmerParPasskey();
    coupure("/account/delete", () => true, true);
    await expect(C.supprimerTout()).rejects.toThrow("reseau");
    await C.etatCompte();
    srv.fermer("supprime"); // supprimé depuis l'app
    await C.verifierAuRetour();
    expect(C.account.supprime).toBe(false);
    expect(C.account.sessionFermee).toBe("supprime");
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
      expect([...idb.raw().keys()]).toEqual([]);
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
  it("ordinateur : connexion « hybride » : rien de gardé ni d'envoyé", async () => {
    await inscription();
    expect(gardes()).not.toContain("parcours");
    recharger();
    expect(await C.seConnecter("hybride", P)).toBe("ouvert");
    expect(gardes().sort()).toEqual(["gens", "session"]);
    expect(srv.requetes.map((r) => r.brut).join("\n")).not.toMatch(/parcours|hybride/);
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
