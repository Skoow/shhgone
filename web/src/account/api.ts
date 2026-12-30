// Couche HTTP du compte (conception compte §8.6, §21.6.2 ; serveur : server/internal/api/
// handlers_compte.go). SEUL fichier du compte qui fait des requêtes, et seul fichier du site qui
// écrit l'en-tête X-Shh-Session (source-rules.test.ts) :
// - toutes les routes sont sous /api/account/, sauf supprimerIdentite, sans session ; le jeton de
//   session ne part vers aucune autre route ;
// - JSON strict : clés exactes, jamais `null` (le serveur le refuse), secrets en base64url sans
//   bourrage ; rien dans l'URL ; credentials: "same-origin" (témoin de préproduction seulement, retiré par
//   Caddy), sans redirection ;
// - un seul essai : aucune route du compte n'est rejouée d'elle-même (une écriture de
//   coffre ou une connexion ne se renvoient qu'à la demande de l'écran).
// Erreurs : CompteError (code du serveur, date, gen, Retry-After) ; coupure
// réseau : Error("reseau") ; réponse 2xx mal formée : Error("reponse_invalide").
import { b64u, unb64u } from "../engine/pure";
import { signalerMaintenance } from "../maintenance/signal";
import { sansSortiePrf } from "./webauthn";
import type { SignatureAppareil } from "./appareil";

export type Net = { origin: string; fetch: typeof fetch };

/** Le serveur du site (même origine) et le fetch du navigateur. */
export function netParDefaut(): Net {
  return { origin: globalThis.location?.origin ?? "", fetch: (...a) => globalThis.fetch(...a) };
}

/** Refus `banni` (403) : de quoi contester ; `efface` (jour) tant que le compte n'est pas effacé (D42-167). */
export type Ban = { id: string; motif: number; efface?: string };

export class CompteError extends Error {
  readonly gen?: number;
  readonly retryAfterS?: number;
  /** Refus `demande_en_cours` (409) et `pause_appareil` (403) : fin, secondes Unix (D42-119). */
  readonly fin?: number;
  readonly ban?: Ban;
  constructor(
    readonly status: number,
    readonly code: string,
    extra: { gen?: number; retryAfterS?: number; fin?: number; ban?: Ban } = {},
  ) {
    super(code);
    Object.assign(this, extra);
  }
}

const invalide = () => new Error("reponse_invalide");
type Obj = Record<string, unknown>;
type Bytes = Uint8Array<ArrayBuffer>;

/** Octets en base64url de longueur exacte (`n`), ou de toute longueur (`n` absent). */
function octets(o: Obj, k: string, n?: number): Bytes {
  const v = o[k];
  if (typeof v !== "string") throw invalide();
  let b: Bytes;
  try {
    b = unb64u(v);
  } catch {
    throw invalide();
  }
  if (n !== undefined && b.length !== n) throw invalide();
  return b;
}
function entier(o: Obj, k: string): number {
  const v = o[k];
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw invalide();
  return v as number;
}
/** Jeton de session ou d'étape : 32 octets, gardé tel quel (base64url, 43 caractères). */
function jeton(o: Obj, k: string): string {
  octets(o, k, 32);
  return o[k] as string;
}

function banDe(j: Obj): Ban | undefined {
  const { id, motif, efface } = j;
  if (typeof id !== "string" || !/^B(-[0-9A-Z]{4}){2}-[0-9A-Z]{5}$/.test(id)) return;
  if (!Number.isSafeInteger(motif) || (motif as number) < 1 || (motif as number) > 10) return;
  if (efface === undefined) return { id, motif: motif as number };
  return typeof efface === "string" && /^\d{4}-\d\d-\d\d$/.test(efface) ? { id, motif: motif as number, efface } : undefined;
}

/** Erreur d'une réponse non 2xx (aussi pour e2e/client/api.ts, routes de l'annuaire). */
export async function erreur(r: Response): Promise<CompteError> {
  let j: Obj = {};
  try {
    const v: unknown = await r.json();
    if (typeof v === "object" && v !== null) j = v as Obj;
  } catch {
    // corps absent ou non JSON
  }
  signalerMaintenance(r.status, j);
  const int = (x: unknown) => (Number.isSafeInteger(x) ? (x as number) : undefined);
  const ra = r.headers.get("Retry-After")?.trim() ?? "";
  const retryAfterS = int(j.retry_after_s) ?? (/^\d{1,9}$/.test(ra) ? Number(ra) : undefined);
  return new CompteError(r.status, typeof j.error === "string" ? j.error : `http_${r.status}`, {
    gen: int(j.gen),
    retryAfterS,
    fin: j.error === "demande_en_cours" || j.error === "pause_appareil" ? int(j.fin) : undefined,
    ban: j.error === "banni" ? banDe(j) : undefined,
  });
}

