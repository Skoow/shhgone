// Le compte sur l'appareil (conception 2026-11-22-compte-passkey-design.md §3, §5, §17) contre
// un faux serveur en mémoire et un faux authentificateur (passkey.test-helper.ts) : inscription
// (PRF à la création, deuxième geste, sans PRF), connexion (enveloppes essayées une à une),
// repli par la clé locale ou la clé de récupération, réparation des enveloppes, passkeys,
// nouvelle clé, coffres, session gardée sur l'appareil (toujours, D42-65), déconnexion qui efface tout (clé locale comprise).
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { b64u, unb64u } from "../engine/pure";
import { cleRecupDerivees, cleRecupLire, entreePrf } from "../engine/index";
import { clesDuCompte, ouvrirEnveloppesPrf, ouvrirRecup } from "./keys";
import { ouvrir, priveDeJson, priveEnJson, priveVide, profilDeJson, profilEnJson, REGLAGES_DEFAUT, sceller } from "./vaults";
import { accountFlag } from "../app/account-flag.svelte";
import { lienPasskey, ouvrirEtiquette } from "./device";
import { configurerNavigateur } from "./webauthn";
import { FauxAuthentificateur, fauxServeur } from "./passkey.test-helper";
import * as C from "./session.svelte";
import { garder, garderEtat, lirePasses, nouvelId, tirerPass, type PassGarde } from "../paiement/pass";
import { passEnEntree } from "./pass";
import { effacer as effacerCompteAppareil } from "./persist";
import { loadOpenGrant, saveOpenGrant } from "../session/open-grant";
import { effacerTracesAppareil } from "../storage/appareil";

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
// Retours et preuves de salon (bases globales du navigateur) : leur effacement est observé ici.
vi.mock("../storage/appareil", async (orig) => ({ ...(await orig<typeof import("../storage/appareil")>()), effacerTracesAppareil: vi.fn(async () => undefined) }));
import { formulesDisponibles } from "../paiement/jetons";
import { memoryBackend } from "../storage/idb";
import { configurerPartages, garderPartage, memoriserRecu, retirerPartage, tousLesPartages } from "../storage/partages.svelte";

const PREUVE = { altcha: "preuve", hp: "", shown_at: "t" };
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
/** Tableaux de 32 octets tirés par crypto.getRandomValues côté appareil (K_compte). */
let tires: Uint8Array[];

function brancher(a: FauxAuthentificateur) {
  auth = a;
  configurerNavigateur(() => a.navigateur(signalees));
}

beforeEach(() => {
  srv = fauxServeur();
  idb = fakeIndexedDB();
  tires = [];
  kLues.length = 0;
  signalees = [];
  const real = crypto.getRandomValues.bind(crypto);
  vi.spyOn(crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView | null>(a: T): T => {
    const out = real(a as never) as T;
    if (a instanceof Uint8Array && a.length === 32) tires.push(a);
    return out;
  });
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

/** Inscription complète ; rend la clé de récupération affichée. */
async function inscription(pseudo = "Lea"): Promise<string> {
  await C.preparerInscription(PREUVE);
  const r = await C.creerPasskey(pseudo, "fr");
  if (r === "second") await C.deuxiemeGeste();
  const cle = C.cleAffichee();
  await C.terminerInscription();
  return cle;
}
const compte = () => [...srv.comptes.values()][0]!;
/** Enregistrements de `shhdrop-compte` (identifiants seulement, hors clé de chiffrement de la base). */
const gardes = () => [...(idb.raw().get("shhdrop-compte")?.values() ?? [])].flatMap((m) => [...m.keys()]).filter((k) => ["session", "cle", "parcours", "gens"].includes(k as string));
const sha = (b: Uint8Array) => new Uint8Array(createHash("sha256").update(b).digest()) as Bytes;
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

describe("inscription par passkey", () => {
  it("PRF à la création : enveloppe, Env_r et v_r justes ; le profil s'ouvre par K_compte ; rien de PRF ni de la clé ne part", async () => {
    const texte = await inscription();
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.profil?.pseudo).toBe("Lea");
    expect(C.account.cleLocale).toBe(false);
    expect(texte).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    // Le pseudo est dans la feuille du système (Q6) ; au serveur ne partent que p_canon et, pour
    // le blocage du pseudo exact d'un banni (D42-61), le pseudo exact dans le champ `pseudo`.
    expect(auth.creations[0]!.user.name).toBe("Lea");
    const fin = srv.requetes.find((r) => r.path.endsWith("signup/finish"))!;
    expect(fin.body.p_canon).toBe("lea");
    expect(fin.body.pseudo).toBe("lea") // seule forme envoyée : en minuscules;
    const lisibles = JSON.stringify(srv.requetes.map((r) => r.body), (k, v) => (k === "pseudo" || (typeof v === "string" && /^[A-Za-z0-9_-]{40,}$/.test(v)) ? "" : v));
    expect(lisibles).not.toContain("Lea");
    // Entrée PRF : E_prf du moteur, pas celle (fausse) des options du serveur.
    expect(b64u(auth.entrees[0]!)).toBe(b64u(await entreePrf()));
    expect(b64u(auth.entrees[0]!)).not.toBe(srv.FAUSSE_ENTREE);
    rienDePrf();
    // La clé de récupération et K_compte ne partent pas : seuls v_r et Env_r.
    const r = await cleRecupLire(texte);
    const d = await cleRecupDerivees(r);
    const c = compte();
    expect(c.vR).toBe(b64u(sha(d.aR)));
    const tout = srv.requetes.map((x) => x.brut).join("\n");
    for (const x of [texte, texte.replaceAll("-", ""), b64u(r), b64u(d.aR), b64u(d.kekR)]) expect(tout).not.toContain(x);
    const k = await ouvrirRecup(d.kekR, c.h, unb64u(c.envR));
    expect(tout).not.toContain(b64u(k));
    // L'enveloppe PRF s'ouvre avec la sortie de la passkey.
    const p = auth.passkeys[0]!;
    const kPrf = await ouvrirEnveloppesPrf(auth.sortie(p, await entreePrf())!, c.h, p.id, c.passkeys[0]!.envs.map(unb64u));
    expect(kPrf).toEqual(k);
    const cles = await clesDuCompte(k);
    expect(profilDeJson(await ouvrir("profil", cles.profil, c.h, c.coffres.profil.blob, 1)).pseudo).toBe("Lea");
    expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 1)).salons).toEqual([]);
    expect(await ouvrirEtiquette(cles.etiquette, c.h, lienPasskey(p.id), unb64u(c.passkeys[0]!.etiquette))).toBe("Firefox · Linux"); // lié à sa passkey (CETQ2)
    // Session toujours gardée (D42-65), chiffrée ; la passkey ouvre les données : aucune clé
    // locale ; les plus grands gen vus (D42-43).
    expect(gardes().sort()).toEqual(["gens", "session"]);
    // Chaque ouverture de session est demandée persistante au serveur.
    expect((srv.requetes.find((r) => r.path.endsWith("signup/finish"))!.body as { persistante: boolean }).persistante).toBe(true);
  });

  it("PRF seulement annoncé : deuxième geste, l'enveloppe est faite", async () => {
    brancher(new FauxAuthentificateur({ prf: "annonce" }));
    await C.preparerInscription(PREUVE);
    expect(await C.creerPasskey("Lea", "fr")).toBe("second");
    auth.o.prf = "creation";
    expect(await C.deuxiemeGeste()).toBe(true);
    await C.terminerInscription();
    expect(compte().passkeys[0]!.envs).toHaveLength(1);
    expect(C.account.cleLocale).toBe(false);
    rienDePrf();
  });

  it("passkey sans PRF : aucune enveloppe ; K_compte gardée sur l'appareil, dit à l'écran ; effacée à la déconnexion", async () => {
    brancher(new FauxAuthentificateur({ prf: "absent" }));
    await inscription();
    expect(compte().passkeys[0]!.envs).toEqual([]);
    expect((srv.requetes.find((r) => r.path.endsWith("signup/finish"))!.body as { env: string }).env).toBe("");
    expect(C.account.cleLocale).toBe(true);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil", "shhdrop-compte"]);
    // Rechargement : la passkey connecte, la clé locale ouvre les données, sans clé de récupération.
    recharger();
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(C.account.cleLocale).toBe(true);
    // Déconnexion : clé locale effacée ; la connexion suivante demande la clé de récupération.
    // Retours et preuves de salon partent aussi (audit du 5 décembre).
    vi.mocked(effacerTracesAppareil).mockClear();
    await C.seDeconnecter();
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    expect(effacerTracesAppareil).toHaveBeenCalledTimes(1);
    expect(await C.seConnecter("defaut", P)).toBe("cle_requise");
    expect(C.cleRequise()).toBe(true);
  });

  it("annulation de la feuille : « annule », rien n'est créé ni envoyé", async () => {
    await C.preparerInscription(PREUVE);
    auth.o.annuler = true;
    await expect(C.creerPasskey("Lea", "fr")).rejects.toThrow("annule");
    expect(srv.requetes.some((r) => r.path.endsWith("signup/finish"))).toBe(false);
  });

  it("aucune requête entre le geste et navigator.credentials.create (cérémonie chargée d'avance)", async () => {
    await C.preparerInscription(PREUVE);
    const n = srv.requetes.length;
    await C.creerPasskey("Lea", "fr");
    expect(srv.requetes.length).toBe(n);
    expect(C.inscriptionPrete()).toBe(true);
  });

  it("pseudo invalide ou réservé : refus avant le navigateur", async () => {
    await C.preparerInscription(PREUVE);
    for (const [p, e] of [["a", "pseudo_longueur"], ["Admin", "pseudo_reserve"]] as const) await expect(C.creerPasskey(p, "fr"), p).rejects.toThrow(e);
    expect(auth.creations).toEqual([]);
  });

  it("abandon après la création : le gestionnaire est prié d'oublier la passkey", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    expect(await C.abandonnerInscription()).toBe(true);
    expect(signalees).toEqual([{ rpId: "shh.test", credentialId: b64u(auth.passkeys[0]!.id) }]);
    await expect(C.terminerInscription()).rejects.toThrow("aucune_etape");
  });

  it("pseudoLibre : pendant l'inscription par l'étape, ensuite par la session ; réservé : jamais libre, sans requête", async () => {
    await C.preparerInscription(PREUVE);
    expect(await C.pseudoLibre("Lea")).toBe(true);
    const n = srv.requetes.length;
    expect(await C.pseudoLibre("Support")).toBe(false);
    expect(srv.requetes.length).toBe(n);
    await C.creerPasskey("Lea", "fr");
    await C.terminerInscription();
    expect(await C.pseudoLibre("LEA")).toBe(false);
    const last = srv.requetes.at(-1)!;
    expect(last.headers["X-Shh-Session"]).toBeTruthy();
    expect(last.body).toEqual({ p_canon: "lea", pseudo: "lea" });
  });
});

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

