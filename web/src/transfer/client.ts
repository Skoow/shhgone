// Client de transfert : création, ouverture, destruction et suivi d'un partage
// (spec §29, §7.6, §41.14 : la création passe par le brouillon de transfer/draft.ts). Tout
// le chiffrement a lieu dans le navigateur ; le serveur ne reçoit que des
// empreintes (V_accès, V_preuve, V_gestion), K_accès, K_preuve ou S_gestion, l'enveloppe E
// (R chiffrée sous K_env) et des segments chiffrés. K_lien, le mot de passe, K_mdp, R, les
// noms et le contenu ne sortent jamais.
import { CODE_DEBIT } from "../debit";
import {
  DATA_CHUNKS,
  accessKeys,
  b64u,
  checkKdfParams,
  checkOrigin,
  contentKeysChecked,
  deriveAccess,
  forget,
  isBucketRange,
  open,
  openStream,
  parseLink,
  noPasswordKey,
  passwordKey,
  readHeader,
  SEG_PLAIN,
  segmentCount,
  segmentSize,
  chunksNeeded,
  shareId,
  unb64u,
  type GeneratedPassword,
  type Item,
  type KAcces,
  type KeepTtl,
  type KLien,
  type Manifest,
  type ParsedLink,
  type Rights,
  type SGestion,
} from "../engine";
import { MAX_OPENS, TTL_HOURS } from "../limits";
import * as api from "./api";
import { type PreparedCaptcha } from "./prepare";
import { isRiskyName, previewKindOf, safeName, type PreviewKind } from "./safety";
import { lowMemory } from "../app/env";
import { abortError } from "./upload";
import { createDraft } from "./draft";
import { segmentSource, type SegmentSource } from "./segments";

export type { Net } from "./api";
export { CATEGORIES, CATEGORIE_AUTRE, type Categorie } from "./api";
export type { PreparedCaptcha } from "./prepare";
export type { PreviewKind } from "./safety";

/**
 * Délai minimal entre la réception du défi anti-robot et la création : le serveur refuse
 * une création moins de 3 s après l'émission du défi (heure signée « shown_at »). 100 ms
 * de marge couvrent l'arrondi à la seconde côté serveur.
 */
export const CAPTCHA_MIN_MS = 3100;

export class NotFoundError extends Error {
  constructor() {
    super("introuvable");
    this.name = "NotFoundError";
  }
}

/**
 * Partage détruit par l'administration de Shhgone (404 {"error":"moderated"}, D42-77) : le
 * serveur ne le dit que pour ce lien précis. Reste un NotFoundError (tout code qui ne le
 * distingue pas le traite comme « introuvable ») ; le texte affiché est fixe, choisi par le client.
 */
export class ModeratedError extends NotFoundError {}

/**
 * Partage supprimé avant son échéance, cause connue du serveur (404 {"error":"not_found",
 * "cause":…} de `manage/status`, rendu seulement à qui a `S_gestion` ; campagne d'essais du
 * 6 décembre 2026, n° 22 et PG-6) : `wrong_password` (filet des 50 mots de passe faux),
 * `recipient`, `report`, `owner`. Reste un NotFoundError ; le texte affiché est choisi par le client.
 */
export class EndedWithCauseError extends NotFoundError {
  constructor(readonly raison: string) {
    super();
  }
}

/**
 * Contenu refusé parce qu'il a été modifié en route : enveloppe, en-tête, palier,
 * manifeste ou segment qui ne s'authentifie pas, segment tronqué. Rien n'a été affiché. Texte
 * fixe, choisi par le client : jamais confondu avec « ce lien n'existe pas ».
 */
export class CorruptError extends Error {
  constructor() {
    super("contenu_modifie");
    this.name = "CorruptError";
  }
}

export class BadPasswordError extends Error {
  constructor(readonly attemptsLeft: number) {
    super("mauvais_mot_de_passe");
    this.name = "BadPasswordError";
  }
}

/**
 * L'ouverture a lu tout son budget d'octets (403 « budget », spec §24) : il ne
 * se recharge pas. Seul un nouveau déverrouillage (qui consomme une ouverture) relit le contenu.
 */
export class ReadBudgetError extends Error {
  constructor() {
    super("budget_epuise");
    this.name = "ReadBudgetError";
  }
}

/**
 * Le partage a atteint sa limite de téléchargement (403 « egress_limit », plafond d'octets servis
 * par partage) : définitif, aucun nouvel essai, ni au déverrouillage ni pour un segment.
 */
export class EgressLimitError extends Error {
  constructor() {
    super("limite_telechargement");
    this.name = "EgressLimitError";
  }
}

/**
 * Octroi d'ouverture refusé (409 grant_invalid : expiré, ouverture
 * terminée, spec §41.4) : ni ouverture ni essai consommé ; déverrouiller sans octroi en
 * consommera une nouvelle (à dire avant).
 */
export class GrantInvalidError extends Error {
  constructor() {
    super("octroi_invalide");
    this.name = "GrantInvalidError";
  }
}

/**
 * Destruction par un destinataire refusée (409 still_open) : d'autres ouvertures
 * restent possibles ; seul le dernier destinataire, ou l'expéditeur, peut détruire. Signaler
 * reste possible (une voix).
 */
export class StillOpenError extends Error {
  constructor() {
    super("ouvertures_restantes");
    this.name = "StillOpenError";
  }
}

/**
 * Cette connexion a fait 10 mots de passe faux sur ce partage (403 {"error":"attempts"},
 * décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 22) : elle est bloquée pour
 * lui pendant retryAfterS secondes, mot de passe juste compris. Le partage, lui, n'est pas
 * supprimé. Jamais rejoué automatiquement.
 */
export class AttemptsBlockedError extends Error {
  constructor(readonly retryAfterS: number) {
    super("essais_bloques");
    this.name = "AttemptsBlockedError";
  }
}

/** Plus de 20 retours pour cette ouverture (403 reopen_limit, 429 avant le 6 décembre ; MaxReopens côté serveur) : une nouvelle sera comptée. */
export class ReopenLimitError extends Error {
  constructor() {
    super("trop_de_rechargements");
    this.name = "ReopenLimitError";
  }
}