/** Réseau figé : au-delà, la requête compte comme une coupure (« reseau ») ; un coffre fait jusqu'à 256 Kio. */
const DELAI_MS = 30_000;
const DELAI_COFFRE_MS = 120_000;

type Opts = { session?: string; body?: Obj; keepalive?: boolean };

const appel = (n: Net, method: "GET" | "POST" | "PUT", route: string, opts?: Opts) => requete(n, method, `/api/account${route === "" ? "" : "/" + route}`, opts);

async function lireTexte(n: Net, method: "GET" | "POST" | "PUT", chemin: string, opts: Opts = {}): Promise<string> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.session !== undefined) headers["X-Shh-Session"] = opts.session;
  let r: Response;
  try {
    r = await n.fetch(n.origin + chemin, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(chemin.startsWith("/api/account/vault/") ? DELAI_COFFRE_MS : DELAI_MS),
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  } catch {
    throw new Error("reseau");
  }
  if (!r.ok) throw await erreur(r);
  try {
    return await r.text();
  } catch {
    throw new Error("reseau");
  }
}

async function requete(...args: Parameters<typeof lireTexte>): Promise<Obj> {
  const t = await lireTexte(...args);
  try {
    const v: unknown = JSON.parse(t);
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw invalide();
    return v as Obj;
  } catch {
    throw invalide();
  }
}

// --- Preuve anti-robot, cérémonies ---------------------------------------------------------------

/**
 * Preuve anti-robot ALTCHA, exigée par connexion/fin (après le geste) et recup (décision du
 * 26 novembre).
 */
export type Preuve = { altcha: string; hp: string; shown_at: string };
/** Champs anti-robot d'une requête : jamais d'autres champs que ceux de la preuve. */
const champsPreuve = (p: Preuve) => ({ altcha: p.altcha, hp: p.hp, shown_at: p.shown_at });

/** Options WebAuthn (JSON niveau 3) et étape qui porte le défi (5 min, usage unique). */
export type Ceremonie = { etape: string; options: Obj };

function ceremonie(o: Obj): Ceremonie {
  const opts = o.options;
  if (typeof opts !== "object" || opts === null || Array.isArray(opts)) throw invalide();
  return { etape: jeton(o, "etape"), options: opts as Obj };
}

/** Rien de la sortie PRF ne part : credential nettoyé ici aussi (webauthn.ts l'a déjà fait). */
const cred = (c: Obj) => sansSortiePrf(c);
const opt = (b: Bytes | null) => (b === null ? "" : b64u(b));
const appareil = (a: SignatureAppareil) => ({ cle: b64u(a.cle), sig: b64u(a.sig) });

/**
 * Nouvel appareil (D42-119, 202) : la session attend l'accord de l'appareil connu, ou `fin`
 * (secondes Unix, minuit UTC) ; `jeton` : pour device/wait, gardé en mémoire seulement.
 */
export type Attente = { attente: true; jeton: string; fin: number };
function attente(o: Obj, jt: string | null): Attente | null {
  if (o.attente !== true) return null;
  return { attente: true, jeton: jt ?? jeton(o, "jeton"), fin: entier(o, "fin") };
}

// --- Connexion, récupération -------------------------------------------------------------------

/** Enveloppes PRF d'une passkey : 0 à 4, 60 octets chacune. */
function enveloppes(o: Obj, k: string): Bytes[] {
  const l = o[k];
  if (!Array.isArray(l) || l.length > 4) throw invalide();
  return l.map((_, i) => octets(l as unknown as Obj, String(i), 60));
}

export async function connexionDebut(n: Net): Promise<Ceremonie> {
  return ceremonie(await appel(n, "POST", "signin/begin", { body: {} }));
}

/** Ce que rend une connexion par passkey : enveloppes PRF de la passkey qui a signé (0 à 4). */
export type Ouverture = { session: string; h: Bytes; credId: Bytes; enveloppes: Bytes[]; blobProfil: Bytes; genProfil: number; blobPrive: Bytes; genPrive: number };

/**
 * Fin de connexion, avec la preuve anti-robot (décision du 26 novembre) : elle part ici, APRÈS
 * le geste, jamais avec connexion/debut, chargée avant le geste.
 */
