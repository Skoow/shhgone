// Ce que le compte garde sur cet appareil (conception compte §9, D7 ; conception du compte par
// passkey §5.5). EXCEPTION ÉCRITE à « aucun stockage navigateur » (source-rules.test.ts) : base
// IndexedDB `shhdrop-compte`, nommée et lue seulement ici. Enregistrements chacun chiffré
// AES-256-GCM par une clé créée NON EXTRACTIBLE et gardée dans la base (même mécanisme que
// « Mes partages », storage/partages.ts) :
// - « session » : toujours (plus de case « Rester connecté » depuis D42-65, 2 décembre) : jeton
//   de session, h, K_compte, passkey de la session, plus grands gen vus ; effacée par « Se
//   déconnecter » ;
// - « cle » : clé locale de l'appareil (h, K_compte), gardée quand la passkey n'ouvre pas les données ici (pas de PRF, ou sortie PRF sans enveloppe) : sinon chaque
//   connexion redemanderait la clé de récupération (§5.5). L'écran le dit.
// - « parcours » (décision du 26 novembre, conception du compte §19) : sur ordinateur seulement,
//   le dernier chemin de passkey qui a marché (« hybride » : téléphone par QR ; « local » : cet
//   ordinateur), pour le proposer d'abord la fois suivante. Un seul mot, jamais envoyé ; effacé par « Se déconnecter » avec le reste.
// - « gens » (décision du propriétaire du 1er décembre, D42-43) : les plus grands numéros de
//   version (`gen`) vus des deux coffres du compte : à la connexion
//   suivante, un coffre plus ancien que le dernier vu ici est refusé (retour en arrière par le
//   serveur). Deux entiers et une empreinte SHA-256 de h (jamais h lui-même, ni clé, ni jeton) ;
//   effacés par « Se déconnecter » avec le reste.
// - « messagerie/… » (décision du propriétaire du 15 décembre) : l'état chiffré des conversations
//   de la messagerie (identité d'appareil, conversations MLS, boîte d'envoi, curseurs), écrit
//   seulement à la version lue ; effacé par « Se déconnecter » avec le reste.
// - « liste » (décision du propriétaire du 16 décembre) : la clé de la liste de « Salons » (K_L),
//   chiffrée comme le reste, gardée sans limite de temps : le verrou d'ouverture (app/verrou.svelte.ts)
//   protège l'écran. Effacée à « Se déconnecter », à l'effacement du compte, et quand le compte de
//   l'appareil change.
// - « verrou » (décision du propriétaire du 16 décembre) : copie du réglage du verrou d'ouverture
//   (coffre de profil), seulement pour décider au chargement avant la lecture du profil ; remplacée
//   à chaque lecture du profil. L'ancien enregistrement « activite » (60 min, retiré) est effacé.
// Honnêtement : la clé de chiffrement est sur le même appareil ; cela ne protège que d'une
// lecture naïve du stockage. La vraie protection est le verrouillage de l'appareil (R13).
// « Se déconnecter » supprime la base entière (clé comprise) : la clé de récupération sera
// redemandée. Limite (faible) : le jeton et les clés passent par une chaîne JSON le temps du
// chiffrement ; une chaîne JavaScript ne s'efface pas.
// Apps (D42-20) : trousseau du système à la place, même contenu.
import { idbBackend, type Backend, type Rec } from "../storage/idb";
import { b64u, unb64u, utf8 } from "../engine/pure";
import { lireVerrou, VERROU_DEFAUT, type ReglageVerrou } from "./vaults";

export const COMPTE_DB = "shhdrop-compte";
const SESSION = "session";
const CLE = "cle";
const PARCOURS = "parcours";
const GENS = "gens";
const LISTE = "liste";
const VERROU = "verrou";
type Id = typeof SESSION | typeof CLE | typeof PARCOURS | typeof GENS | typeof LISTE | typeof VERROU;
const AAD = {
  [SESSION]: /* @__PURE__ */ utf8("shhdrop-compte/v2/session"),
  [CLE]: /* @__PURE__ */ utf8("shhdrop-compte/v2/cle"),
  [PARCOURS]: /* @__PURE__ */ utf8("shhdrop-compte/v2/parcours"),
  [GENS]: /* @__PURE__ */ utf8("shhdrop-compte/v2/gens"),
  [LISTE]: /* @__PURE__ */ utf8("shhdrop-compte/v2/liste"),
  [VERROU]: /* @__PURE__ */ utf8("shhdrop-compte/v2/verrou"),
};