/**
 * Refus 429 : réessayer dans retryAfterS secondes. `code` : code JSON du serveur ; « rate » (`debit`)
 * est la limite générale des requêtes de la connexion (décision du propriétaire du 7 décembre).
 */
export class LimitError extends Error {
  constructor(
    readonly retryAfterS: number,
    readonly code: string = "limit",
  ) {
    super("limite");
    this.name = "LimitError";
  }
  /** Limite générale des requêtes de la connexion (429 « rate »). */
  get debit(): boolean {
    return this.code === CODE_DEBIT;
  }
}

/**
 * Le serveur a répondu 5xx après tous les essais (tâche UP) : page « erreur du serveur », ou
 * « maintenance » pour 503 {"error":"frozen"} (drapeau d'exploitation, `shhdrop admin freeze`).
 * Texte fixe : un serveur ne peut pas faire afficher un message choisi par lui.
 */
export class ServerError extends Error {
  constructor(readonly maintenance: boolean) {
    super(maintenance ? "maintenance" : "serveur");
    this.name = "ServerError";
  }
}

const isNetwork = (e: unknown) => e instanceof Error && e.message === "reseau";

// Erreurs côté destinataire et gestion (openShare, destroyShare, shareStatus, fetchMeta) :
// coupure persistante → Error("reseau") ; 429 « budget » → ReadBudgetError (définitif,
// sans nouvel essai) ; 403 « egress_limit » → EgressLimitError (définitif) ; autre 429 →
// LimitError ; mauvais mot de passe →
// BadPasswordError ; 5xx → ServerError (texte fixe) ; contenu modifié (paquet corrompu, segment
// tronqué) → CorruptError ; tout le reste (404, paramètres KDF refusés, réponse
// invalide, autre code) → NotFoundError : rien d'exploitable
// n'est montré, et un serveur malveillant ne peut pas faire afficher un message choisi par lui.
function readerError(e: unknown): Error {
  if (
    e instanceof BadPasswordError ||
    e instanceof LimitError ||
    e instanceof NotFoundError ||
    e instanceof ReadBudgetError ||
    e instanceof EgressLimitError ||
    e instanceof ServerError ||
    e instanceof GrantInvalidError ||
    e instanceof ReopenLimitError ||
    e instanceof AttemptsBlockedError ||
    e instanceof CorruptError
  )
    return e;
  if (isNetwork(e)) return e as Error;
  if (e instanceof Error && e.message === "paquet_corrompu") return new CorruptError();
  if (e instanceof Error && e.message === "argon2_echec") return e; // mémoire de l'appareil insuffisante
  if (api.isBudget(e)) return new ReadBudgetError();
  if (api.isEgressLimit(e)) return new EgressLimitError();
  if (e instanceof api.HttpError) {
    if (e.status === 404 && e.code === "moderated") return new ModeratedError();
    if (e.status === 404 && e.code === "not_found" && e.raison !== undefined) return new EndedWithCauseError(e.raison);
    if (e.status === 409 && e.code === "grant_invalid") return new GrantInvalidError();
    if ((e.status === 403 || e.status === 429) && e.code === "reopen_limit") return new ReopenLimitError();
    if (e.status === 403 && e.code === "attempts") return new AttemptsBlockedError(e.retryAfterS ?? 86_400);
    if (e.status >= 500 && e.status <= 599) return new ServerError(e.status === 503 && e.code === "frozen");
    if (e.status === 429) return new LimitError(e.retryAfterS ?? 60, e.code);
    if (e.status === 403 && e.code === "bad_password" && e.attemptsLeft !== undefined) return new BadPasswordError(e.attemptsLeft);
  }
  return new NotFoundError();
}

// Destruction et état (destroyShare, shareStatus, Opened.destroy) : comme readerError, sauf
// qu'un refus HTTP autre que 404 ou 410 (403 d'un pare-feu, 400, 405, 413…) n'est pas
// « introuvable ». Sinon l'écran dirait « supprimé » alors que le partage existe encore.
// Texte fixe (ServerError) : l'écran propose de réessayer.
function destroyError(e: unknown): Error {
  if (e instanceof api.HttpError && e.status === 409 && e.code === "still_open") return new StillOpenError();
  if (e instanceof api.BadResponse) return new ServerError(false);
  const mapped = readerError(e);
  if (mapped instanceof NotFoundError && e instanceof api.HttpError && e.status !== 404 && e.status !== 410) return new ServerError(false);
  return mapped;
}

// Erreurs côté expéditeur (createShare, prepareCaptcha) : 404 → NotFoundError (envoi échu),
// 429 → LimitError, autre code HTTP → Error(code du serveur) ; le reste tel quel
// (Error("reseau"), AbortError, erreurs locales).
export function senderError(e: unknown): unknown {
  if (e instanceof api.HttpError) {
    if (e.status === 404) return new NotFoundError();
    if (e.status === 429) return new LimitError(e.retryAfterS ?? 60, e.code);
    return new Error(e.code);
  }
  return e;
}

export async function guarded<T>(f: () => Promise<T>, map: (e: unknown) => unknown): Promise<T> {
  try {
    return await f();
  } catch (e) {
    throw map(e);
  }
}

/**
 * Analyse un lien et vérifie qu'il vise l'origine attendue (celle du site, en pratique
 * location.origin) : un lien vers une autre origine, ou avec identifiants, enverrait
 * K_accès, K_preuve ou S_gestion à un autre serveur → Error("lien_invalide").
 * Une origine attendue mal formée → Error("origine_invalide").
 */
async function parseFor(link: string, expectedOrigin: string): Promise<ParsedLink> {
  const origin = checkOrigin(expectedOrigin);
  const p = await parseAtBase(link);
  if (p.origin !== origin) throw new Error("lien_invalide");
  return p;
}

/**
 * Base de l'application (« / », « /shhgone/ » en démo), lue à l'appel. createShare rend des
 * liens qui la portent (option `base`) : les fonctions de lecture les acceptent donc, en plus
 * de la racine (forme rendue par app/link.ts:readLink). Aucun autre chemin : l'ancien format
 * « /s/<id>#… » reste refusé (scan de sécurité, F2).
 */