// Décision du propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons
// (conception du compte §5.7). Cérémonie de réauthentification existante, chargée avant le geste ;
// entrée PRF = sel propre à la liste, jamais E_prf ; sortie PRF jamais envoyée ; rien de nouveau
// au serveur.
describe("confirmation de la liste de Salons", () => {
  it("cérémonie chargée avant le geste ; au geste, seulement reauth/finish ; entrée PRF = sel de la liste ; sortie rendue, jamais envoyée", async () => {
    await inscription();
    expect(C.confirmationSalonsPrete()).toBe(false);
    await C.preparerConfirmationSalons();
    expect(srv.requetes.at(-1)!.path).toBe("/api/account/reauth/begin");
    expect(C.confirmationSalonsPrete()).toBe(true);
    const sel = new Uint8Array(32).fill(0x5a) as Bytes;
    const n = srv.requetes.length;
    const avant = auth.entrees.length;
    const r = await C.confirmerSalons(sel);
    // Une seule requête, après la cérémonie : reauth/finish.
    expect(srv.requetes.slice(n).map((q) => q.path)).toEqual(["/api/account/reauth/finish"]);
    expect(auth.entrees.slice(avant)).toEqual([sel]);
    expect(b64u(auth.entrees[avant]!)).not.toBe(b64u(await entreePrf()));
    expect(r.prf).not.toBeNull();
    expect(r.prf!.length).toBe(32);
    expect(b64u(r.credId)).toBe(compte().passkeys[0]!.credId);
    rienDePrf();
    expect(JSON.stringify(srv.requetes)).not.toContain(b64u(sel));
    // La cérémonie chargée ne sert qu'une fois.
    expect(C.confirmationSalonsPrete()).toBe(false);
    await expect(C.confirmerSalons(sel)).rejects.toThrow("pas_prete");
  });

  it("but « salons » : la confirmation n'ouvre pas les actions sensibles du compte (session non récente, passkey non liée)", async () => {
    await inscription();
    srv.vieillir();
    await C.preparerConfirmationSalons();
    expect(srv.requetes.at(-1)!.body).toEqual({ but: "salons" });
    await C.confirmerSalons(new Uint8Array(32) as Bytes);
    expect(srv.requetes.at(-1)!.body.but).toBe("salons");
    expect([...srv.sessions.values()].every((x) => !x.recente)).toBe(true);
    expect(await C.preparerAjout()).toBe("recent");
    // La réauthentification du compte, elle, a le but « compte » et rend la session récente.
    await C.preparerReauth();
    expect(srv.requetes.at(-1)!.body).toEqual({ but: "compte" });
    await C.confirmerParPasskey();
    expect(srv.requetes.some((q) => q.path === "/api/account/reauth/finish" && q.body.but === "compte")).toBe(true);
    expect(await C.preparerAjout()).toBe("pret");
  });

  it("passkey sans PRF : l'assertion est vérifiée par le serveur, sortie nulle ; cérémonie annulée : refusée", async () => {
    brancher(new FauxAuthentificateur({ prf: "absent" }));
    await inscription();
    await C.preparerConfirmationSalons();
    const r = await C.confirmerSalons(new Uint8Array(32) as Bytes);
    expect(r.prf).toBeNull();
    await C.preparerConfirmationSalons();
    auth.o.annuler = true;
    await expect(C.confirmerSalons(new Uint8Array(32) as Bytes)).rejects.toThrow("annule");
  });
});