export async function connexionFin(n: Net, b: { etape: string; credential: Obj; persistante: boolean; etiquette: Bytes | null; appareil: SignatureAppareil }, p: Preuve): Promise<Ouverture | Attente> {
  const o = await appel(n, "POST", "signin/finish", { body: { etape: b.etape, credential: cred(b.credential), persistante: b.persistante, etiquette: opt(b.etiquette), ...champsPreuve(p), appareil: appareil(b.appareil) } });
  return attente(o, null) ?? ouverture(o);
}

function ouverture(o: Obj): Ouverture {
  const id = octets(o, "cred_id");
  if (id.length < 1 || id.length > 1023) throw invalide();
  return {
    session: jeton(o, "session"),
    h: octets(o, "h", 16),
    credId: id,
    enveloppes: enveloppes(o, "enveloppes"),
    blobProfil: octets(o, "blob_profil"),
    genProfil: entier(o, "gen_profil"),
    blobPrive: octets(o, "blob_prive"),
    genPrive: entier(o, "gen_prive"),
  };
}

/** Par la clé de récupération : A_r seulement (jamais R ni KEK_r) ; session récente, marquée « par la clé ». */
export type OuvertureRecup = { session: string; h: Bytes; envR: Bytes; blobProfil: Bytes; genProfil: number; blobPrive: Bytes; genPrive: number };

export async function recup(n: Net, b: { aR: Bytes; persistante: boolean; etiquette: Bytes | null; appareil: SignatureAppareil }, p: Preuve): Promise<OuvertureRecup | Attente> {
  const o = await appel(n, "POST", "recovery", { body: { a_r: b64u(b.aR), persistante: b.persistante, etiquette: opt(b.etiquette), ...champsPreuve(p), appareil: appareil(b.appareil) } });
  return attente(o, null) ?? ouvertureRecup(o);
}

function ouvertureRecup(o: Obj): OuvertureRecup {
  return {
    session: jeton(o, "session"),
    h: octets(o, "h", 16),
    envR: octets(o, "env_r", 60),
    blobProfil: octets(o, "blob_profil"),
    genProfil: entier(o, "gen_profil"),
    blobPrive: octets(o, "blob_prive"),
    genPrive: entier(o, "gen_prive"),
  };
}

/**
 * device/wait (D42-119) : encore en attente (même jeton), ou la connexion ouverte (forme de
 * connexion/fin ou de recup, selon `sorte`) ; refusée : CompteError `appareil_refuse`.
 */
export async function attendre(n: Net, jt: string, sorte: "passkey"): Promise<Ouverture | Attente>;
export async function attendre(n: Net, jt: string, sorte: "cle"): Promise<OuvertureRecup | Attente>;
export async function attendre(n: Net, jt: string, sorte: "passkey" | "cle"): Promise<Ouverture | OuvertureRecup | Attente> {
  const o = await appel(n, "POST", "device/wait", { body: { jeton: jt } });
  return attente(o, jt) ?? (sorte === "passkey" ? ouverture(o) : ouvertureRecup(o));
}

/** device/answer (D42-119) : accepter (session récente) ou refuser la demande d'un nouvel appareil. */
export async function repondre(n: Net, session: string, accepter: boolean): Promise<void> {
  await appel(n, "POST", "device/answer", { session, body: { accepter } });
}

// --- Réauthentification, passkeys, clé de récupération (session) ------------------------------

export async function reauthDebut(n: Net, session: string): Promise<Ceremonie> {
  return ceremonie(await appel(n, "POST", "reauth/begin", { session, body: { but: "compte" } }));
}

/** Session récente (5 min), liée à la passkey qui a signé ; rend ses enveloppes PRF. */
export async function reauthFin(n: Net, session: string, etape: string, credential: Obj): Promise<Bytes[]> {
  return enveloppes(await appel(n, "POST", "reauth/finish", { session, body: { but: "compte", etape, credential: cred(credential) } }), "enveloppes");
}

/** Une passkey du compte : mois d'ajout, libellé chiffré (ou aucun), synchronisable, avec enveloppe PRF. */
export type PasskeyServeur = { credId: Bytes; ajoutee: string; etiquette: Bytes | null; be: boolean; prf: boolean };