function appBase(): string {
  const b = import.meta.env?.BASE_URL;
  return typeof b === "string" && b !== "" ? b : "/";
}

async function parseAtBase(link: string): Promise<ParsedLink> {
  try {
    return await parseLink(link);
  } catch (e) {
    const base = appBase();
    if (base === "/") throw e;
    return parseLink(link, base);
  }
}

type ShareLink = Extract<ParsedLink, { kind: "s" }>;

async function parseShare(link: string, expectedOrigin: string): Promise<ShareLink> {
  const p = await parseFor(link, expectedOrigin);
  if (p.kind !== "s") throw new Error("lien_invalide");
  return p;
}


/** Preuve anti-robot : preuve de travail ALTCHA (charge utile base64), la seule (le repli reCAPTCHA, jamais construit, est retiré). */
export type CaptchaProof = { kind: "pow"; payload: string };

export type CreateOpts = api.Net & {
  /**
   * Base de dépôt des liens rendus (« / » par défaut ; « /shhgone/ » pour la démo, soit
   * import.meta.env.BASE_URL). Le lien vaut `${origin}${base}#<K_lien>` (spec §32).
   */
  base?: string;
  /** Heures : 1, 6, 12, 24 (gratuit) ; aussi 48, 72 (Plus) et 168 (Pro), vérifiées par le brouillon (limitesDe). */
  ttlHours: number;
  maxOpens: number;
  /**
   * Mot de passe généré (generatePassword, 11 caractères, seule forme acceptée : D41-15), ou null
   * pour un partage SANS mot de passe (D42-28, désactivé par défaut) : lien « #l », K_sans à la
   * place de K_mdp ; le serveur reçoit les mêmes champs (sel, paramètres, V_preuve, E).
   */
  password: GeneratedPassword | string | null;
  /** Droits du destinataire (spec §34), dans le manifeste chiffré. Par défaut « enregistrer ». */
  rights?: Rights;
  /** Durée de garde dans le coffre, obligatoire avec rights « coffre » et seulement avec lui. */
  keepTtlH?: KeepTtl;
  /**
   * Nom du partage, facultatif : dans le manifeste chiffré, nettoyé par le moteur
   * (cleanTitle) ; « titre_trop_long » au-delà de TITLE_MAX points de code après nettoyage.
   */
  title?: string;
  /**
   * Résout le défi (objet renvoyé par GET /api/captcha, sans shown_at). Doit
   * s'arrêter lui-même sur `signal` (Worker) ; createShare n'attend plus sa réponse après
   * une annulation.
   */
  solveCaptcha: (challenge: unknown) => Promise<CaptchaProof>;
  /**
   * Défi récupéré à l'avance (prepareCaptcha) et sa preuve en cours de calcul : utilisés
   * s'il reste plus de 15 s de validité (et une seule fois), sinon nouveau défi et solveCaptcha.
   */
  prepared?: { cap: PreparedCaptcha; proof: Promise<CaptchaProof> };
  /** Segments acquittés (done, total). */
  onProgress?: (done: number, total: number) => void;
  /** Octets chiffrés envoyés : maximum atteint (monotone), jusqu'au total exact du palier. */
  onBytes?: (sent: number, total: number) => void;
  /** Un PUT de segment ou finalize a échoué : nouvel essai dans inMs (ou dès l'événement `online`). */
  onRetry?: (r: { attempt: number; inMs: number; offline: boolean }) => void;
  /** Attendue avant chaque segment (pause). L'échéance SERVER_STALL_MS continue de courir. */
  pause?: () => Promise<void> | void;
  /** Annulation à tout moment → DOMException("AbortError") ; un partage déjà créé est détruit (keepalive). */
  signal?: AbortSignal;
};

/** Validité minimale d'un défi préparé pour être utilisé. */
export const PREPARED_MIN_LEFT_MS = 15_000;

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** Attend `p`, mais rejette en AbortError dès l'annulation (p continue, son échec est absorbé). */
export function abortable<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) return p;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    if (signal.aborted) onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/** Attente interruptible : AbortError sur `signal` ; fin anticipée sur l'événement `online` si `wakeOnline`. */
export function sleep(ms: number, signal?: AbortSignal, wakeOnline = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const g = globalThis as { addEventListener?: typeof addEventListener; removeEventListener?: typeof removeEventListener };
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener("abort", onAbort);
      if (wakeOnline) g.removeEventListener?.("online", onOnline);
    };
    const onOnline = () => {
      done();
      resolve();
    };
    const onAbort = () => {
      done();
      reject(abortError());
    };
    const t = setTimeout(onOnline, ms);
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    if (wakeOnline) g.addEventListener?.("online", onOnline);
  });
}

const retryable = (e: unknown) =>
  e instanceof TypeError || isNetwork(e) || (e instanceof api.HttpError && (e.status >= 500 || e.status === 429));

/** Jetons de lecture repris au plus par ouverture après un redémarrage du serveur (D42-31). */
export const REFRESH_MAX = 3;

/**
 * Budget de coupure d'une étape de l'envoi (PUT de segment, finalize) : chaque essai est un
 * seul appel ; coupure, 5xx ou 429 → nouvel essai après 1, 2, 4, 8, 16 puis 30 s
 * (retry_after_s d'une 429 respecté ; essai immédiat sur `online`), tant que l'essai suivant
 * part avant l'échéance `deadline` (dernier segment acquitté + SERVER_STALL_MS). Un essai en
 * cours à l'échéance est interrompu. Au-delà : Error("reseau"), sauf une 429 dont l'attente dépasse
 * l'échéance (quota du jour), rendue telle quelle. Les autres erreurs passent.
 */
