// Routes JSON du salon (serveur : server/internal/api/handlers_salon.go ; spec salon v3
// §17). Seul fichier du salon qui fait des requêtes HTTP (source-rules.test.ts) ; la création
// avec session passe par account/api.ts (seul fichier qui écrit l'en-tête de session). Règles :
// - secrets en en-tête seulement, en base64url sans bourrage : X-Shh-Access (K_accès_s),
//   X-Shh-Manage (J_gestion = jetonGestion(S_gestion), JAMAIS S_gestion : spec salon v3 §15.2),
//   X-Shh-Membre (jeton de membre) ; rien dans l'adresse ;
// - JSON strict (clés exactes, jamais null) ; credentials: "same-origin" (témoin de
//   préproduction seulement, retiré par Caddy), sans redirection, un seul essai ;
// - erreurs : SalonError (statut, code du serveur, essais restants, délai) ; coupure réseau :
//   Error("reseau") ; réponse 2xx mal formée : Error("reponse_invalide").
import { b64u, unb64u } from "../engine/pure";
import { signalerMaintenance } from "../maintenance/signal";
import { estDebit, noterDebit } from "../debit";
import { PLACES_MAX } from "./creation";

export type Net = { origin: string; fetch: typeof fetch };

export function netParDefaut(): Net {
  return { origin: globalThis.location?.origin ?? "", fetch: (...a) => globalThis.fetch(...a) };
}

export class SalonError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly attemptsLeft?: number,
    readonly retryS?: number,
    /** 409 budget : octets encore libres dans le salon (SM-12), si le serveur les donne. */
    readonly reste?: number,
  ) {
    super(code);
  }
}

type Obj = Record<string, unknown>;
type Bytes = Uint8Array<ArrayBuffer>;
const invalide = () => new Error("reponse_invalide");

function entier(o: Obj, k: string): number {
  const v = o[k];
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw invalide();
  return v as number;
}
function octets(o: Obj, k: string, n: number): Bytes {
  const v = o[k];
  if (typeof v !== "string") throw invalide();
  let b: Bytes;
  try {
    b = unb64u(v);
  } catch {
    throw invalide();
  }
  if (b.length !== n) throw invalide();
  return b;
}

/** Lit la réponse : objet JSON (2xx), sinon SalonError. */
export async function lireReponse(r: Response): Promise<Obj> {
  let o: unknown = null;
  const t = await r.text().catch(() => "");
  try {
    o = t === "" ? {} : JSON.parse(t);
  } catch {
    o = null;
  }
  if (!r.ok) {
    signalerMaintenance(r.status, o);
    const e = (o ?? {}) as Obj;
    const code = typeof e.error === "string" ? e.error : "erreur";
    const left = Number.isSafeInteger(e.attempts_left) ? (e.attempts_left as number) : undefined;
    const ra = Number(r.headers.get("Retry-After"));
    const retry = Number.isSafeInteger(e.retry_after_s) ? (e.retry_after_s as number) : Number.isFinite(ra) && ra > 0 ? ra : undefined;
    const reste = Number.isSafeInteger(e.reste) && (e.reste as number) >= 0 ? (e.reste as number) : undefined;
    if (estDebit(r.status, code)) noterDebit(retry);
    throw new SalonError(r.status, code, left, retry, reste);
  }
  if (typeof o !== "object" || o === null || Array.isArray(o)) throw invalide();
  return o as Obj;
}