export async function passkeys(n: Net, session: string): Promise<PasskeyServeur[]> {
  const o = await appel(n, "GET", "passkeys", { session });
  if (!Array.isArray(o.passkeys)) throw invalide();
  return o.passkeys.map((v: unknown) => {
    if (typeof v !== "object" || v === null) throw invalide();
    const p = v as Obj;
    const id = octets(p, "cred_id");
    if (id.length < 1 || typeof p.ajoutee !== "string" || !MOIS.test(p.ajoutee) || typeof p.be !== "boolean" || typeof p.prf !== "boolean") throw invalide();
    const e = octets(p, "etiquette");
    if (e.length !== 0 && e.length !== 64) throw invalide();
    return { credId: id, ajoutee: p.ajoutee, etiquette: e.length === 0 ? null : e, be: p.be, prf: p.prf };
  });
}

export async function passkeysDebut(n: Net, session: string): Promise<Ceremonie> {
  return ceremonie(await appel(n, "POST", "passkeys/begin", { session, body: {} }));
}

export async function passkeysFin(n: Net, session: string, b: { etape: string; credential: Obj; env: Bytes | null; etiquette: Bytes | null }): Promise<void> {
  await appel(n, "POST", "passkeys/finish", { session, body: { etape: b.etape, credential: cred(b.credential), env: opt(b.env), etiquette: opt(b.etiquette) } });
}

/**
 * Une enveloppe PRF de plus pour la passkey liée à la session (celle qui a signé la dernière
 * assertion). Session récente exigée : 403 recent ou sans_passkey (reauth d'abord) ; 409
 * enveloppes_max à la cinquième ; la même deux fois : sans effet.
 */
export async function passkeysEnveloppe(n: Net, session: string, env: Bytes): Promise<void> {
  if (env.length !== 60) throw new Error("enveloppe_invalide");
  await appel(n, "POST", "passkeys/envelope", { session, body: { env: b64u(env) } });
}

export async function passkeysNommer(n: Net, session: string, credId: Bytes, etiquette: Bytes): Promise<void> {
  await appel(n, "POST", "passkeys/rename", { session, body: { cred_id: b64u(credId), etiquette: b64u(etiquette) } });
}

/** Session récente ; la dernière passkey : 409 derniere. */
export async function passkeysRetirer(n: Net, session: string, credId: Bytes): Promise<void> {
  await appel(n, "POST", "passkeys/remove", { session, body: { cred_id: b64u(credId) } });
}

/**
 * Env_r du compte (session ouverte ; rappel des 6 mois) : l'appareil y vérifie une clé retapée en
 * l'ouvrant lui-même ; rien de la clé n'est envoyé.
 */
export async function recupEnveloppe(n: Net, session: string): Promise<Bytes> {
  const o = await appel(n, "GET", "recovery/envelope", { session });
  return octets(o, "env_r", 60);
}

/** Nouvelle clé de récupération (session récente) : v_r et Env_r seulement ; l'ancienne ne sert plus. */
export async function recupRenouveler(n: Net, session: string, vR: Bytes, envR: Bytes): Promise<void> {
  await appel(n, "POST", "recovery/renew", { session, body: { v_r: b64u(vR), env_r: b64u(envR) } });
}

// --- État du compte (session) --------------------------------------------------------------------

/** GET /api/account : date au jour (« 2026-11-14 »). Un compte banni n'a plus de session (D42-167). */
export type EtatServeur = {
  creeLe: string;
  /**
   * Demande d'un nouvel appareil (D42-119) : par passkey ou par la clé ; fin, secondes Unix ;
   * `acceptee` : appareil accepté mais pas encore entré, se refuse encore (`demande_acceptee`).
   */
  demande: { sorte: "passkey" | "cle"; fin: number; acceptee?: true } | null;
};

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const MOIS = /^\d{4}-\d{2}$/;
function jour(o: Obj, k: string): string {
  const v = o[k];
  if (typeof v !== "string" || !JOUR.test(v)) throw invalide();
  return v;
}

export async function etat(n: Net, session: string): Promise<EtatServeur> {
  const o = await appel(n, "GET", "", { session });
  const acceptee = demandeDe(o.demande_acceptee);
  return {
    creeLe: jour(o, "cree_le"),
    demande: acceptee ? { ...acceptee, acceptee: true } : demandeDe(o.demande),
  };
}

function demandeDe(d: unknown): EtatServeur["demande"] {
  if (d === undefined || d === null) return null;
  if (typeof d !== "object" || ((d as Obj).sorte !== "passkey" && (d as Obj).sorte !== "cle")) throw invalide();
  return { sorte: (d as Obj).sorte as "passkey" | "cle", fin: entier(d as Obj, "fin") };
}

// --- Coffres, pseudo, déconnexion (session) ---------------------------------------------------