export async function withBudget<T>(deadline: number, o: Pick<CreateOpts, "signal" | "onRetry">, step: (signal: AbortSignal, attempt: number) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    throwIfAborted(o.signal);
    const ac = new AbortController();
    const stop = () => ac.abort();
    const timer = setTimeout(stop, Math.max(0, deadline - Date.now()));
    o.signal?.addEventListener("abort", stop, { once: true });
    try {
      return await step(ac.signal, attempt);
    } catch (e) {
      throwIfAborted(o.signal);
      if (ac.signal.aborted) throw new Error("reseau"); // échéance atteinte pendant l'essai
      if (!retryable(e)) throw e;
      let inMs = Math.min(30_000, 1000 * 2 ** (attempt - 1));
      if (e instanceof api.HttpError && e.status === 429 && e.retryAfterS !== undefined) inMs = Math.max(inMs, e.retryAfterS * 1000);
      // Attente demandée par le serveur au-delà de l'échéance (quota du jour : jusqu'à minuit) :
      // c'est une limite, pas une coupure ; le refus passe tel quel (LimitError pour la page).
      if (Date.now() + inMs >= deadline) throw e instanceof api.HttpError && e.status === 429 ? e : new Error("reseau");
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      o.onRetry?.({ attempt, inMs, offline });
      await sleep(inMs, o.signal, true);
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", stop);
    }
  }
}

export function proofFields(p: CaptchaProof): { altcha: string } {
  if (p?.kind === "pow" && typeof p.payload === "string") return { altcha: p.payload };
  throw new Error("preuve_invalide");
}

/**
 * Crée un partage en une fois (spec §41.14) : brouillon créé, fichiers chiffrés chacun sous sa
 * clé et envoyés, puis finalisation (R, sel, Argon2id, enveloppe, manifeste). Même contrat que
 * l'envoi dès l'ajout du composeur (transfer/draft.ts), sans création en arrière-plan. Un échec
 * ou une annulation détruit le brouillon (au mieux, en keepalive).
 */
export async function createShare(
  origin: string,
  items: Item[],
  o: CreateOpts,
): Promise<{ link: string; manage: string; expiresInS: number; title?: string }> {
  checkOrigin(origin);
  if (!(TTL_HOURS as readonly number[]).includes(o.ttlHours)) throw new Error("duree_invalide");
  if (!Number.isInteger(o.maxOpens) || o.maxOpens < 1 || o.maxOpens > MAX_OPENS) throw new Error("ouvertures_invalides");
  o.prepared?.proof.catch(() => undefined);
  throwIfAborted(o.signal);
  if (items.length === 0) throw new Error("vide");
  // Refus locaux avant toute requête : place (spec §41.14, empaquetage contigu, campagne d'essais n° 23).
  const sizes = items.map((it) => (it.data instanceof Uint8Array ? it.data.byteLength : it.data.size));
  if (chunksNeeded(sizes) > DATA_CHUNKS) throw new Error("trop_gros");
  const list = items.map((item, i) => {
    // Copie d'un Uint8Array dans un Blob : l'appelant ne peut plus le modifier ensuite.
    const data = item.kind === "file" && item.data instanceof Uint8Array ? new Blob([item.data]) : item.data;
    return { id: String(i), item: { ...item, data } };
  });
  const d = createDraft(origin, { fetch: o.fetch, retryDelayMs: o.retryDelayMs, upload: o.upload });
  d.sync(list.filter((x) => x.item.kind === "file").map((x) => ({ id: x.id, data: x.item.data as Blob })));
  try {
    return await d.finalize(list, o);
  } catch (e) {
    await d.abandon();
    throw e;
  }
}

/**
 * A10 : meta lu à l'arrivée (fetchMeta), repris par l'ouverture qui suit de peu (au plus
 * META_REUSE_MS, même partage, même octroi, une seule fois) : un aller-retour de moins à
 * l'Entrée. Rien de secret ici : le meta vient du serveur (sel, KDF, palier) et le partage est
 * désigné par SHA-256(K_accès). Un partage échu entre-temps est refusé par unlock.
 */
export const META_REUSE_MS = 30_000;
let recentMeta: { tag: string; grant: string; at: number; m: api.Meta } | undefined;
/** Clé du meta gardé : l'octroi, ou « créateur » (un autre meta : « draining » lisible). */
const cleMeta = (grant: string | undefined, gestion: SGestion | undefined) => (gestion ? "createur" : (grant ?? ""));
const metaTag = async (kAcces: Uint8Array<ArrayBuffer>) => b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", kAcces)));
/** Oublie le meta gardé (tests ; aucun usage requis ailleurs : il échoit seul). */
export function forgetMeta(): void {
  recentMeta = undefined;
}
async function metaFor(c: api.Ctx, kAcces: KAcces, grant: string | undefined, gestion?: SGestion): Promise<api.Meta> {
  const r = recentMeta;
  recentMeta = undefined;
  if (r && performance.now() - r.at <= META_REUSE_MS && r.grant === cleMeta(grant, gestion) && r.tag === (await metaTag(kAcces))) return r.m;
  return api.meta(c, kAcces, grant, gestion);
}

export async function fetchMeta(
  link: string,
  expectedOrigin: string,
  net?: api.Net,
  grant?: string,
  gestion?: string,
): Promise<{ expiresInS: number; opensLeft: number }> {
  const g = gestion ? await parseFor(gestion, expectedOrigin) : undefined;
  if (g && g.kind !== "m") throw new Error("lien_invalide");
  const sGestion = g?.kind === "m" ? g.sGestion : undefined;
  const p = await parseShare(link, expectedOrigin);
  try {
    return await guarded(async () => {
      const { kAcces } = await deriveAccess(p.kLien);
      try {
        const m = await api.meta(api.ctx(p.origin, net), kAcces, grant, sGestion);
        recentMeta = { tag: await metaTag(kAcces), grant: cleMeta(grant, sGestion), at: performance.now(), m };
        return { expiresInS: m.expiresInS, opensLeft: m.opensLeft };
      } finally {
        kAcces.fill(0);
      }
    }, readerError);
  } finally {
    p.kLien.fill(0); // K_lien ne sert plus ici (comme grantTag)
  }
}

/**
 * Étiquette d'un partage entre onglets (spec §41.4) : SHA-256(K_accès) tronqué à 16 octets,
 * en base64url (22 caractères). Ne révèle ni K_lien ni K_accès ; sert seulement à demander à
 * un autre onglet s'il détient un octroi pour ce partage.
 */
