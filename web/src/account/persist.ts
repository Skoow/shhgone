// Ce que le compte garde sur cet appareil (conception compte §9, D7 ; conception du compte par
// passkey §5.5). EXCEPTION ÉCRITE à « aucun stockage navigateur » (source-rules.test.ts) : base
// IndexedDB `shhdrop-compte`, nommée et lue seulement ici. Enregistrements chacun chiffré
// AES-256-GCM par une clé créée NON EXTRACTIBLE et gardée dans la base :
// - « session » : toujours (plus de case « Rester connecté » depuis D42-65, 2 décembre) : jeton
//   de session, h, K_compte, passkey de la session, plus grand gen vu ; effacée par « Se
//   déconnecter » ;
// - « cle » : clé locale de l'appareil (h, K_compte), gardée quand la passkey n'ouvre pas les données ici (pas de PRF, ou sortie PRF sans enveloppe) : sinon chaque
//   connexion redemanderait la clé de récupération (§5.5). L'écran le dit. Retirée dès qu'une passkey les ouvre ;
// - « gens » (décision du propriétaire du 1er décembre, D42-43) : le plus grand numéro de
//   version (`gen`) vu du coffre de profil : à la connexion
//   suivante, un coffre plus ancien que le dernier vu ici est refusé (retour en arrière par le
//   serveur). Un entier et une empreinte SHA-256 de h (jamais h lui-même, ni clé, ni jeton) ;
//   effacés par « Se déconnecter » avec le reste, gardés quand le serveur ferme la session.
// Les anciens enregistrements (`ANCIENS`) sont effacés au chargement.
// Honnêtement : la clé de chiffrement est sur le même appareil ; cela ne protège que d'une
// lecture naïve du stockage. La vraie protection est le verrouillage de l'appareil (R13).
// « Se déconnecter » supprime la base entière (clé comprise) : la clé de récupération sera
// redemandée. Limite (faible) : le jeton et les clés passent par une chaîne JSON le temps du
// chiffrement ; une chaîne JavaScript ne s'efface pas.
// Apps (D42-20) : trousseau du système à la place, même contenu.
import { idbBackend, type Backend, type Rec } from "../storage/idb";
import { b64u, unb64u, utf8 } from "../engine/pure";

export const COMPTE_DB = "shhdrop-compte";
const SESSION = "session";
const CLE = "cle";
const GENS = "gens";
/** 60 min d'inactivité, chemin de passkey (D42-148), clé de la liste de Salons, verrou d'ouverture. */
const ANCIENS = ["activite", "parcours", "liste", "verrou"];
type Id = typeof SESSION | typeof CLE | typeof GENS;
const AAD = {
  [SESSION]: /* @__PURE__ */ utf8("shhdrop-compte/v2/session"),
  [CLE]: /* @__PURE__ */ utf8("shhdrop-compte/v2/cle"),
  [GENS]: /* @__PURE__ */ utf8("shhdrop-compte/v2/gens"),
};

type Bytes = Uint8Array<ArrayBuffer>;
export type Sauvegarde = { jeton: string; h: Uint8Array; kCompte: Uint8Array; credId: Uint8Array | null; parRecup: boolean; genProfil: number };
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
  });
}

/** La session gardée ; null si aucune, ou illisible. */
export async function lire(idb: IDBFactory): Promise<Sauvegarde | null> {
  const o = await relire(idb, SESSION);
  if (!o) return null;
  try {
    if (typeof o.jeton !== "string" || unb64u(o.jeton).length !== 32 || typeof o.par_recup !== "boolean" || typeof o.cred_id !== "string" || !estGen(o.gen_profil)) return null;
    const credId = o.cred_id === "" ? null : unb64u(o.cred_id);
    return { jeton: o.jeton, h: octets(o, "h", 16), kCompte: octets(o, "k_compte", 32), credId, parRecup: o.par_recup, genProfil: o.gen_profil };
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

const estGen = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** Empreinte du compte pour « gens » : SHA-256(étiquette ‖ h), jamais h lui-même. */
async function empreinteCompte(h: Uint8Array): Promise<string> {
  const e = utf8("shhdrop-compte/v2/gens/h");
  const m = new Uint8Array(e.length + h.length);
  m.set(e);
  m.set(h, e.length);
  return b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", m)));
}

/** Le plus grand gen vu sur cet appareil pour le compte h, ou null (aucun, autre compte, illisible). */
export async function lireGen(idb: IDBFactory, h: Uint8Array): Promise<number | null> {
  const o = await relire(idb, GENS);
  if (!o || o.c !== (await empreinteCompte(h))) return null;
  return estGen(o.gen_profil) ? o.gen_profil : null;
}

/** Retient le plus grand gen vu pour le compte h (jamais moins que celui déjà retenu pour lui). */
export async function sauverGen(idb: IDBFactory, h: Uint8Array, gen: number): Promise<void> {
  const b = base(idb);
  // Version lue avant le contenu : un autre onglet qui écrit entre-temps fait relire.
  const version = (await b.get(GENS))?.v ?? 0;
  if (((await lireGen(idb, h)) ?? -1) >= gen) return;
  const rec = await sceller(b, GENS, { c: await empreinteCompte(h), gen_profil: gen });
  if (!(await b.putSi(GENS, rec, version))) await sauverGen(idb, h, gen);
}

/** Rien n'est créé sans base. */
async function retirer(idb: IDBFactory, ids: readonly string[]): Promise<void> {
  const b = base(idb);
  if (await b.exists()) for (const id of ids) await b.del(id);
}
/** Retire les enregistrements qui ne servent plus. */
export const retirerAnciens = (idb: IDBFactory): Promise<void> => retirer(idb, ANCIENS);
/** La passkey ouvre de nouveau les données ici : la clé locale ne sert plus. */
export const retirerCle = (idb: IDBFactory): Promise<void> => retirer(idb, [CLE]);
/** Session fermée par le serveur : les gen vus restent, sinon il ferait oublier un retour en arrière (D42-43). */
export const oublierSession = (idb: IDBFactory): Promise<void> => retirer(idb, [SESSION, CLE]);

/**
 * Déconnexion : la base entière disparaît (session gardée, clé locale, gen vu, clé de
 * chiffrement).
 */
export const effacer = (idb: IDBFactory): Promise<void> => base(idb).drop();

/**
 * Barre du haut des pages d'information : une session est-elle gardée sur cet appareil ? Lecture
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