/** Coffre → segment d'adresse (adresses en anglais, D42-39). */
const SORTE = { profil: "profile", prive: "private" } as const;

export async function lireCoffre(n: Net, session: string, sorte: "profil" | "prive"): Promise<{ blob: Bytes; gen: number }> {
  const o = await appel(n, "GET", `vault/${SORTE[sorte]}`, { session });
  return { blob: octets(o, "blob"), gen: entier(o, "gen") };
}

export async function ecrireCoffre(n: Net, session: string, sorte: "profil" | "prive", ifGen: number, blob: Bytes): Promise<number> {
  return entier(await appel(n, "PUT", `vault/${SORTE[sorte]}`, { session, body: { if_gen: ifGen, blob: b64u(blob) } }), "gen");
}

/**
 * Pseudo libre ? `pseudo` : le pseudo en minuscules (seule forme envoyée : la casse affichée ne
 * quitte pas l'appareil), refusé s'il est celui d'un compte banni, quelle que soit la casse (D42-61).
 */
export async function pseudoVerifier(n: Net, session: string, pCanon: string, pseudo: string): Promise<boolean> {
  const o = await appel(n, "POST", "username/check", { session, body: { p_canon: pCanon, pseudo: pseudo.toLowerCase() } });
  if (typeof o.libre !== "boolean") throw invalide();
  return o.libre;
}

export async function changerPseudo(n: Net, session: string, pCanon: string, pseudo: string): Promise<void> {
  await appel(n, "POST", "username", { session, body: { p_canon: pCanon, pseudo: pseudo.toLowerCase() } });
}

/**
 * Nom d'appareil de la session courante (64 octets chiffrés par K_etiquette). Après une
 * connexion seulement : K_etiquette vient de K_compte, que l'appareil n'ouvre qu'avec la réponse.
 */
export async function etiquetterSession(n: Net, session: string, etiquette: Bytes): Promise<void> {
  await appel(n, "POST", "sessions/label", { session, body: { etiquette: b64u(etiquette) } });
}

/** Déconnexion : `keepalive` pour qu'elle parte même si l'onglet se ferme aussitôt. */
export async function deconnexion(n: Net, session: string): Promise<void> {
  await appel(n, "POST", "signout", { session, body: {}, keepalive: true });
}

// --- Appareils, export, suppression (session) -------------------------------------------------

/** Une session du compte (§8.5) : mois d'ajout, nom chiffré par l'appareil (ou aucun), ouverte par la clé de récupération. */
export type SessionAppareil = { sid: string; ajoutee: string; etiquette: Bytes | null; courante: boolean; persistante: boolean; parRecup: boolean };

export async function sessions(n: Net, session: string): Promise<SessionAppareil[]> {
  const o = await appel(n, "GET", "sessions", { session });
  if (!Array.isArray(o.sessions)) throw invalide();
  return o.sessions.map((v: unknown) => {
    if (typeof v !== "object" || v === null) throw invalide();
    const s = v as Obj;
    octets(s, "sid", 16);
    if (typeof s.ajoutee !== "string" || !MOIS.test(s.ajoutee) || typeof s.courante !== "boolean" || typeof s.persistante !== "boolean" || typeof s.par_recup !== "boolean") throw invalide();
    const e = octets(s, "etiquette");
    if (e.length !== 0 && e.length !== 64) throw invalide();
    return { sid: s.sid as string, ajoutee: s.ajoutee, etiquette: e.length === 0 ? null : e, courante: s.courante, persistante: s.persistante, parRecup: s.par_recup };
  });
}

export async function fermerSession(n: Net, session: string, quoi: { sid: string } | { autres: true }): Promise<void> {
  await appel(n, "POST", "sessions/close", { session, body: "sid" in quoi ? { sid: quoi.sid } : { autres: true } });
}

/** Suppression du compte (session récente). */
export async function supprimer(n: Net, session: string): Promise<void> {
  await appel(n, "POST", "delete", { session, body: {} });
}

/** Supprime une identité ajoutée par une app, par son s_boite (base64url), sans session ; inconnue : rien. */
export async function supprimerIdentite(n: Net, sBoite: string): Promise<void> {
  await requete(n, "POST", "/api/identities/delete", { body: { s_boite: sBoite } });
}

/** GET /api/account/export : ce que le serveur garde du compte, rendu tel quel (JSON) pour l'enregistrer. */
export const exporter = (n: Net, session: string): Promise<string> => lireTexte(n, "GET", "/api/account/export", { session });