export async function grantTag(link: string, expectedOrigin: string): Promise<string> {
  const p = await parseShare(link, expectedOrigin);
  const { kAcces } = await deriveAccess(p.kLien);
  p.kLien.fill(0);
  try {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", kAcces as Uint8Array<ArrayBuffer>));
    return b64u(h.subarray(0, 16));
  } finally {
    kAcces.fill(0);
  }
}

/**
 * K_env, K_preuve et V_preuve à partir de meta, en refusant tout paramètre douteux du
 * serveur (palier, nombre de segments, sel, Argon2id). K_mdp est mise à zéro ici.
 */
async function keysFromMeta(kLien: KLien, m: api.Meta, password: string | null) {
  // D42-99 : tout nombre de morceaux de 1 à READ_MAX_BUCKET (taille réelle sans bourrage, ou
  // palier d'un partage d'avant, payant compris) ; le lecteur le revérifie sur le manifeste.
  if (!isBucketRange(m.bucket) || m.segments !== segmentCount(m.bucket)) {
    throw new api.BadResponse();
  }
  // Sel et paramètres Argon2id vérifiés même sans mot de passe : le serveur les rend pour tout
  // partage (il ne sait pas lequel n'en a pas, D42-28) ; une réponse mal formée reste refusée.
  checkKdfParams(m.kdf); // le minimum est imposé par le navigateur, pas par le serveur
  let salt: Uint8Array<ArrayBuffer>;
  try {
    salt = unb64u(m.salt);
  } catch {
    throw new api.BadResponse();
  }
  if (salt.length !== 16) throw new api.BadResponse();
  // Partage sans mot de passe (lien « #l », D42-28) : K_sans = HKDF(K_lien, « shhdrop/v2/sans-mdp »)
  // à la place de K_mdp, sans Argon2id ; le sel lu n'y entre pas.
  const kMdp = password === null ? await noPasswordKey(kLien) : await passwordKey(password, salt, m.kdf);
  try {
    return await accessKeys(kLien, kMdp);
  } finally {
    kMdp.fill(0);
  }
}

export type Opened = {
  /**
   * Manifeste tel que l'expéditeur l'a écrit : name et mime sont BRUTS et hostiles ; ne
   * jamais les afficher ni s'en servir pour un Blob. Utiliser safeName, previewKind,
   * isRiskyFile.
   */
  manifest: Manifest;
  /** Nombre de morceaux du paquet (taille réelle ou palier, D42-99), vérifié par le lecteur sur le manifeste : budget de lecture estimé (read-meter). */
  bucket: number;
  /** Nom nettoyé de l'élément i (voir safety.safeName) ; Error("element_inexistant") si i est invalide. */
  safeName(i: number): string;
  /** Aperçu permis pour l'élément i (liste blanche de types MIME, 200 Mio au plus). */
  previewKind(i: number): PreviewKind;
  /** Extension exécutable ou interprétée (nom nettoyé) : avertir avant d'enregistrer. */
  isRiskyFile(i: number): boolean;
  /** Élément entier en mémoire, pour l'aperçu (200 Mio au plus, sinon Error("trop_gros_pour_apercu")). */
  item(i: number): Promise<Uint8Array<ArrayBuffer>>;
  /**
   * Déchiffre l'élément i en flux vers `sink` (écrivain de showSaveFilePicker, ou
   * collectToBlob). Si saveItem échoue, le fichier partiel doit être supprimé. `signal`
   * interrompt la lecture, requêtes comprises (AbortError).
   */
  saveItem(i: number, sink: (chunk: Uint8Array<ArrayBuffer>) => Promise<void> | void, signal?: AbortSignal): Promise<void>;
  /** Octets chiffrés demandés au serveur depuis l'ouverture (budget de lecture estimé, read-meter). */
  readonly demandes: number;
  /** Fin du téléchargement (le jeton ne lit plus rien) ; le lecteur et ses clés sont oubliés. */
  done(): Promise<void>;
  /**
   * Octroi d'ouverture rendu par unlock (spec §41.4, D42-22), valable jusqu'à l'échéance du
   * partage : à garder (session/open-grant.ts, storage/returns.ts) pour qu'un rechargement ou
   * un retour plus tard rouvre la même ouverture. Ni clé ni mot de passe.
   */
  readonly grant: string;
  /**
   * Ouvertures encore possibles après celle-ci, rendues par unlock (0 : c'était la dernière
   * permise ; le lecteur n'offre « Détruire ce partage » qu'alors).
   */
  readonly opensLeft: number;
  /**
   * Cette ouverture est la dernière permise (rendu par unlock, D42-22) : seule elle se
   * voit proposer « Détruire ». Une personne qui revient sans être la dernière : faux.
   */
  readonly lastOpen: boolean;
  /**
   * Surveillance de la disparition (spec §41.8) : un appel = une requête tenue au plus 25 s.
   * "alive" (rien), "gone" (partage disparu : fermer l'interface), "stop" (ne plus surveiller),
   * "retry" (réponse ou erreur passagère : réessayer).
   */
  watch(signal?: AbortSignal): Promise<api.WatchResult>;
  /**
   * Détruit le partage avec K_accès et K_preuve gardés depuis l'ouverture, sans repasser par
   * meta : seulement à la dernière ouverture permise (état « draining » ; sinon
   * StillOpenError). Erreurs : voir readerError ; Error("cles_effacees") après wipe().
   */
  destroy(): Promise<void>;
  /**
   * Signale le partage (catégorie, conception compte §21.10.2) avec l'octroi de cette
   * ouverture : une voix. Rend vrai si elle l'a effacé (la moitié des ouvertures permises
   * l'ont signalé) ; faux sinon, et la lecture continue.
   */
  report(categorie: api.Categorie): Promise<boolean>;
  /**
   * Met à zéro K_accès, K_preuve et le segment en cache, et oublie le lecteur et les clés des
   * éléments (le manifeste reste en mémoire : voir ContainerReader.wipe). Ni destroy(), ni item(),
   * ni saveItem() ne sont possibles ensuite (comme après done() pour item et saveItem).
   */
  wipe(): void;
};