// Décision du 25 novembre (conception §18) : sur ordinateur, la passkey est demandée au téléphone
// (QR du navigateur, indice « hybrid ») ; « Ajouter mon téléphone » est l'ajout de passkey standard.
describe("parcours téléphone (QR) sur ordinateur", () => {
  const indices = (o: { hints?: string[] } | undefined) => o?.hints;

  it("création « hybride » : indice hybrid et cross-platform ; la passkey est dite sur le téléphone ; rien du parcours ni de la sortie PRF au serveur", async () => {
    brancher(new FauxAuthentificateur({ prf: "creation", attachement: "cross-platform" }));
    await C.preparerInscription(PREUVE);
    expect(await C.creerPasskey("Lea", "fr", "hybride")).toBe("cle");
    const o = auth.creations[0]!;
    expect(indices(o as never)).toEqual(["hybrid"]);
    expect(o.authenticatorSelection?.authenticatorAttachment).toBe("cross-platform");
    expect(C.passkeyCreee()).toBe("telephone");
    await C.terminerInscription();
    expect(compte().passkeys[0]!.envs).toHaveLength(1);
    const tout = srv.requetes.map((r) => r.brut).join("\n");
    expect(tout).not.toMatch(/hybrid|cross-platform|authenticatorAttachment|hints/);
    rienDePrf();
  });

  it("création par défaut (téléphone ou tablette) : options inchangées, sans indice ni attachement", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    expect(indices(auth.creations[0] as never)).toBeUndefined();
    expect(auth.creations[0]!.authenticatorSelection?.authenticatorAttachment).toBeUndefined();
    expect(C.passkeyCreee()).toBe("ici");
  });

  it("le navigateur prime sur le parcours demandé (choix fait dans sa feuille)", async () => {
    brancher(new FauxAuthentificateur({ prf: "creation", attachement: "platform" }));
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr", "hybride");
    expect(C.passkeyCreee()).toBe("ici");
  });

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

  it("PRF annoncé seulement : le deuxième geste garde l'indice hybrid", async () => {
    brancher(new FauxAuthentificateur({ prf: "annonce", attachement: "cross-platform" }));
    await C.preparerInscription(PREUVE);
    expect(await C.creerPasskey("Lea", "fr", "hybride")).toBe("second");
    await C.deuxiemeGeste();
    expect(indices(auth.assertions.at(-1) as never)).toEqual(["hybrid"]);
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

describe("pseudo d'un invité du salon", () => {
  it("sans session ni salon : pris par un compte → non ; réservé → non sans requête ; libre → oui ; le sien → oui", async () => {
    await inscription();
    await C.seDeconnecter();
    expect(await C.pseudoLibreSalon("LEA")).toBe(false);
    const r = srv.requetes.at(-1)!;
    expect(r.path).toBe("/api/account/username/available");
    expect(r.headers["X-Shh-Session"]).toBeUndefined();
    expect(r.body).toEqual({ p_canon: "lea", pseudo: "lea" });
    for (const p of ["Lea", "lEA", "LeA"]) expect(await C.pseudoLibreSalon(p), p).toBe(false);
    const n = srv.requetes.length;
    expect(await C.pseudoLibreSalon("Admin")).toBe(false);
    expect(srv.requetes.length).toBe(n);
    expect(await C.pseudoLibreSalon("Leo")).toBe(true);
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    const m = srv.requetes.length;
    expect(await C.pseudoLibreSalon("LEA")).toBe(true);
    expect(srv.requetes.length).toBe(m);
  });

  it("serveur sans comptes (404) : libre ; limite (429) et réseau : erreur", async () => {
    const net = (f: typeof fetch) => C.configurerCompte({ net: { origin: "https://shh.test", fetch: f } });
    net((async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 })) as unknown as typeof fetch);
    expect(await C.pseudoLibreSalon("Leo")).toBe(true);
    net((async () => new Response(JSON.stringify({ error: "limit" }), { status: 429 })) as unknown as typeof fetch);
    await expect(C.pseudoLibreSalon("Leo")).rejects.toMatchObject({ status: 429 });
    net((async () => {
      throw new TypeError("hors ligne");
    }) as unknown as typeof fetch);
    await expect(C.pseudoLibreSalon("Leo")).rejects.toThrow("reseau");
  });

  it("pseudo pris comme invité : retenu en mémoire seulement (aucun stockage du navigateur), oublié à la déconnexion", async () => {
    // Stockage factice (indépendant de --experimental-webstorage de Node) : rien n'y est écrit.
    const ecrits: string[] = [];
    const stockage = { setItem: (k: string, v: string) => void ecrits.push(k, v), getItem: () => null, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 };
    vi.stubGlobal("localStorage", stockage);
    vi.stubGlobal("sessionStorage", stockage);
    try {
      C.retenirPseudoInvite("Lucas");
      expect(C.pseudoInviteRetenu()).toBe("Lucas");
      expect(ecrits).toEqual([]);
      await C.seDeconnecter();
      expect(C.pseudoInviteRetenu()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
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
    expect(await C.etatCompte()).toMatchObject({ salonsActifs: 0 });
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

  // Partages (spec §33, D42-30) : fusion de l'appareil et du coffre privé à l'ouverture ;
  // `recus` et `rejoints` (plus gardés) vidés ; ajout ou retrait ici : écriture différée ;
  // déconnexion : les entrées venues du compte quittent l'appareil, celles créées ici restent.
  // Rappel des 6 mois (28 novembre) : un compte créé maintenant porte le mois de la clé notée ; un
  // compte d'avant (coffre sans ce mois) le reçoit à l'ouverture (le compte à rebours part de là).
  it("rappel de la clé : mois noté à l'inscription ; compte d'avant : noté à l'ouverture", async () => {
    const texte = await inscription("Lea");
    const c = compte();
    const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
    const cles = await clesDuCompte(k);
    expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 1)).cleVerifiee).toBe(C.moisDe(Date.now()));
    expect(C.rappelCle()).toBe(false);
    c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, 2, priveEnJson(priveVide())), gen: 2 };
    recharger();
    await C.restaurer();
    await vi.waitFor(() => expect(c.coffres.prive.gen).toBe(3));
    expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 3)).cleVerifiee).toBe(C.moisDe(Date.now()));
  });

  it("Partages : fusion à l'ouverture, recus et rejoints vidés, pass gardé ; écriture différée ; déconnexion", async () => {
    // Sans compte d'abord (D42-73) : le partage vit dans l'onglet, puis passe dans le compte.
    configurerPartages(memoryBackend(), { mode: "onglet" });
    let planifie: (() => void) | null = null;
    C.configurerCompte({ planifier: (_ms, f) => ((planifie = f), () => (planifie = null)) });
    try {
      const texte = await inscription("Lea");
      const c = compte();
      const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
      const cles = await clesDuCompte(k);
      const ici = "https://shh.test/s#m" + "L".repeat(43);
      const ailleurs = "https://shh.test/s#m" + "G".repeat(43);
      const tard = Date.now() + 86_400_000;
      // Envoyé il y a plus de 12 min (PG-3, 6 décembre : plus récent, il passerait par l'écriture différée).
      await garderPartage({ sorte: "envoi", gestion: ici, creeLe: Date.now() - 13 * 60_000, echeance: tard, ouverturesMax: 1, taille: 5, elements: 1 });
      const ancien = { ...priveVide(), envois: [{ id: "E".repeat(22), cree: Date.now(), expire: tard, gestion: ailleurs, taille: 9, elements: 2, ouvertures_max: 3, libelle: "Devis" }], recus: [{ id: "r1" }], rejoints: [{ id: "j1" }], pass: [{ id: "p1", x: 1 }], cleVerifiee: C.moisDe(Date.now()) };
      c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, 2, priveEnJson(ancien)), gen: 2 };
      recharger();
      await C.restaurer();
      expect(C.account.etat).toBe("ouvert");
      expect(accountFlag.connected).toBe(true);
      expect(c.coffres.prive.gen).toBe(3);
      const relu = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 3));
      expect(relu.recus).toEqual([]);
      expect(relu.rejoints).toEqual([]);
      expect(relu.envois.map((v) => v.gestion).sort()).toEqual([ailleurs, ici].sort());
      expect(JSON.stringify(relu)).not.toMatch(/#[A-Za-z0-9_-]{43}"/); // aucun lien de partage
      expect(relu.pass).toEqual([{ id: "p1", x: 1 }]);
      const surAppareil = await tousLesPartages();
      expect(surAppareil.map((p) => [p.gestion, p.origine]).sort()).toEqual([[ailleurs, "compte"], [ici, "local"]].sort());
      expect(surAppareil.find((p) => p.origine === "compte")).toMatchObject({ nom: "Devis", taille: 9, elements: 2, ouverturesMax: 3 });
      // Ouverture suivante, rien de changé : aucune écriture.
      recharger();
      await C.restaurer();
      expect(c.coffres.prive.gen).toBe(3);
      // Retrait ici : différé (2 à 12 min), puis écrit.
      await retirerPartage(surAppareil.find((p) => p.gestion === ailleurs)!.id);
      expect(c.coffres.prive.gen).toBe(3);
      expect(planifie).not.toBeNull();
      planifie!();
      await vi.waitFor(() => expect(c.coffres.prive.gen).toBe(4));
      expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 4)).envois.map((v) => v.gestion)).toEqual([ici]);
      // Un partage envoyé juste avant de se déconnecter : son écriture différée part tout de suite
      // (l'appareil efface ensuite les listes du compte, D42-73).
      const dernier = "https://shh.test/s#m" + "D".repeat(43);
      await garderPartage({ sorte: "envoi", gestion: dernier, creeLe: Date.now(), echeance: tard, ouverturesMax: 1, taille: 5, elements: 1 });
      expect(c.coffres.prive.gen).toBe(4);
      // Déconnexion (D42-73) : rien du compte ne reste sur l'appareil, même les entrées créées ici
      // (elles sont dans le coffre et reviendront à la connexion).
      await C.seDeconnecter();
      expect(c.coffres.prive.gen).toBe(5);
      expect(priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, 5)).envois.map((v) => v.gestion).sort()).toEqual([dernier, ici].sort());
      expect(accountFlag.connected).toBe(false);
      expect(await tousLesPartages()).toEqual([]);
    } finally {
      configurerPartages(undefined);
      C.configurerCompte({ planifier: (ms, f) => {
        const t = setTimeout(f, ms);
        return () => clearTimeout(t);
      } });
    }
  });

  // Partages reçus (D42-75) : un reçu ouvert sur la page « /s » (écrit sur l'appareil, origine
  // « local ») entre dans le coffre par l'écriture DIFFÉRÉE à l'ouverture de session (jamais par
  // l'écriture immédiate) ; lien gardé, jamais de mot de passe ; déconnexion : effacé de l'appareil.
  it("Partages reçus : écrits dans le coffre par l'écriture différée, jamais tout de suite ; déconnexion", async () => {
    configurerPartages(memoryBackend(), { mode: "compte" });
    let planifie: (() => void) | null = null;
    C.configurerCompte({ planifier: (_ms, f) => ((planifie = f), () => (planifie = null)) });
    try {
      const texte = await inscription("Lea");
      const c = compte();
      const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
      const cles = await clesDuCompte(k);
      const gen0 = c.coffres.prive.gen;
      const lien = "https://shh.test/s#" + "R".repeat(43);
      await memoriserRecu({ lien, nom: "Photos", taille: 10, elements: 2, echeance: Date.now() + 3600_000, restantes: 1 });
      recharger();
      await C.restaurer();
      expect(C.account.etat).toBe("ouvert");
      expect(c.coffres.prive.gen).toBe(gen0); // rien d'écrit à l'ouverture
      expect(planifie).not.toBeNull();
      planifie!();
      await vi.waitFor(() => expect(c.coffres.prive.gen).toBe(gen0 + 1));
      const relu = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, gen0 + 1));
      expect(relu.recus).toEqual([expect.objectContaining({ f: 2, lien, libelle: "Photos", restantes: 1 })]);
      await C.seDeconnecter();
      expect(await tousLesPartages()).toEqual([]);
    } finally {
      configurerPartages(undefined);
      C.configurerCompte({ planifier: (ms, f) => {
        const t = setTimeout(f, ms);
        return () => clearTimeout(t);
      } });
    }
  });

  it("écriture différée en échec (réseau) : gardée et replanifiée, avant les modifications venues depuis", async () => {
    let planifie: (() => void) | null = null;
    let panne = false;
    C.configurerCompte({
      planifier: (_ms, f) => ((planifie = f), () => (planifie = null)),
      net: { origin: "https://shh.test", fetch: (async (u: string, i: RequestInit) => (panne ? Promise.reject(new TypeError("réseau")) : srv.fetch(u, i))) as never },
    });
    try {
      await inscription();
      const salon = (nom: string) => (p: import("./vaults").CoffrePrive) => ({ ...p, salons: [...p.salons.filter((x) => x.id !== "s"), { id: "s", nom }] });
      await C.ecrirePrive(salon("ancien"), { differe: true });
      panne = true;
      const premier = planifie!;
      premier();
      await vi.waitFor(() => expect(planifie !== null && planifie !== premier).toBe(true));
      await C.ecrirePrive(salon("nouveau"), { differe: true });
      // Une écriture immédiate en échec rend aussi ce qu'elle emportait.
      await expect(C.ecrirePrive((p) => p, { differe: false })).rejects.toThrow("reseau");
      panne = false;
      planifie!();
      await vi.waitFor(() => expect(C.account.prive!.salons).toEqual([{ id: "s", nom: "nouveau" }]));
    } finally {
      C.configurerCompte({
        planifier: (ms, f) => {
          const t = setTimeout(f, ms);
          return () => clearTimeout(t);
        },
      });
    }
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

  it("retour sur l'onglet (PG-9) : un envoi rangé par un autre appareil apparaît ; coffre relu une fois par minute au plus", async () => {
    configurerPartages(memoryBackend(), { mode: "compte" });
    let t = Date.now();
    C.configurerCompte({ maintenant: () => t });
    try {
      const texte = await inscription();
      const c = compte();
      const cles = await clesDuCompte(await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR)));
      const ranger = async (x: string) => {
        const v = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, c.coffres.prive.gen));
        const gen = c.coffres.prive.gen + 1;
        const gestion = "https://shh.test/s#m" + x.repeat(43);
        c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, gen, priveEnJson({ ...v, envois: [...v.envois, { id: x.repeat(22), cree: t, expire: t + 86_400_000, gestion, taille: 9, elements: 1, ouvertures_max: 1, libelle: "" }] })), gen };
      };
      const vus = async () => (await tousLesPartages()).length;
      t += 60_000;
      await ranger("A");
      await C.verifierAuRetour();
      expect(await vus()).toBe(1);
      await ranger("B");
      t += 59_999;
      await C.verifierAuRetour();
      expect(await vus()).toBe(1);
      t += 1;
      await C.verifierAuRetour();
      expect(await vus()).toBe(2);
    } finally {
      configurerPartages(undefined);
      C.configurerCompte({ maintenant: () => Date.now() });
    }
  });

  it("retour sur l'onglet : pseudo et verrou changés ailleurs affichés ici", async () => {
    let t = Date.now();
    C.configurerCompte({ maintenant: () => t });
    try {
      const texte = await inscription();
      const c = compte();
      const cles = await clesDuCompte(await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR)));
      const p = profilDeJson(await ouvrir("profil", cles.profil, c.h, c.coffres.profil.blob, c.coffres.profil.gen));
      const gen = c.coffres.profil.gen + 1;
      const verrou = { actif: true, delai: 0 } as const;
      c.coffres.profil = { blob: await sceller("profil", cles.profil, c.h, gen, profilEnJson({ ...p, pseudo: "Zoe", reglages: { ...p.reglages, verrou } })), gen };
      t += 600_000; // au-delà de la relecture du test d'avant
      await C.verifierAuRetour();
      expect(C.account.profil?.pseudo).toBe("Zoe");
      expect(C.account.verrou).toEqual(verrou);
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
    const fin = srv.requetes.find((r) => r.path.endsWith("signup/finish"))!;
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
    expect(app).toEqual([cle, cle]);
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
    expect(tires.length).toBeGreaterThanOrEqual(1);
    await C.seDeconnecter();
    expect(srv.sessions.size).toBe(0);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    expect(C.account.etat).toBe("absent");
    expect(C.account.profil).toBeUndefined();
    expect(tires.some((t) => t.every((x) => x === 0))).toBe(true);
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

  it("déconnexion dans un autre onglet : le partage ouvert ici est oublié", async () => {
    await inscription();
    const arret = C.ecouterAutresOnglets();
    const autre = new BroadcastChannel("shh-compte-onglets");
    try {
      saveOpenGrant({ v: 1, link: "l" + "A".repeat(43), grant: "B".repeat(54), last: Date.now() });
      expect(loadOpenGrant()).not.toBeNull();
      autre.postMessage("deconnexion");
      await vi.waitFor(() => expect(loadOpenGrant()).toBeNull());
    } finally {
      autre.close();
      arret();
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

  it("commanderOffre : la session du compte part avec la commande ; sans session, « compte » sans requête ; 401 : oubliée", async () => {
    const pass = new Uint8Array(32).fill(5) as Bytes;
    const d = { offre: "plus", jours: 30, moyen: "carte", renonciation: true } as const;
    expect(await C.commanderOffre(pass, d, PREUVE)).toEqual({ erreur: "compte" });
    await inscription();
    const [jeton] = srv.sessions.keys();
    const vues: RequestInit[] = [];
    C.configurerCompte({ net: { origin: "https://shh.test", fetch: (async (_u: string, i: RequestInit) => (vues.push(i), new Response(JSON.stringify({ error: "compte_requis" }), { status: 401 }))) as never } });
    expect(await C.commanderOffre(pass, d, PREUVE)).toEqual({ erreur: "compte" });
    expect(vues.map((i) => (i.headers as Record<string, string>)["X-Shh-Session"])).toEqual([jeton]);
    expect(C.account.etat).toBe("absent");
  });

  it("clé de la liste de Salons : gardée pour ce compte, rouverte après un rechargement, oubliée à la déconnexion", async () => {
    await inscription();
    const kl = new Uint8Array(32).fill(7);
    await C.garderCleListe(kl);
    recharger();
    expect(await C.rouvrirCleListe()).toBeNull();
    await C.restaurer();
    expect(await C.rouvrirCleListe()).toEqual(kl);
    await C.seDeconnecter();
    await C.seConnecter("defaut", P);
    expect(await C.rouvrirCleListe()).toBeNull();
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
    const effacerAppareil = vi.fn(async () => undefined);
    C.configurerCompte({ effacerAppareil });
    await inscription("Lea");
    srv.vieillir();
    await C.confirmerParPasskey();
    const etapes: string[] = [];
    for await (const p of C.supprimerTout()) etapes.push(p.etape);
    // Case « Supprimer aussi mes partages en cours » cochée par défaut (6 décembre, n° 10) : étape « partages » d'abord.
    expect(etapes).toEqual(["partages", "compte", "fini"]);
    expect(effacerAppareil).toHaveBeenCalledOnce();
    expect(srv.comptes.size).toBe(0);
    expect(C.account.supprime).toBe(true);
    expect([...idb.raw().keys()]).toEqual(["shhdrop-appareil"]); // clé d'appareil gardée (D42-119)
    expect(signalees.map((s) => s.credentialId)).toEqual([b64u(auth.passkeys[0]!.id)]);
  });

  it("suppression dont la réponse se perd : le premier 401 suivant la finit (pass et données de l'appareil effacés, passkeys signalées, autres onglets prévenus)", async () => {
    const effacerAppareil = vi.fn(async () => undefined);
    C.configurerCompte({ effacerAppareil });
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
      await expect((async () => {
        for await (const _ of C.supprimerTout()) void _;
      })()).rejects.toThrow("reseau");
      expect(srv.comptes.size).toBe(0);
      expect(C.account.supprime).toBe(false);
      await C.lireDemande();
      expect(C.account.supprime).toBe(true);
      expect(C.account.sessionFermee).toBe(false);
      expect(effacerAppareil).toHaveBeenCalledOnce();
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

// Accès offert (conception du paiement, « Accès offerts ») : le compte doit détenir le pass, pour
// qu'aucun appareil n'ait à repasser par le lien.
describe("pass d'un accès offert et compte", () => {
  const offert = () => ({ id: nouvelId(), pass: tirerPass(), offre: "pro" as const, jours: 365 as const, moyen: "offert" as const, enAttente: false, cree: 7 });
  const memes = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
  const dansCoffre = (p: Uint8Array) => (C.account.prive?.pass ?? []).some((e) => typeof e.p === "string" && memes(unb64u(e.p), p));

  it("session ouverte : rangerPassDansCompte écrit tout de suite le pass de l'appareil dans le coffre privé (chiffré au serveur)", async () => {
    await inscription();
    const g = offert();
    await garder(idb, g);
    const gen = compte().coffres.prive.gen;
    expect(dansCoffre(g.pass)).toBe(false);
    expect(await C.rangerPassDansCompte()).toBe(true);
    expect(dansCoffre(g.pass)).toBe(true);
    expect(compte().coffres.prive.gen).toBe(gen + 1);
    // Le coffre part chiffré ; le pass n'est envoyé qu'à POST /api/account/pass, pour être
    // rattaché au compte (D42-61), une fois par session.
    const avec = srv.requetes.filter((r) => r.brut.includes(b64u(g.pass)));
    expect(avec.map((r) => r.path)).toEqual(["/api/account/pass"]);
    expect(avec[0]!.body).toEqual({ pass: b64u(g.pass) });
    // Déjà rangé : rien de plus à écrire.
    expect(await C.rangerPassDansCompte()).toBe(true);
    expect(compte().coffres.prive.gen).toBe(gen + 1);
  });

  it("n° 14 : pass déjà rattaché à un autre compte (409) : dit à l'écran, jamais copié dans le coffre, pas de nouvel essai dans la session", async () => {
    const texte = await inscription();
    const g = offert();
    srv.reglages.passAutreCompte.add(b64u(g.pass));
    await garder(idb, g);
    const gen = compte().coffres.prive.gen;
    expect(await C.rangerPassDansCompte(g.pass)).toBe("autre_compte");
    expect(await C.rangerPassDansCompte(g.pass)).toBe("autre_compte");
    expect(srv.requetes.filter((r) => r.path === "/api/account/pass" && r.brut.includes(b64u(g.pass)))).toHaveLength(1);
    // Ni dans le coffre en clair de la session, ni dans le coffre écrit au serveur (rien d'écrit).
    expect(dansCoffre(g.pass)).toBe(false);
    expect(compte().coffres.prive.gen).toBe(gen);
    const c = compte();
    const cles = await clesDuCompte(await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR)));
    const ecrit = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, gen));
    expect((ecrit.pass ?? []).some((e) => e.p === b64u(g.pass))).toBe(false);
    // Un autre pass : rien à dire, et lui est rangé.
    const g2 = offert();
    await garder(idb, g2);
    expect(await C.rangerPassDansCompte(g2.pass)).toBe(true);
    expect(dansCoffre(g2.pass)).toBe(true);
    expect(dansCoffre(g.pass)).toBe(false);
  });

  it("n° 14 : pass d'un autre compte déjà copié dans le coffre (avant la correction) : retiré du coffre", async () => {
    await inscription();
    const g = offert();
    await garder(idb, g);
    expect(await C.rangerPassDansCompte()).toBe(true);
    expect(dansCoffre(g.pass)).toBe(true);
    // Nouvelle session (le pass est de nouveau présenté) : le serveur le dit à un autre compte.
    srv.reglages.passAutreCompte.add(b64u(g.pass));
    recharger();
    await C.restaurer();
    expect(await C.rangerPassDansCompte(g.pass)).toBe("autre_compte");
    expect(dansCoffre(g.pass)).toBe(false);
  });

  it("sans session : rien ; à la création du compte, puis à une connexion, le pass de l'appareil part tout seul dans le coffre", async () => {
    const g = offert();
    await garder(idb, g);
    expect(await C.rangerPassDansCompte()).toBe(false);
    await inscription();
    expect(dansCoffre(g.pass)).toBe(true);
    // Un second pass rangé sans session (déconnecté), puis connexion : ajouté lui aussi.
    recharger();
    const g2 = offert();
    await garder(idb, g2);
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(dansCoffre(g.pass) && dansCoffre(g2.pass)).toBe(true);
  });

  it("appareil neuf : la connexion range le pass du coffre sur l'appareil, et Pro est disponible sans autre geste", async () => {
    const g = offert();
    await garder(idb, g);
    await inscription();
    expect(dansCoffre(g.pass)).toBe(true);
    // Autre appareil : stockage vide, même passkey (synchronisée).
    recharger();
    idb = fakeIndexedDB();
    expect(await lirePasses(idb)).toHaveLength(0);
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("attente");
    accepterAilleurs();
    expect(await C.verifierAttente()).toBe("ouvert");
    const l = await lirePasses(idb);
    expect(l).toHaveLength(1);
    expect(memes(l[0]!.pass, g.pass)).toBe(true);
    expect(l[0]).toMatchObject({ offre: "pro", moyen: "offert", enAttente: false });
    // Le serveur du paiement dit ce pass Pro valable : la formule est proposée.
    const fin = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const vus: string[] = [];
    const net = {
      origin: "https://shh.test",
      fetch: (async (u: string, init: RequestInit) => {
        vus.push(u);
        expect((init.headers as Record<string, string>)["X-Shh-Pass"]).toBe(b64u(g.pass));
        return new Response(JSON.stringify({ v: 1, etat: "payee", offre: "pro", fin, droits: ["partage_pro"] }), { status: 200 });
      }) as unknown as typeof fetch,
    };
    expect(await formulesDisponibles(idb, net)).toEqual(["pro"]);
    expect(vus).toEqual(["https://shh.test/api/payment/status"]);
  });
});

describe("REGLAGES_DEFAUT", () => {
  it("le profil de l'inscription porte les réglages par défaut", async () => {
    await inscription();
    expect(C.account.profil?.reglages).toEqual(REGLAGES_DEFAUT);
  });
});

// Décision du propriétaire du 16 décembre : le réglage du verrou d'ouverture suit la personne
// (coffre de profil) ; la base de l'appareil n'en garde qu'une copie pour décider au chargement.
describe("verrou d'ouverture : réglage dans le coffre de profil", () => {
  it("reglage_absent_actif_5_min ; désactivé, il revient désactivé sur un nouvel appareil ; la copie de l'appareil suit chaque lecture du profil", async () => {
    await inscription();
    expect(C.account.verrou).toEqual({ actif: true, delai: 300_000 });
    await C.ecrireReglageVerrou({ actif: false, delai: 60_000 });
    expect(C.account.profil?.reglages.verrou).toEqual({ actif: false, delai: 60_000 });
    // Le serveur ne voit qu'un coffre chiffré.
    expect(srv.requetes.map((r) => r.brut).join("\n")).not.toMatch(/"actif"|"delai"/);
    // Rechargement : rouvert désactivé.
    recharger();
    expect(C.account.verrou).toEqual({ actif: true, delai: 300_000 });
    await C.restaurer();
    expect(C.account.verrou).toEqual({ actif: false, delai: 60_000 });
    // Nouvel appareil (base vide) : actif, 5 min jusqu'à la lecture du profil, puis désactivé.
    recharger();
    idb = fakeIndexedDB();
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("attente");
    accepterAilleurs();
    expect(await C.verifierAttente()).toBe("ouvert");
    expect(C.account.verrou).toEqual({ actif: false, delai: 60_000 });
  });

  it("hors ligne : la session gardée reste, le verrou tient (sessionGardee) ; déconnexion : plus rien", async () => {
    await inscription();
    expect(C.account.sessionGardee).toBe(true);
    recharger();
    expect(C.account.sessionGardee).toBe(false);
    let horsLigne = true;
    C.configurerCompte({ net: { origin: "https://shh.test", fetch: (async (u: string, init?: RequestInit) => (horsLigne ? Promise.reject(new TypeError("réseau")) : srv.fetch(u as never, init as never))) as typeof fetch } });
    await expect(C.restaurer()).rejects.toThrow();
    expect(C.account.etat).toBe("absent");
    expect(C.account.sessionGardee).toBe(true);
    horsLigne = false;
    await C.restaurer();
    expect(C.account.etat).toBe("ouvert");
    await C.seDeconnecter();
    expect(C.account.sessionGardee).toBe(false);
  });
});

// D42-148 (24 décembre) : plus aucun chemin de passkey retenu sur l'appareil, sur ordinateur comme
// sur téléphone.
describe("aucun chemin de passkey retenu", () => {
  it("ordinateur : création par le téléphone, connexion « local » puis « hybride » : rien de gardé ni d'envoyé", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr", "hybride");
    await C.terminerInscription();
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

// « Pass et compte » (conception du paiement §6.4, décision du propriétaire du 28 novembre) : le
// serveur ne relie jamais pass et compte, mais sur l'appareil ils se comportent comme liés. Un test
// par parcours du tableau de §6.4 qui touche l'appareil ; garantie : aucune offre payée perdue ou
// orpheline.
describe("pass et compte : jamais divergents (conception du paiement §6.4)", () => {
  const paye = (o: Partial<PassGarde> = {}): PassGarde => ({ id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 30, moyen: "carte", enAttente: false, cree: 5, ...o });
  const memes = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
  const dansCoffre = (p: Uint8Array) => (C.account.prive?.pass ?? []).some((e) => typeof e.p === "string" && memes(unb64u(e.p), p));
  const ici = async () => (await lirePasses(idb)).map((g) => ({ b: b64u(g.pass), compte: g.compte === true, attente: g.enAttente }));
  let veille: (() => void) | null;
  let log: string[];
  let paiement: { revoquer: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    veille = null;
    log = [];
    paiement = {
      revoquer: vi.fn(async (p: Uint8Array<ArrayBuffer>) => (log.push(`revoquer ${b64u(p)}`), "ok")),
    };
    C.configurerCompte({ paiement: paiement as never, planifierPass: (_ms, f) => ((veille = f), () => (veille = null)) });
  });
  const tourDeVeille = async () => {
    const f = veille;
    expect(f).not.toBeNull();
    f!();
    await vi.waitFor(() => expect(veille).not.toBe(f));
  };

  it("achat sans compte, puis compte créé : rangé dans le coffre et marqué ; déconnexion : il quitte l'appareil ; reconnexion : il revient", async () => {
    const g = paye();
    await garder(idb, g);
    await inscription();
    expect(dansCoffre(g.pass)).toBe(true);
    expect(await ici()).toEqual([{ b: b64u(g.pass), compte: true, attente: false }]);
    await C.seDeconnecter();
    expect(await ici()).toEqual([]);
    await C.preparerConnexion();
    expect(await C.seConnecter("defaut", P)).toBe("ouvert");
    expect(await ici()).toEqual([{ b: b64u(g.pass), compte: true, attente: false }]);
  });

  it("démarrage sans session gardée : les pass du compte quittent l'appareil ; une commande en attente et un pass pas encore rangé restent", async () => {
    const g = paye();
    await garder(idb, g);
    await inscription();
    recharger();
    await effacerCompteAppareil(idb); // session gardée absente (stockage effacé, refusé)
    const attente = paye({ enAttente: true });
    const horsCompte = paye();
    await garder(idb, attente);
    await garder(idb, horsCompte);
    await C.restaurer();
    expect((await ici()).map((x) => x.b).sort()).toEqual([b64u(attente.pass), b64u(horsCompte.pass)].sort());
  });

  it("écriture du coffre en échec à l'ouverture : le pass reste sur l'appareil, non marqué, et la veille le range dès que possible", async () => {
    let panne = true;
    C.configurerCompte({
      net: {
        origin: "https://shh.test",
        fetch: (async (u: string, init?: RequestInit) => (panne && init?.method === "PUT" && String(u).includes("/vault/private") ? Promise.reject(new TypeError("réseau")) : srv.fetch(u as never, init as never))) as typeof fetch,
      },
    });
    const g = paye();
    await garder(idb, g);
    await inscription();
    expect(dansCoffre(g.pass)).toBe(false);
    expect(await ici()).toEqual([{ b: b64u(g.pass), compte: false, attente: false }]);
    // Déconnexion à ce moment : le pass pas encore rangé reste (rien n'est perdu).
    // Réseau revenu : la veille le range, puis le marque.
    await tourDeVeille(); // encore en panne
    expect(dansCoffre(g.pass)).toBe(false);
    panne = false;
    await tourDeVeille();
    expect(dansCoffre(g.pass)).toBe(true);
    expect(await ici()).toEqual([{ b: b64u(g.pass), compte: true, attente: false }]);
    C.configurerCompte({ net: { origin: "https://shh.test", fetch: srv.fetch } });
  });

  it("achat pendant la session (commande confirmée plus tard) : la veille le range sans attendre une nouvelle connexion", async () => {
    await inscription();
    const g = paye({ enAttente: true });
    await garder(idb, g);
    await tourDeVeille();
    expect(dansCoffre(g.pass)).toBe(false); // un paiement non confirmé n'a rien à retrouver
    await garder(idb, { ...g, enAttente: false }); // confirmé (jetons.ts, OffersReturn)
    await tourDeVeille();
    expect(dansCoffre(g.pass)).toBe(true);
    expect((await ici())[0]!.compte).toBe(true);
  });

  it("deux appareils : un pass rangé par l'autre appareil pendant la session est révoqué aussi à la suppression (coffre relu)", async () => {
    const texte = await inscription();
    const c = compte();
    const k = await ouvrirRecup((await cleRecupDerivees(await cleRecupLire(texte))).kekR, c.h, unb64u(c.envR));
    const cles = await clesDuCompte(k);
    // L'autre appareil range un pass Pro offert dans le coffre (gen + 1) ; cet appareil ne l'a pas lu.
    const ailleurs = paye({ offre: "pro", moyen: "offert", jours: 365 });
    const v = priveDeJson(await ouvrir("prive", cles.prive, c.h, c.coffres.prive.blob, c.coffres.prive.gen));
    const gen = c.coffres.prive.gen + 1;
    c.coffres.prive = { blob: await sceller("prive", cles.prive, c.h, gen, priveEnJson({ ...v, pass: [passEnEntree(ailleurs)] })), gen };
    expect(dansCoffre(ailleurs.pass)).toBe(false);
    srv.vieillir();
    await C.confirmerParPasskey();
    for await (const _ of C.supprimerTout()) void _;
    expect(log).toEqual([`revoquer ${b64u(ailleurs.pass)}`]);
    expect(srv.comptes.size).toBe(0);
  });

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
    const tout = async () => {
      for await (const _ of C.supprimerTout()) void _;
    };
    srv.reglages.identitesEnPanne = true;
    await expect(tout()).rejects.toThrow();
    expect([srv.comptes.size, C.account.etat, srv.identitesSupprimees]).toEqual([1, "ouvert", []]);
    srv.reglages.identitesEnPanne = false;
    await tout();
    expect(srv.identitesSupprimees).toEqual(boites);
    const envois = srv.requetes.filter((r) => r.path === "/api/identities/delete");
    expect(envois.every((r) => r.headers["X-Shh-Session"] === undefined)).toBe(true);
    expect(srv.comptes.size).toBe(0);
  });

  it("suppression : pass révoqués (rien d'autre : un achat = une période), AVANT le compte ; échec réseau : rien supprimé ; réessai : tout part, appareil à zéro", async () => {
    const g = paye();
    const offert = paye({ offre: "pro", moyen: "offert" });
    await garder(idb, g);
    await garder(idb, offert);
    await inscription();
    srv.vieillir();
    await C.confirmerParPasskey();
    paiement.revoquer.mockImplementationOnce(async () => "erreur");
    await expect((async () => {
      for await (const _ of C.supprimerTout()) void _;
    })()).rejects.toBeInstanceOf(C.ErreurPass);
    expect(srv.comptes.size).toBe(1);
    expect(C.account.etat).toBe("ouvert");
    expect(await ici()).toHaveLength(2);
    log.length = 0;
    for await (const _ of C.supprimerTout()) void _;
    expect([...log].sort()).toEqual([`revoquer ${b64u(g.pass)}`, `revoquer ${b64u(offert.pass)}`].sort());
    expect(srv.comptes.size).toBe(0);
    expect(await ici()).toEqual([]);
  });

  it("offres du compte (carte « Votre compte ») : lues ici seulement, fin de l'état gardé ; aucune requête de paiement", async () => {
    const g = paye();
    const ancien = paye({ cree: 4 }); // second pass payé : compté aussi
    await garder(idb, g);
    await garder(idb, ancien);
    await inscription();
    expect(await C.offresDuCompte()).toEqual([
      { id: g.id, offre: "plus", fin: null, offert: false },
      { id: ancien.id, offre: "plus", fin: null, offert: false },
    ]);
    const fin = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
    await garderEtat(idb, g.id, { etat: "payee", offre: "plus", fin, droits: ["partage_plus"], jour: new Date().toISOString().slice(0, 10) });
    expect((await C.offresDuCompte())[0]).toEqual({ id: g.id, offre: "plus", fin, offert: false });
    // Rien à arrêter (D42-44) : aucune requête de paiement n'est partie.
    expect(paiement.revoquer).not.toHaveBeenCalled();
    expect(srv.requetes.some((r) => r.path.includes("payment"))).toBe(false);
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

  it("inscription : réponse perdue (le compte existe peut-être), puis étape inconnue → jamais signalée", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    const vrai = srv.fetch;
    let coupe = true;
    C.configurerCompte({
      net: {
        origin: "https://shh.test",
        fetch: (async (u: string, i: RequestInit) => {
          const r = await vrai(u, i);
          if (coupe && new URL(u).pathname === "/api/account/signup/finish") {
            coupe = false;
            throw new TypeError("Failed to fetch"); // enregistré, réponse perdue
          }
          return r;
        }) as unknown as typeof fetch,
      },
      idb: () => idb,
      agent: () => UA,
      rpId: () => "shh.test",
    });
    await expect(C.terminerInscription()).rejects.toThrow();
    expect(srv.comptes.size).toBe(1);
    await expect(C.terminerInscription()).rejects.toMatchObject({ code: "not_found" });
    expect(C.inscriptionIncertaine()).toBe(true);
    expect(await C.abandonnerInscription()).toBe(false);
    expect(signalees).toEqual([]);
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

  it("inscription : page quittée pendant « Terminer » → passkey gardée, session ouverte à la réponse", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    const fin = C.terminerInscription();
    expect(await C.abandonnerInscription()).toBe(false);
    await fin;
    expect(signalees).toEqual([]);
    expect(C.account.etat).toBe("ouvert");
    expect(C.account.profil?.pseudo).toBe("Lea");
  });

  it("inscription : page quittée pendant « Terminer », puis refus du serveur → signalée", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    srv.redemarrer();
    const fin = C.terminerInscription();
    expect(await C.abandonnerInscription()).toBe(false);
    await expect(fin).rejects.toMatchObject({ code: "not_found" });
    expect(signalees).toHaveLength(1);
    await expect(C.terminerInscription()).rejects.toThrow("aucune_etape");
  });

  it("inscription : étape perdue au redémarrage (aucun essai incertain) → signalée", async () => {
    await C.preparerInscription(PREUVE);
    await C.creerPasskey("Lea", "fr");
    srv.redemarrer();
    await expect(C.terminerInscription()).rejects.toMatchObject({ code: "not_found" });
    expect(C.inscriptionIncertaine()).toBe(false);
    expect(await C.abandonnerInscription()).toBe(true);
    expect(signalees).toHaveLength(1);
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

  it("réseau figé, écriture du coffre en attente : l'appareil est effacé au bout de 5 s", async () => {
    configurerPartages(memoryBackend(), { mode: "compte" });
    C.configurerCompte({ planifier: () => () => undefined });
    try {
      await inscription();
      await garderPartage({ sorte: "envoi", gestion: "https://shh.test/s#m" + "D".repeat(43), creeLe: Date.now(), echeance: Date.now() + 86_400_000, ouverturesMax: 1, taille: 5, elements: 1 });
      const r = porte();
      const d = C.seDeconnecter();
      await vi.waitFor(() => expect(gardes()).toEqual([]), { timeout: 7_000 });
      expect(C.account.etat).toBe("absent");
      r.lacher();
      await d;
    } finally {
      configurerPartages(undefined);
      C.configurerCompte({
        planifier: (ms, f) => {
          const t = setTimeout(f, ms);
          return () => clearTimeout(t);
        },
      });
    }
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