type Bytes = Uint8Array<ArrayBuffer>;
export type Sauvegarde = { jeton: string; h: Uint8Array; kCompte: Uint8Array; credId: Uint8Array | null; parRecup: boolean; genProfil: number; genPrive: number };
export type CleLocale = { h: Uint8Array; kCompte: Uint8Array };

/** IndexedDB du navigateur, ou null (refusé : navigation privée de certains navigateurs, cadres). */
export function idbDuNavigateur(): IDBFactory | null {
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

const bases = new WeakMap<IDBFactory, Backend>();
function base(idb: IDBFactory): Backend {
  let b = bases.get(idb);
  if (!b) bases.set(idb, (b = idbBackend(idb, COMPTE_DB)));
  return b;
}
const cleDeLaBase = (b: Backend) => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]).then((k) => b.key(k));

async function sceller(b: Backend, id: Id, o: Record<string, unknown>): Promise<Rec> {
  const key = await cleDeLaBase(b);
  const pt = utf8(JSON.stringify(o));
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD[id] }, key, pt)) };
  } finally {
    pt.fill(0);
  }
}

async function ecrire(idb: IDBFactory, id: Id, o: Record<string, unknown>): Promise<void> {
  const b = base(idb);
  await b.put(id, await sceller(b, id, o));
}

/** L'enregistrement `id` déchiffré ; null si aucune base (rien n'est créé), absent ou illisible. */
async function relire(idb: IDBFactory, id: Id): Promise<Record<string, unknown> | null> {
  const b = base(idb);
  try {
    if (!(await b.exists())) return null;
    const rec = await b.get(id);
    if (!(rec?.iv instanceof Uint8Array) || !(rec.ct instanceof Uint8Array)) return null;
    const key = await cleDeLaBase(b);
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv as Bytes, additionalData: AAD[id] }, key, rec.ct as Bytes));
    const o = JSON.parse(new TextDecoder().decode(pt)) as Record<string, unknown>;
    pt.fill(0);
    return typeof o === "object" && o !== null ? o : null;
  } catch {
    return null;
  }
}

function octets(o: Record<string, unknown>, k: string, n: number): Bytes {
  const v = unb64u(o[k] as string);
  if (v.length !== n) throw new Error();
  return v;
}

export async function sauver(idb: IDBFactory, s: Sauvegarde): Promise<void> {
  await ecrire(idb, SESSION, {
    jeton: s.jeton,
    h: b64u(s.h as Bytes),
    k_compte: b64u(s.kCompte as Bytes),
    cred_id: s.credId === null ? "" : b64u(s.credId as Bytes),
    par_recup: s.parRecup,
    gen_profil: s.genProfil,
    gen_prive: s.genPrive,
  });
}

/** La session gardée ; null si aucune, ou illisible. */
export async function lire(idb: IDBFactory): Promise<Sauvegarde | null> {
  const o = await relire(idb, SESSION);
  if (!o) return null;
  try {
    const gen = (k: string) => {
      if (!Number.isSafeInteger(o[k]) || (o[k] as number) < 0) throw new Error();
      return o[k] as number;
    };
    if (typeof o.jeton !== "string" || unb64u(o.jeton).length !== 32 || typeof o.par_recup !== "boolean" || typeof o.cred_id !== "string") return null;
    const credId = o.cred_id === "" ? null : unb64u(o.cred_id);
    return { jeton: o.jeton, h: octets(o, "h", 16), kCompte: octets(o, "k_compte", 32), credId, parRecup: o.par_recup, genProfil: gen("gen_profil"), genPrive: gen("gen_prive") };
  } catch {
    return null;
  }
}

export async function sauverCle(idb: IDBFactory, c: CleLocale): Promise<void> {
  await ecrire(idb, CLE, { h: b64u(c.h as Bytes), k_compte: b64u(c.kCompte as Bytes) });
}

/** La clé locale de l'appareil pour le compte h, ou null. */
export async function lireCle(idb: IDBFactory, h: Uint8Array): Promise<Bytes | null> {
  const o = await relire(idb, CLE);
  if (!o) return null;
  try {
    const hh = octets(o, "h", 16);
    const k = octets(o, "k_compte", 32);
    if (hh.some((x, i) => x !== h[i])) {
      k.fill(0);
      return null;
    }
    return k;
  } catch {
    return null;
  }
}

/** Chemin de passkey retenu sur un ordinateur (§19) : « hybride » (téléphone, QR) ou « local ». */
export type ParcoursRetenu = "hybride" | "local";