// Erreurs d'item / saveItem : paquet corrompu et erreurs du serveur → readerError ;
// le reste (erreur du sink, element_inexistant, trop_gros_pour_apercu) tel quel.
function itemError(e: unknown): unknown {
  const fromServer = e instanceof api.HttpError || e instanceof api.BadResponse || isNetwork(e);
  return fromServer || (e instanceof Error && e.message === "paquet_corrompu") ? readerError(e) : e;
}

/**
 * Ouvre un partage : meta → K_mdp (Argon2id) → K_env, K_preuve → unlock (consomme une
 * ouverture, rend l'enveloppe E) → segment 0 (en-tête) → R → engagement → K_contenu →
 * dernier segment (manifeste). Les autres segments sont téléchargés à la demande par item / saveItem
 * (onProgress(n + 1, total) à chaque segment n lu, un même segment pouvant être relu).
 * Erreurs : voir readerError (BadPasswordError, LimitError, Error("reseau"), sinon
 * NotFoundError). Après lecture, appeler done() (fin du téléchargement, qui permet
 * l'effacement ; le jeton ne lit plus rien ensuite). En cas d'échec avant de rendre
 * la main, done() est appelé d'office.
 */
export type OpenOpts = {
  onProgress?: (d: number, t: number) => void;
  /** Octroi d'ouverture (rechargement, autre onglet) : rouvre la même ouverture sans en consommer. */
  grant?: string;
  /**
   * Lien de gestion de l'expéditeur (« …#m<S_gestion> », gardé dans « Partages ») : ouverture du
   * créateur, qui ne compte pas d'ouverture (5 décembre 2026). Jamais avec un octroi.
   */
  gestion?: string;
};

export async function openShare(
  link: string,
  password: string,
  expectedOrigin: string,
  progressOrOpts?: ((d: number, t: number) => void) | OpenOpts,
  net?: api.Net,
): Promise<Opened> {
  const o: OpenOpts = typeof progressOrOpts === "function" ? { onProgress: progressOrOpts } : (progressOrOpts ?? {});
  const onProgress = o.onProgress;
  const grant = o.grant;
  if (o.gestion && grant) throw new Error("octroi_et_gestion");
  const g = o.gestion ? await parseFor(o.gestion, expectedOrigin) : undefined;
  if (g && g.kind !== "m") throw new Error("lien_invalide");
  const sGestion = g?.kind === "m" ? g.sGestion : undefined;
  const p = await parseShare(link, expectedOrigin);
  // K_lien et id effacés sur tous les chemins, y compris un refus avant toute requête ;
  // K_lien n'est plus utile une fois K_accès, K_env et K_preuve dérivées.
  let idBytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    // Avant toute requête et toute dérivation (coûteuse) : un champ vide, ou fait seulement des
    // blancs que le moteur retire en bord (D42-21), n'est pas un mot de passe. Lien d'un partage
    // sans mot de passe (« #l », D42-28) : `password` est ignoré, le lien seul ouvre.
    if (!p.noPassword && /^[ \t\r\n]*$/.test(password)) throw new Error("mot_de_passe_requis");
    idBytes = await shareId(p.kLien); // données authentifiées seulement, jamais envoyé
    return await openWith(p, idBytes, p.noPassword ? null : password, onProgress, grant, net, sGestion);
  } finally {
    p.kLien.fill(0);
    idBytes?.fill(0);
  }
}