async function requete(n: Net, method: "GET" | "POST" | "PUT", path: string, headers: Record<string, string>, body?: unknown): Promise<Response> {
  try {
    return await n.fetch(n.origin + "/api/rooms" + path, {
      method,
      headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new Error("reseau");
  }
}

async function appel(n: Net, method: "GET" | "POST" | "PUT", path: string, headers: Record<string, string>, body?: unknown): Promise<Obj> {
  return lireReponse(await requete(n, method, path, headers, body));
}

/** En-tête d'un secret de 32 octets (base64url, 43 caractères). */
const cle = (b: Uint8Array) => b64u(b as Bytes);

/**
 * `maxMembers` (0 : non dit), `complet` (aucune place d'invité libre) et `robot` (l'entrée d'un
 * invité devra joindre une preuve anti-robot) : campagne d'essais du 6 décembre
 * (SALON-ACCES-4, 24, 25) ; absents d'un serveur plus ancien : 0, faux, faux.
 */
export type Meta = { expiresInS: number; salt: Bytes; kdfOps: number; kdfMem: number; maxMembers: number; complet: boolean; robot: boolean };

/** GET /api/rooms/meta : secondes restantes, sel et paramètres d'Argon2id, places, complet (rien sur les présents). */
export async function meta(n: Net, kAcces: Uint8Array): Promise<Meta> {
  const o = await appel(n, "GET", "/meta", { "X-Shh-Access": cle(kAcces) });
  const mm = o.max_members;
  return {
    expiresInS: entier(o, "expires_in_s"),
    salt: octets(o, "salt", 16),
    kdfOps: entier(o, "kdf_ops"),
    kdfMem: entier(o, "kdf_mem"),
    maxMembers: Number.isSafeInteger(mm) && (mm as number) > 0 && (mm as number) <= PLACES_MAX ? (mm as number) : 0,
    complet: o.full === true,
    robot: o.antirobot === true,
  };
}

/** Attente au plus avant un second essai de `meta` (limite des requêtes par minute du serveur). */
export const META_ATTENTE_MAX_S = 60;

/**
 * `meta` à l'ouverture d'une invitation : un refus 429 `rate` court (la limite des requêtes par
 * minute de la connexion, partagée par tous ses onglets et appareils ; `meta` ne compte aucun
 * essai de mot de passe) est attendu une fois, puis la lecture repart. Avant, le lien affichait
 * « Trop d'essais depuis cette connexion » sans rien avoir essayé (e2e salons-rejoints en CI).
 */
export async function metaPatient(n: Net, kAcces: Uint8Array, attendre: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<Meta> {
  try {
    return await meta(n, kAcces);
  } catch (e) {
    if (!(e instanceof SalonError) || (e.code !== "rate" && e.code !== "limit") || e.retryS === undefined || e.retryS > META_ATTENTE_MAX_S) throw e;
    await attendre(Math.max(1, e.retryS) * 1000);
    return meta(n, kAcces);
  }
}

export type Entree = {
  jeton: string;
  siege: number;
  seq: number;
  nonce: Bytes;
  expiresInS: number;
  maxMembers: number;
  budgetLeft: number;
  /** Appels audio et vidéo offerts par ce serveur (relais TURN configuré et paiement ouvert : appels réservés à Plus et Pro). */
  appels: boolean;
};

/**
 * POST /api/rooms/join : `K_preuve_s` dans le corps ; créateur : `X-Shh-Manage` =
 * J_gestion (siège 0, sans compter dans les arrivées). Refus : 403 bad_password
 * (attemptsLeft), 403 antirobot (trop d'essais faux sur ce salon : réessayer avec `preuve`),
 * 404 not_found, 409 full, 429 limit.
 */
export type PreuveRobot = { altcha: string; hp: string; shown_at: string };
export async function rejoindre(n: Net, kAcces: Uint8Array, kPreuve: Uint8Array, jGestion?: Uint8Array, preuve?: PreuveRobot): Promise<Entree> {
  const h: Record<string, string> = { "X-Shh-Access": cle(kAcces) };
  if (jGestion) h["X-Shh-Manage"] = cle(jGestion);
  const corps = preuve ? { proof: cle(kPreuve), altcha: preuve.altcha, hp: preuve.hp, shown_at: preuve.shown_at } : { proof: cle(kPreuve) };
  const o = await appel(n, "POST", "/join", h, corps);
  const jeton = o.member_token;
  if (typeof jeton !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(jeton)) throw invalide();
  // members_can_destroy (toujours false depuis D42-62 : seul le créateur détruit) : ignoré.
  const siege = entier(o, "seat");
  if (siege >= PLACES_MAX) throw invalide(); // sièges 0 à 19 (D42-102)
  return {
    jeton,
    siege,
    seq: entier(o, "seq"),
    nonce: octets(o, "nonce_arrivee", 16),
    expiresInS: entier(o, "expires_in_s"),
    maxMembers: entier(o, "max_members"),
    budgetLeft: entier(o, "budget_left"),
    appels: o.calls === true,
  };
}

/**
 * POST /api/rooms/join avec `check` (décision du 6 décembre, n° 6) : le mot de passe est vérifié,
 * aucune place n'est prise. Mêmes refus que `rejoindre`.
 */
export async function verifier(n: Net, kAcces: Uint8Array, kPreuve: Uint8Array, jGestion?: Uint8Array, preuve?: PreuveRobot): Promise<void> {
  const h: Record<string, string> = { "X-Shh-Access": cle(kAcces) };
  if (jGestion) h["X-Shh-Manage"] = cle(jGestion);
  const corps = preuve ? { proof: cle(kPreuve), check: true, altcha: preuve.altcha, hp: preuve.hp, shown_at: preuve.shown_at } : { proof: cle(kPreuve), check: true };
  const o = await appel(n, "POST", "/join", h, corps);
  if (o.ok !== true) throw invalide();
}

/** GET /api/rooms/manage (créateur) : secondes restantes et sièges occupés ; 404 : le salon n'existe plus. */
export async function gestion(n: Net, jGestion: Uint8Array): Promise<{ expiresInS: number; present: number }> {
  const o = await appel(n, "GET", "/manage", { "X-Shh-Manage": cle(jGestion) });
  return { expiresInS: entier(o, "expires_in_s"), present: entier(o, "present") };
}

/** POST /api/rooms/destroy : créateur seulement (J_gestion) ; un membre ne détruit jamais (D42-62). */
export async function detruire(n: Net, jGestion: Uint8Array, signaler = false): Promise<void> {
  await appel(n, "POST", "/destroy", { "X-Shh-Manage": cle(jGestion) }, signaler ? { reason: "report" } : {});
}

/**
 * Identifiants temporaires du relais TURN des appels (rien qui désigne le salon ni le membre).
 * `gratuit` : appel gratuit (D42-66), coupé par le relais à `ttlS` ; `attenteS` : délai avant le
 * prochain appel gratuit dans ce salon, compté depuis la réponse (0 pour un droit payant).
 */
export type Relais = { urls: string[]; username: string; credential: string; ttlS: number; gratuit: boolean; attenteS: number };

const URL_RELAIS = /^turns?:[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:[0-9]{1,5})?(\?transport=(udp|tcp))?$/;

/**
 * POST /api/rooms/call : identifiants du relais pour ce membre (conception des appels §5.1).
 * Sans `gratuit` : droit payant du siège, pris au besoin avec `jetonAnonyme` (UN jeton d'appel,
 * Privacy Pass, dans « Authorization: PrivateToken » ; campagne d'essais n° 30 ; jamais un pass
 * ni un compte) ; 402 offre_requise sans droit ni jeton. `gratuit` : fenêtre d'appel gratuit du
 * salon (2 min, ouverte par la première de ces demandes : celle de qui décroche) ; 429
 * appel_attente pendant les 30 min qui suivent, appel_se_termine moins de 10 s avant sa fin
 * (retryS). 404 : pas d'appels sur ce serveur ; 429 limit : trop de demandes (retryS).
 */
export async function relaisAppel(n: Net, jeton: string, o: { jetonAnonyme?: string; gratuit?: boolean } = {}): Promise<Relais> {
  const h: Record<string, string> = { "X-Shh-Membre": jeton };
  const body: Obj = o.gratuit ? { gratuit: true } : {};
  if (o.jetonAnonyme !== undefined && !o.gratuit) {
    if (!/^[A-Za-z0-9_-]{472}$/.test(o.jetonAnonyme)) throw new Error("jeton_invalide");
    h.Authorization = `PrivateToken token=${o.jetonAnonyme}`;
  }
  const r = await appel(n, "POST", "/call", h, body);
  const { urls, username, credential, gratuit } = r;
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 4 || !urls.every((u) => typeof u === "string" && URL_RELAIS.test(u))) throw invalide();
  if (typeof username !== "string" || !/^[0-9]{1,12}:[0-9a-f]{32}$/.test(username) || typeof credential !== "string" || !/^[A-Za-z0-9+/]{27}=$/.test(credential)) throw invalide();
  if (typeof gratuit !== "boolean") throw invalide();
  return { urls: urls as string[], username, credential, ttlS: entier(r, "ttl_s"), gratuit, attenteS: entier(r, "attente_s") };
}

/**
 * POST /api/rooms/call {"gratuit":true,"sonde":true} (campagne d'essais n° 8) : un appel gratuit
 * est-il possible maintenant ? Rien n'est ouvert ni donné : l'appelant gratuit fait sonner sans
 * identifiants, et la fenêtre de 2 min part au premier décroché. `ttlS` : durée possible ; mêmes
 * refus que relaisAppel en gratuit.
 */
export async function sondeAppel(n: Net, jeton: string): Promise<{ gratuit: boolean; ttlS: number }> {
  const r = await appel(n, "POST", "/call", { "X-Shh-Membre": jeton }, { gratuit: true, sonde: true });
  if (typeof r.gratuit !== "boolean") throw invalide();
  return { gratuit: r.gratuit, ttlS: entier(r, "ttl_s") };
}

/** POST /api/rooms/report : « Quitter et signaler » (le membre part comme par un 0x03). */
export async function signaler(n: Net, jeton: string, categorie?: number): Promise<void> {
  await appel(n, "POST", "/report", { "X-Shh-Membre": jeton }, categorie === undefined ? {} : { categorie });
}

/** Lot de jetons d'un renouvellement (D42-97 : JETONS_ACCES, paiement.JetonsAcces du serveur ; plus pour les appels). */
const JETONS_ACCES = 10;

/**
 * D42-97 : un lot de JETONS_ACCES jetons anonymes : le premier dans « Authorization:
 * PrivateToken » (RFC 9577), les autres dans le champ « jetons » du corps.
 */
function jetonsAcces(h: Record<string, string>, body: Obj, jetons: readonly string[]): void {
  if (jetons.length !== JETONS_ACCES || !jetons.every((j) => /^[A-Za-z0-9_-]{472}$/.test(j))) throw new Error("jeton_invalide");
  h.Authorization = `PrivateToken token=${jetons[0]}`;
  body.jetons = jetons.slice(1);
}

/** POST /api/rooms/settings (créateur) : places et/ou renouvellement (preuve anti-robot). */
export async function reglages(
  n: Net,
  jGestion: Uint8Array,
  r: { maxMembers?: number; renouvelerH?: 1 | 6 | 12 | 24 | 72 | 168; preuve?: PreuveRobot; jetonsAnonymes?: readonly string[] },
): Promise<{ maxMembers: number; expiresInS: number; depuis: number }> {
  const body: Obj = {};
  if (r.maxMembers !== undefined) body.max_members = r.maxMembers;
  if (r.renouvelerH !== undefined) Object.assign(body, { renouveler_h: r.renouvelerH }, r.preuve ?? {});
  const h: Record<string, string> = { "X-Shh-Manage": cle(jGestion) };
  // Renouvellement : jetons anonymes Plus ou Pro (D42-64, D42-97 : comme l'ouverture des appels).
  if (r.renouvelerH !== undefined && r.jetonsAnonymes !== undefined) jetonsAcces(h, body, r.jetonsAnonymes);
  const o = await appel(n, "POST", "/settings", h, body);
  return { maxMembers: entier(o, "max_members"), expiresInS: entier(o, "expires_in_s"), depuis: entier(o, "depuis") };
}

/**
 * POST /api/rooms/exclude (créateur) : exclusion d'une arrivée (`seat`, `nonce`) ou nouvelle
 * invitation seule ; nouvelle `K_accès_s'` en en-tête, nouvelle preuve et nouveaux paramètres
 * d'Argon2id dans le corps.
 */
export async function exclure(
  n: Net,
  jGestion: Uint8Array,
  r: {
    siege?: number;
    nonce?: Uint8Array;
    r: number;
    kAccesNouvelle: Uint8Array;
    vPreuve: Uint8Array;
    salt: Uint8Array;
    kdfOps: number;
    kdfMem: number;
    /** Salon à entrée libre (D42-113) : description de G', son rang et les colis des restants. */
    entree?: { rD: number; description: Uint8Array; colis: readonly ColisDepot[] };
  },
): Promise<void> {
  const body: Obj = { r: r.r, proof_v: cle(r.vPreuve), salt: b64u(r.salt as Bytes), kdf_ops: r.kdfOps, kdf_mem: r.kdfMem };
  if (r.siege !== undefined && r.nonce) Object.assign(body, { seat: r.siege, nonce_arrivee: b64u(r.nonce as Bytes) });
  if (r.entree) {
    const e = r.entree;
    if (!Number.isSafeInteger(e.rD) || e.description.length !== TAILLE_DESCRIPTION || e.colis.some((c) => c.colis.length !== TAILLE_COLIS || c.nonce.length !== 16)) {
      throw new Error("argument_invalide");
    }
    Object.assign(body, {
      r_d: e.rD,
      description: b64u(e.description as Bytes),
      parcels: e.colis.map((c) => ({ seat: c.siege, nonce_arrivee: b64u(c.nonce as Bytes), parcel: b64u(c.colis as Bytes) })),
    });
  }
  await appel(n, "POST", "/exclude", { "X-Shh-Manage": cle(jGestion), "X-Shh-Access-New": cle(r.kAccesNouvelle) }, body);
}

// --- Entrée libre (D42-113 ; serveur : handlers_salon_entree.go) ----------------------
// Tout ce qui passe ici est chiffré (description) ou public (clés de retour, colis HPKE).

/** Tailles fixes (moteur : description.rs, retour.rs ; serveur : salon/entree.go). */
export const TAILLE_DESCRIPTION = 65536;
export const TAILLE_CLE_RETOUR = 1312;
export const TAILLE_COLIS = 1236;

export type ColisDepot = { siege: number; nonce: Uint8Array; colis: Uint8Array };

/** PUT /api/rooms/description : dépôt de la description scellée et de son rang R_d. */
export async function decrireDeposer(n: Net, jeton: string, rD: number, blob: Uint8Array): Promise<void> {
  if (!Number.isSafeInteger(rD) || rD < 0 || blob.length !== TAILLE_DESCRIPTION) throw new Error("argument_invalide");
  await appel(n, "PUT", "/description", { "X-Shh-Membre": jeton }, { r_d: rD, description: b64u(blob as Bytes) });
}

/** GET /api/rooms/description : R_d et la description scellée ; aucune (204) : null. */
export async function decrireLire(n: Net, jeton: string): Promise<{ rD: number; blob: Bytes } | null> {
  const r = await requete(n, "GET", "/description", { "X-Shh-Membre": jeton });
  if (r.status === 204) return null;
  const o = await lireReponse(r);
  return { rD: entier(o, "r_d"), blob: octets(o, "description", TAILLE_DESCRIPTION) };
}

/** PUT /api/rooms/return-key : clé de retour signée de ce membre (1 312 octets). */
export async function cleRetourDeposer(n: Net, jeton: string, cleSignee: Uint8Array): Promise<void> {
  if (cleSignee.length !== TAILLE_CLE_RETOUR) throw new Error("argument_invalide");
  await appel(n, "PUT", "/return-key", { "X-Shh-Membre": jeton }, { key: b64u(cleSignee as Bytes) });
}

/** GET /api/rooms/return-keys (créateur) : clés de retour des sièges occupés. */
export async function clesRetour(n: Net, jGestion: Uint8Array): Promise<{ siege: number; nonce: Bytes; cle: Bytes }[]> {
  const o = await appel(n, "GET", "/return-keys", { "X-Shh-Manage": cle(jGestion) });
  const l = o.keys;
  if (!Array.isArray(l) || l.length > PLACES_MAX) throw invalide();
  return l.map((x: unknown) => {
    if (typeof x !== "object" || x === null) throw invalide();
    const e = x as Obj;
    const siege = entier(e, "seat");
    if (siege >= PLACES_MAX) throw invalide();
    return { siege, nonce: octets(e, "nonce_arrivee", 16), cle: octets(e, "key", TAILLE_CLE_RETOUR) };
  });
}

/** GET /api/rooms/parcel : colis de rotation de ce membre ; aucun : SalonError 404 no_parcel. */
export async function colisLire(n: Net, jeton: string): Promise<Bytes> {
  return octets(await appel(n, "GET", "/parcel", { "X-Shh-Membre": jeton }), "parcel", TAILLE_COLIS);
}

// --- Pièces (serveur : handlers_salon_pieces.go) --------------------------------------

/** POST /api/rooms/attachments : identifiant de la pièce (16 octets) et jeton d'envoi signé. */
export async function creerPiece(n: Net, jeton: string, bucket: number, vocal: boolean): Promise<{ piece: Bytes; envoi: string }> {
  const o = await appel(n, "POST", "/attachments", { "X-Shh-Membre": jeton }, { bucket, vocal });
  const t = o.upload_token;
  if (typeof t !== "string" || t.length < 20 || /\s/.test(t)) throw invalide();
  return { piece: octets(o, "piece", 16), envoi: t };
}

async function brut(n: Net, method: "GET" | "PUT" | "POST", path: string, headers: Record<string, string>, body?: BodyInit, signal?: AbortSignal): Promise<Response> {
  try {
    return await n.fetch(n.origin + "/api/rooms" + path, { method, headers, body, signal, credentials: "same-origin", redirect: "error", cache: "no-store" });
  } catch {
    throw new Error("reseau");
  }
}

/** PUT /api/rooms/attachments/segments/{n} : segment entier (jeton d'envoi en Bearer). */
export async function envoyerSegment(n: Net, envoi: string, seg: number, corps: Uint8Array<ArrayBuffer>): Promise<void> {
  const r = await brut(n, "PUT", `/attachments/segments/${seg}`, { Authorization: `Bearer ${envoi}`, "Content-Type": "application/octet-stream" }, corps);
  if (r.status !== 204) await lireReponse(r);
}

/** POST /api/rooms/attachments/finalize : la pièce est prête (aucun bourrage demandé au serveur). */
export async function finaliserPiece(n: Net, envoi: string): Promise<void> {
  await lireReponse(await brut(n, "POST", "/attachments/finalize", { Authorization: `Bearer ${envoi}`, "Content-Type": "application/json" }, JSON.stringify({ fill_from: 0, fill_to: 0 })));
}

/**
 * POST /api/rooms/attachments/resume : après un redémarrage du serveur (ancien jeton d'envoi
 * refusé en 404), l'auteur reprend l'envoi de sa pièce par son jeton de membre (D42-32) : jeton
 * d'envoi neuf ; `prete` : finalisée avant le redémarrage, rien à renvoyer. 404 : pièce perdue.
 */
export async function reprendrePiece(n: Net, jeton: string, piece: Uint8Array): Promise<{ envoi: string; prete: boolean }> {
  const o = await lireReponse(await brut(n, "POST", "/attachments/resume", { "X-Shh-Membre": jeton, "X-Shh-Piece": b64u(piece as Bytes) }));
  const t = o.upload_token;
  if (typeof t !== "string" || t.length < 20 || /\s/.test(t) || typeof o.prete !== "boolean") throw invalide();
  return { envoi: t, prete: o.prete };
}

/** GET /api/rooms/attachments/segments/{n} : segment chiffré d'une pièce (404 : pièce indisponible). */
export async function lireSegment(n: Net, jeton: string, piece: Uint8Array, seg: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (signal?.aborted) throw new SalonError(0, "abandon");
  const r = await brut(n, "GET", `/attachments/segments/${seg}`, { "X-Shh-Membre": jeton, "X-Shh-Piece": b64u(piece as Bytes) }, undefined, signal);
  if (!r.ok) await lireReponse(r);
  try {
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    throw new Error("reseau");
  }
}

/** Corps de la création (POST /api/rooms) ; les en-têtes sont posés par account/api.ts. */
export type CorpsCreation = {
  ttl_hours: 1 | 6 | 12 | 24 | 72 | 168;
  max_members: number;
  /** Toujours false : ancien réglage, ignoré par le serveur depuis D42-62 ; envoyé pour les serveurs d'avant, qui l'exigeaient. */
  members_can_destroy: false;
  salt: string;
  kdf_ops: number;
  kdf_mem: number;
  proof_v: string;
  altcha: string;
  hp: "";
  shown_at: string;
};