export async function sauverParcours(idb: IDBFactory, p: ParcoursRetenu): Promise<void> {
  await ecrire(idb, PARCOURS, { p });
}

/** Le chemin retenu, ou null (aucun, illisible ; aucune base n'est créée par la lecture). */
export async function lireParcours(idb: IDBFactory): Promise<ParcoursRetenu | null> {
  const o = await relire(idb, PARCOURS);
  return o?.p === "hybride" || o?.p === "local" ? o.p : null;
}

export type GensVus = { genProfil: number; genPrive: number };

/** Empreinte du compte pour « gens » : SHA-256(étiquette ‖ h), jamais h lui-même. */
async function empreinteCompte(h: Uint8Array): Promise<string> {
  const e = utf8("shhdrop-compte/v2/gens/h");
  const m = new Uint8Array(e.length + h.length);
  m.set(e);
  m.set(h, e.length);
  return b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", m)));
}

/** Les plus grands gen vus sur cet appareil pour le compte h, ou null (aucun, autre compte, illisible). */
export async function lireGens(idb: IDBFactory, h: Uint8Array): Promise<GensVus | null> {
  const o = await relire(idb, GENS);
  if (!o || o.c !== (await empreinteCompte(h))) return null;
  const ok = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
  return ok(o.gen_profil) && ok(o.gen_prive) ? { genProfil: o.gen_profil, genPrive: o.gen_prive } : null;
}

/** Retient les plus grands gen vus pour le compte h (jamais moins que ceux déjà retenus pour lui). */
export async function sauverGens(idb: IDBFactory, h: Uint8Array, g: GensVus): Promise<void> {
  const b = base(idb);
  // Version lue avant le contenu : un autre onglet qui écrit entre-temps fait relire.
  const version = (await b.get(GENS))?.v ?? 0;
  const vus = await lireGens(idb, h);
  const n = { genProfil: Math.max(g.genProfil, vus?.genProfil ?? 0), genPrive: Math.max(g.genPrive, vus?.genPrive ?? 0) };
  if (vus && vus.genProfil === n.genProfil && vus.genPrive === n.genPrive) return;
  const rec = await sceller(b, GENS, { c: await empreinteCompte(h), gen_profil: n.genProfil, gen_prive: n.genPrive });
  if (!(await b.putSi(GENS, rec, version))) await sauverGens(idb, h, g);
}

// --- Clé de la liste de « Salons » et réglage du verrou (décision du propriétaire du 16 décembre) --
// « liste » : K_L (32 octets) du compte `c` (empreinte de h), écrite à la confirmation.

export async function sauverListe(idb: IDBFactory, h: Uint8Array, kl: Uint8Array): Promise<void> {
  if (kl.length !== 32) throw new Error("cle_invalide");
  await ecrire(idb, LISTE, { kl: b64u(kl as Bytes), c: await empreinteCompte(h) });
}

/** K_L gardée pour le compte h, ou null (absente, autre compte, illisible ; aucune base créée). */
export async function lireListe(idb: IDBFactory, h: Uint8Array): Promise<Bytes | null> {
  const o = await relire(idb, LISTE);
  if (!o) return null;
  try {
    const kl = octets(o, "kl", 32);
    if (o.c !== (await empreinteCompte(h))) {
      kl.fill(0);
      return null;
    }
    return kl;
  } catch {
    return null;
  }
}

/** Efface la clé de la liste (rien n'est créé s'il n'y a pas de base). */
export async function effacerListe(idb: IDBFactory): Promise<void> {
  const b = base(idb);
  if (await b.exists()) await b.del(LISTE);
}

/** Retire l'enregistrement « activite » de l'ancienne règle des 60 min (rien n'est créé sans base). */
export async function retirerActivite(idb: IDBFactory): Promise<void> {
  const b = base(idb);
  if (await b.exists()) await b.del("activite");
}

/** Réglage du verrou gardé pour le compte h ; absent, autre compte ou illisible : actif, 5 min. */
export async function lireReglageVerrou(idb: IDBFactory, h: Uint8Array): Promise<ReglageVerrou> {
  const o = await relire(idb, VERROU);
  if (!o || o.c !== (await empreinteCompte(h))) return VERROU_DEFAUT;
  return lireVerrou(o.r) ?? VERROU_DEFAUT;
}