async function openWith(
  p: ShareLink,
  idBytes: Uint8Array<ArrayBuffer>,
  password: string | null,
  onProgress: ((d: number, t: number) => void) | undefined,
  grant: string | undefined,
  net: api.Net | undefined,
  sGestion?: SGestion,
): Promise<Opened> {
  const c = api.ctx(p.origin, net);
  return guarded(async () => {
    const { kAcces } = await deriveAccess(p.kLien);
    let u: Awaited<ReturnType<typeof api.unlock>>;
    let m: api.Meta;
    let keys: Awaited<ReturnType<typeof keysFromMeta>> | undefined;
    // K_accès et K_preuve sont gardés dans l'objet rendu (Opened.destroy, S1) jusqu'à
    // wipe() ; mis à zéro tout de suite si l'ouverture échoue.
    const zero = () => {
      kAcces.fill(0);
      keys?.kPreuve.fill(0);
    };
    try {
      m = await metaFor(c, kAcces, grant, sGestion);
      keys = await keysFromMeta(p.kLien, m, password);
      u = await api.unlock(c, kAcces, keys.kPreuve, grant, sGestion);
    } catch (e) {
      zero();
      forget(keys?.kEnv);
      throw e;
    } finally {
      p.kLien.fill(0); // plus utile : K_accès, K_env et K_preuve sont dérivées
    }
    const kPreuve = keys.kPreuve;
    const kEnv = keys.kEnv; // K_env : poignée du moteur, oubliée dès R déballée
    let wiped = false;
    let destroying = false; // destroy() en cours ou réussi ici

    let src: SegmentSource | undefined;
    let finished = false;
    let demandes = 0;
    // D42-31 : un jeton de lecture ne survit pas à un redémarrage du serveur (clé tirée au
    // démarrage), l'octroi si : un 404 sur un appel porteur du jeton est suivi d'un
    // déverrouillage avec l'octroi (même ouverture, aucune consommée ; un retour compté), une
    // seule fois pour tous les appels en cours, puis l'appel est refait avec le jeton neuf.
    // Au plus REFRESH_MAX par ouverture (un serveur qui rendrait 404 en boucle n'use pas les retours).
    let refreshing: Promise<boolean> | undefined;
    let refreshes = 0;
    const refresh = (used: string): Promise<boolean> => {
      if (u.downloadToken !== used) return Promise.resolve(true);
      if (wiped || refreshes >= REFRESH_MAX) return Promise.resolve(false);
      // Créateur : déverrouillé de nouveau avec S_gestion (rien n'est consommé), sans octroi.
      refreshing ??= (refreshes++, sGestion ? api.unlock(c, kAcces, kPreuve, undefined, sGestion) : api.unlock(c, kAcces, kPreuve, u.grant))
        .then(
          (n) => {
            if (n.segments !== u.segments) return false;
            u = { ...u, downloadToken: n.downloadToken, grant: n.grant };
            return true;
          },
          (e: unknown) => {
            if (e instanceof api.HttpError && e.status < 500 && e.status !== 429) return false; // ouverture terminée, partage disparu
            throw e;
          },
        )
        .finally(() => {
          refreshing = undefined;
        });
      return refreshing;
    };
    const withToken = async <T>(f: (token: string) => Promise<T>): Promise<T> => {
      const used = u.downloadToken;
      try {
        return await f(used);
      } catch (e) {
        if (!(e instanceof api.HttpError && e.status === 404) || !(await refresh(used))) throw e;
        return f(u.downloadToken);
      }
    };
    const done = async () => {
      if (finished) return;
      finished = true;
      try {
        await withToken((t) => api.done(c, t));
      } catch (e) {
        // 404 ou 410 « gone » (spec §41.8) : partage déjà effacé (expiré ou détruit) ; le
        // contenu est déjà lu.
        if (!(e instanceof api.HttpError && (e.status === 404 || e.status === 410))) throw readerError(e);
      }
    };
    try {
      if (u.segments !== m.segments) throw new api.BadResponse();
      const get = async (n: number, signal?: AbortSignal) => {
        demandes += segmentSize(m.bucket, n);
        // Segment de mauvaise taille (tronqué ou allongé, après les nouveaux essais) : modifié en route.
        const s = await withToken((t) => api.getSegment(c, t, n, segmentSize(m.bucket, n), signal)).catch((e: unknown) => {
          throw e instanceof api.BadResponse ? new Error("paquet_corrompu") : e;
        });
        onProgress?.(n + 1, m.segments);
        return s;
      };
      // Segments 0 (en-tête) et du manifeste (dernier du palier) lus ensemble, puis gardés
      // pour le lecteur ; lecture d'avance pendant la lecture d'un élément (transfer/segments.ts).
      src = segmentSource(get);
      if (isBucketRange(m.bucket)) src.preload([...new Set([0, segmentCount(m.bucket) - 1])]);
      // En-tête en clair du segment 0 → R = open(K_env, E, id, en-tête) → engagement vérifié
      // contre R → K_contenu (spec §29.2). Le segment 0 lu ici sert ensuite au lecteur.
      const { header, engagement } = await readHeader(await src.get(0));
      let content: Awaited<ReturnType<typeof contentKeysChecked>>;
      try {
        const r = await open(kEnv, u.envelope, idBytes, header);
        try {
          content = await contentKeysChecked(r, engagement);
        } finally {
          forget(r);
        }
      } finally {
        forget(kEnv);
      }
      let rd: Awaited<ReturnType<typeof openStream>>;
      try {
        rd = await openStream(src.get, m.bucket, content);
      } finally {
        // K_contenu ne sert qu'au manifeste, déjà lu : la poignée est oubliée tout de suite.
        forget(content);
      }
      src.endOpen();
      const segs = src;
      const wrap = async <T>(f: () => Promise<T>): Promise<T> => {
        try {
          return await f();
        } catch (e) {
          throw itemError(e);
        }
      };
      const entry = (i: number) => {
        const e = rd.manifest.items[i];
        if (!Number.isInteger(i) || e === undefined) throw new Error("element_inexistant");
        return e;
      };
      // Lecture de l'élément i, segments [premier, dernier] lus d'avance (offset, size : octets
      // du clair, bornés par le moteur). Un élément inexistant : erreur du moteur, sans lecture d'avance.
      const within = <T>(i: number, f: () => Promise<T>, signal?: AbortSignal) => {
        const e = rd.manifest.items[i];
        if (!Number.isInteger(i) || e === undefined || e.size === 0) return segs.within(0, -1, f, signal);
        return segs.within(Math.floor(e.offset / SEG_PLAIN), Math.floor((e.offset + e.size - 1) / SEG_PLAIN), f, signal);
      };
      return {
        manifest: rd.manifest,
        bucket: m.bucket,
        safeName: (i) => safeName(entry(i).name),
        // Petit appareil : aperçu limité (l'aperçu tient le fichier entier en mémoire).
        previewKind: (i) => previewKindOf(entry(i), typeof navigator !== "undefined" && lowMemory(navigator, Number.MAX_SAFE_INTEGER)),
        isRiskyFile: (i) => isRiskyName(safeName(entry(i).name)),
        item: (i) => wrap(() => within(i, () => rd.item(i))),
        get demandes() {
          return demandes;
        },
        saveItem: (i, sink, signal) =>
          wrap(() =>
            within(i, async () => {
              try {
                return await rd.streamItem(i, sink);
              } finally {
                segs.releaseKept(); // segments 0 et du manifeste gardés jusqu'au premier enregistrement (A3)
              }
            }, signal),
          ),
        // Fin du téléchargement : le lecteur et les clés de ses éléments sont oubliés.
        done: async () => {
          try {
            await done();
          } finally {
            segs.clear();
            rd.free();
          }
        },
        grant: u.grant,
        opensLeft: u.opensLeft,
        lastOpen: u.lastOpen,
        // Une destruction ou une fin (done) faite ici prévient aussi la surveillance (410) :
        // ce « gone » est le nôtre, l'écran de fin vient de destroy() ou de done() ; la
        // surveillance s'arrête simplement.
        watch: async (signal) => {
          const used = u.downloadToken;
          let r = await api.watch(c, used, signal);
          // 404 : jeton d'un autre démarrage du serveur (D42-31) ; jeton neuf, puis nouvel essai.
          // Échec passager du renouvellement : la surveillance continue.
          if (r === "stop" && !finished && !destroying && (await refresh(used).catch(() => true))) r = "retry";
          return r === "gone" && (destroying || finished) ? "stop" : r;
        },
        destroy: () =>
          guarded(async () => {
            if (wiped) throw new Error("cles_effacees");
            destroying = true;
            try {
              await api.destroy(c, { kAcces, kPreuve, grant: u.grant });
              segs.clear(); // détruit : plus aucune lecture, même des segments gardés
            } catch (e) {
              destroying = false;
              throw e;
            }
          }, (e) => (e instanceof Error && e.message === "cles_effacees" ? e : destroyError(e))),
        report: (categorie) =>
          guarded(async () => {
            if (wiped) throw new Error("cles_effacees");
            destroying = true;
            try {
              const gone = await api.report(c, { kAcces, kPreuve }, categorie, u.grant);
              if (gone) segs.clear();
              else destroying = false;
              return gone;
            } catch (e) {
              destroying = false;
              throw e;
            }
          }, (e) => (e instanceof Error && e.message === "cles_effacees" ? e : destroyError(e))),
        wipe: () => {
          wiped = true;
          zero();
          segs.clear();
          rd.wipe();
          rd.free(); // aucune poignée de clé ne reste jusqu'au ramasse-miettes
        },
      };
    } catch (e) {
      zero();
      forget(kEnv);
      src?.clear();
      await done().catch(() => undefined);
      throw e;
    }
  }, readerError);
}