export async function ecrireReglageVerrou(idb: IDBFactory, h: Uint8Array, r: ReglageVerrou): Promise<void> {
  await ecrire(idb, VERROU, { r: { actif: r.actif, delai: r.delai }, c: await empreinteCompte(h) });
}

// --- État de la messagerie (plan du transport, décisions 16 et 28) -----------------------------
// Enregistrements `messagerie/…` du magasin `entries`, chacun chiffré AES-256-GCM par la même clé
// non extractible, données authentifiées « shhgone/v1/appareil » ‖ clé de l'enregistrement (un
// enregistrement recopié sous une autre clé est illisible). Écrits seulement à la version lue
// (`putSi`) : un onglet qui a perdu la main ne remplace jamais l'état d'un autre. Le contenu
// (octets) est fait et relu par messagerie/etat.ts ; « Se déconnecter » l'emporte avec la base.

const MESSAGERIE = "messagerie/";
const adMessagerie = (cle: string) => utf8("shhgone/v1/appareil" + cle);

export type LuMessagerie = { version: number; valeur: Uint8Array | null };

/**
 * Tous les enregistrements de la messagerie, par clé ; `valeur` null : illisible (sa version
 * reste, pour le réécrire). Aucune base : rien (rien n'est créé).
 */
export async function lireMessagerie(idb: IDBFactory): Promise<Map<string, LuMessagerie>> {
  const b = base(idb);
  const lus = new Map<string, LuMessagerie>();
  if (!(await b.exists())) return lus;
  const key = await cleDeLaBase(b);
  for (const [cle, rec] of await b.all()) {
    if (!cle.startsWith(MESSAGERIE)) continue;
    let valeur: Uint8Array | null = null;
    try {
      valeur = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv, additionalData: adMessagerie(cle) }, key, rec.ct));
    } catch {
      // illisible : null
    }
    lus.set(cle, { version: rec.v ?? 0, valeur });
  }
  return lus;
}

/** Écrit `valeur` (null : efface) sous `cle` (`messagerie/…`) si elle est encore à `versionLue` (0 : absente). */
export async function ecrireMessagerie(idb: IDBFactory, cle: string, valeur: Uint8Array | null, versionLue: number): Promise<"ok" | "conflit"> {
  if (!cle.startsWith(MESSAGERIE)) throw new Error("cle_invalide");
  const b = base(idb);
  let rec: Rec | null = null;
  if (valeur !== null) {
    const key = await cleDeLaBase(b);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    rec = { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: adMessagerie(cle) }, key, valeur as Bytes)) };
  }
  return (await b.putSi(cle, rec, versionLue)) ? "ok" : "conflit";
}

/** Efface tout l'état de la messagerie (compte de l'appareil changé), sans toucher au reste. */
export async function effacerMessagerie(idb: IDBFactory): Promise<void> {
  const b = base(idb);
  if (!(await b.exists())) return;
  for (const [cle] of await b.all()) if (cle.startsWith(MESSAGERIE)) await b.del(cle);
}

/** Arrêts faits avant l'effacement de la base de `idb` (état de la messagerie ouvert). */
const avantEffacer = new Map<IDBFactory, Set<() => Promise<void>>>();

/** Inscrit `f`, appelé (et attendu) avant `effacer(idb)` ; rend sa désinscription. */
export function inscrireAvantEffacer(idb: IDBFactory, f: () => Promise<void>): () => void {
  const l = avantEffacer.get(idb) ?? new Set();
  avantEffacer.set(idb, l.add(f));
  return () => void l.delete(f);
}

/**
 * Déconnexion : la base entière disparaît (session gardée, clé locale, chemin retenu, gen vus, clé de
 * chiffrement), après l'arrêt de ce qui l'écrit encore (sinon une écriture la recréerait sous une clé neuve).
 */
export async function effacer(idb: IDBFactory): Promise<void> {
  const l = avantEffacer.get(idb);
  avantEffacer.delete(idb);
  try {
    for (const f of l ?? []) await f();
  } finally {
    await base(idb).drop();
  }
}

/**
 * Page d'un partage (« /s », D42-75) : une session est-elle gardée sur cet appareil ? Lecture
 * locale, sans rien déchiffrer ni créer (ni jeton ni K_compte en mémoire), aucune requête.
 */
export async function sessionGardee(idb: IDBFactory): Promise<boolean> {
  const b = base(idb);
  try {
    if (!(await b.exists())) return false;
    const rec = await b.get(SESSION);
    return rec?.iv instanceof Uint8Array && rec.ct instanceof Uint8Array;
  } catch {
    return false;
  }
}