/** Taille des tranches en mémoire avant repli dans le Blob (collectToBlob). */
export const FOLD_BYTES = 64 * 1048576;

/**
 * Assemble l'élément i dans un Blob, toujours de type application/octet-stream (jamais le
 * type du manifeste : un Blob text/html sur l'origine du site serait dangereux),
 * quand showSaveFilePicker n'existe pas. Tous les
 * `foldBytes` (64 Mio ; paramètre réglable pour les tests), les tranches déchiffrées sont
 * repliées dans le Blob puis mises à zéro : au plus ~64 Mio de tranches en mémoire JS.
 * Le navigateur garde le Blob en mémoire ou dans son stockage temporaire (spec §24, §18).
 */
export async function collectToBlob(open: Opened, i: number, foldBytes = FOLD_BYTES): Promise<Blob> {
  const mime = "application/octet-stream";
  let acc = new Blob([], { type: mime });
  let parts: Uint8Array<ArrayBuffer>[] = [];
  let pending = 0;
  const fold = () => {
    acc = new Blob([acc, ...parts], { type: mime });
    for (const p of parts) p.fill(0);
    parts = [];
    pending = 0;
  };
  try {
    await open.saveItem(i, (chunk) => {
      parts.push(chunk);
      pending += chunk.length;
      if (pending >= foldBytes) fold();
    });
    fold();
    return acc;
  } finally {
    for (const p of parts) p.fill(0);
  }
}

/**
 * Détruit un partage : avec le lien de partage et le mot de passe (K_accès + K_preuve ;
 * un mauvais mot de passe compte un essai et rend NotFoundError), ou avec le lien de
 * gestion (S_gestion seul). Erreurs : voir readerError.
 */
export async function destroyShare(link: string, expectedOrigin: string, opts: { password?: string } & api.Net = {}): Promise<void> {
  const p = await parseFor(link, expectedOrigin);
  // Lien d'un partage sans mot de passe (« #l », D42-28) : le lien seul suffit.
  if (p.kind === "s" && !p.noPassword && (opts.password === undefined || opts.password === "")) throw new Error("mot_de_passe_requis");
  const c = api.ctx(p.origin, opts);
  await guarded(async () => {
    if (p.kind === "m") return api.destroy(c, { sGestion: p.sGestion });
    const { kAcces } = await deriveAccess(p.kLien);
    let keys: Awaited<ReturnType<typeof keysFromMeta>> | undefined;
    try {
      const m = await api.meta(c, kAcces);
      keys = await keysFromMeta(p.kLien, m, p.noPassword ? null : opts.password!);
      // Sans ouverture, pas d'octroi : refusé (409), seul le dernier destinataire détruit.
      await api.destroy(c, { kAcces, kPreuve: keys.kPreuve, grant: "" });
    } finally {
      kAcces.fill(0);
      keys?.kPreuve.fill(0);
      forget(keys?.kEnv);
      p.kLien.fill(0);
    }
  }, destroyError);
}

/**
 * Reste gratuit du jour de cette connexion (« Go du jour », D42-82, D42-104) : octets, et plafond
 * réel du jour (`max`, campagne d'essais, ENVOI-1 ; absent d'un serveur plus ancien) ; null si inconnu.
 */
export async function freeDayToday(origin: string, net: api.Net = {}): Promise<{ octets: number; max?: number } | null> {
  checkOrigin(origin);
  const a = await api.dayAllowance(api.ctx(origin, net));
  return a === null ? null : { octets: a.left, ...(a.max !== undefined ? { max: a.max } : {}) };
}

/**
 * « Mes partages » en direct : surveillance de plusieurs liens de gestion (même origine) ; rend
 * leur état dès qu'il diffère de celui connu, sinon après 25 s au plus.
 */
export async function watchShares(
  suivis: { manage: string; opensUsed: number; state: string }[],
  expectedOrigin: string,
  signal?: AbortSignal,
  net?: api.Net,
): Promise<api.Suivi[]> {
  const ps: (Parameters<typeof api.surveiller>[1][number] & { origin: string })[] = [];
  for (const x of suivis) {
    const p = await parseFor(x.manage, expectedOrigin);
    if (p.kind !== "m") throw new Error("lien_invalide");
    ps.push({ sGestion: p.sGestion, opensUsed: x.opensUsed, state: x.state, origin: p.origin });
  }
  if (ps.length === 0) return [];
  return guarded(() => api.surveiller(api.ctx(ps[0]!.origin, net), ps, signal), destroyError);
}

export async function shareStatus(
  manage: string,
  expectedOrigin: string,
  net?: api.Net,
): Promise<{ opensUsed: number; maxOpens: number; expiresInS: number; state: string }> {
  const p = await parseFor(manage, expectedOrigin);
  if (p.kind !== "m") throw new Error("lien_invalide");
  return guarded(() => api.status(api.ctx(p.origin, net), p.sGestion), destroyError);
}
