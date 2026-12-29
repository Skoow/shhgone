// Couche HTTP du client (contrat : server/internal/api). Les secrets passent en en-tête
// (X-Shh-Access, X-Shh-Manage) ou dans le corps, en base64url sans bourrage, jamais dans
// l'URL. Aucun chemin ne porte d'identifiant (spec §29.8, §32) : le partage est désigné par
// un jeton signé du serveur, par K_accès ou par S_gestion ; l'id dérivé du lien ne sort pas. `fetch` est injectable (tests : capture des requêtes, coupures simulées).
// Les secrets ont des types marqués (engine/pure.ts) : K_lien ne peut pas être envoyé.
// Module interne : l'interface publique est src/index.ts, sans ce module.
import { b64u, unb64u, type KAcces, type KPreuve, type SGestion } from "../engine/pure";
import { signalerMaintenance } from "../maintenance/signal";
import { estDebit, noterDebit } from "../debit";
import { fetchUploader, xhrUploader, type Uploader } from "./upload";
import { OPENS_SEEN_MAX, PAID } from "../limits";

export type Net = {
  fetch?: typeof fetch;
  /**
   * Première attente entre deux essais (doublée à chaque fois) des routes rejouables hors
   * envoi (défi, meta, segments lus, done, status). 500 ms par défaut ; réglable pour les
   * tests. Les PUT de segment et finalize suivent le budget de coupure de createShare.
   */
  retryDelayMs?: number;
  /**
   * Transport des PUT de segment (tests). Par défaut : XMLHttpRequest s'il existe et que
   * `fetch` n'est pas fourni (octets envoyés suivis), sinon `fetch`.
   */
  upload?: Uploader;
};

export type Ctx = { origin: string; fetch: typeof fetch; retryDelayMs: number; upload: Uploader };

/** Nombre de nouveaux essais après le premier : 0,5 s, 1 s, 2 s, 4 s, 8 s. */
export const RETRIES = 5;

export function ctx(origin: string, net: Net = {}): Ctx {
  const f = net.fetch ?? globalThis.fetch.bind(globalThis);
  const upload = net.upload ?? (net.fetch === undefined && typeof XMLHttpRequest === "function" ? xhrUploader : fetchUploader(f));
  return { origin, fetch: f, retryDelayMs: net.retryDelayMs ?? 500, upload };
}

/** Réponse d'erreur du serveur ({"error": …}). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly attemptsLeft?: number,
    readonly retryAfterS?: number,
    /** Cause de fin d'un partage (404 de `manage/status`, campagne d'essais, n° 22 et PG-6), lue telle quelle. */
    readonly raison?: string,
  ) {
    super(code);
  }
}

/**
 * Budget de lecture de l'ouverture épuisé ({"error":"budget"}) : définitif. 403 sans délai depuis
 * le 6 décembre 2026 (campagne d'essais, ROBUSTESSE-10) ; 429 (ancien serveur, salon) aussi.
 */
export const isBudget = (e: unknown): e is HttpError => e instanceof HttpError && (e.status === 429 || e.status === 403) && e.code === "budget";
/**
 * Plafond de téléchargement du partage atteint (403 {"error":"egress_limit"}, sur un segment ou
 * au déverrouillage ; sans Retry-After) : définitif, jamais rejoué.
 */
export const isEgressLimit = (e: unknown): e is HttpError => e instanceof HttpError && e.status === 403 && e.code === "egress_limit";

/** Réponse 2xx inattendue (champ manquant, taille de segment fausse…) : ce n'est pas une coupure. */
export class BadResponse extends Error {
  constructor() {
    super("reponse_invalide");
  }
}

/** Attente ; `signal` l'écourte (la requête suivante est alors refusée par fetch). */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((r) => {
    const fin = () => {
      clearTimeout(id);
      signal?.removeEventListener("abort", fin);
      r();
    };
    const id = setTimeout(fin, ms);
    if (signal?.aborted) fin();
    else signal?.addEventListener("abort", fin);
  });

/**
 * Délai laissé au serveur pour commencer à répondre (connexion morte sans coupure signalée ;
 * les surveillances tiennent 25 s) ; c'est aussi l'attente la plus longue entre deux essais.
 */
export const REPONSE_MS = 60_000;

type Req = {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  retry?: boolean;
  /** La requête survit à la fermeture de la page (fetch keepalive). */
  keepalive?: boolean;
  /** Annulation : l'AbortError est relancée telle quelle (jamais « reseau »). */
  signal?: AbortSignal;
  /** Réponse longue à préparer, dont l'appelant borne lui-même l'attente : pas de REPONSE_MS. */
  longue?: boolean;
};

function httpErrorOf(status: number, v: unknown): HttpError {
  signalerMaintenance(status, v);
  const j = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const int = (x: unknown) => (Number.isSafeInteger(x) ? (x as number) : undefined);
  return new HttpError(status, typeof j.error === "string" ? j.error : `http_${status}`, int(j.attempts_left), int(j.retry_after_s), typeof j.cause === "string" && CAUSE_API.test(j.cause) ? j.cause : undefined);
}

/** En-tête Retry-After en secondes (forme « délai » seulement ; une date HTTP est ignorée). */
export function retryAfterHeader(h: Headers): number | undefined {
  const v = h.get("Retry-After")?.trim() ?? "";
  if (!/^\d{1,9}$/.test(v)) return undefined;
  return Number(v);
}

async function httpError(r: Response): Promise<HttpError> {
  let v: unknown;
  try {
    v = await r.json();
  } catch {
    // corps absent ou non JSON
  }
  const e = httpErrorOf(r.status, v);
  // 429 ou 503 sans retry_after_s dans le corps (mandataire devant le serveur) : l'en-tête.
  const h = e.retryAfterS === undefined ? retryAfterHeader(r.headers) : undefined;
  const x = h === undefined ? e : new HttpError(e.status, e.code, e.attemptsLeft, h);
  if (estDebit(x.status, x.code)) noterDebit(x.retryAfterS);
  return x;
}

/** Signal d'un essai : celui de l'appelant, plus REPONSE_MS jusqu'au début de la réponse. */
function borne(q: Req): { signal?: AbortSignal; repondu(): void; fin(): void } {
  if (q.longue) return { signal: q.signal, repondu: () => undefined, fin: () => undefined };
  const ac = new AbortController();
  const stop = () => ac.abort();
  const id = setTimeout(stop, REPONSE_MS);
  if (q.signal?.aborted) stop();
  else q.signal?.addEventListener("abort", stop);
  const repondu = () => clearTimeout(id);
  return { signal: ac.signal, repondu, fin: () => (repondu(), q.signal?.removeEventListener("abort", stop)) };
}

/**
 * Envoie une requête et lit la réponse avec `read`. Si `retry` : coupure réseau, 5xx, 429
 * ou réponse invalide → jusqu'à RETRIES nouveaux essais, attente exponentielle
 * (retry_after_s respecté pour 429). À n'utiliser que pour les requêtes sans effet si elles
 * sont rejouées. Après le dernier essai, l'erreur réelle est relancée (HttpError,
 * BadResponse) ; seule une coupure réseau devient Error("reseau").
 */
async function send<T>(c: Ctx, q: Req, read: (r: Response) => Promise<T>): Promise<T> {
  const tries = q.retry ? 1 + RETRIES : 1;
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    if (i > 0) {
      let wait = c.retryDelayMs * 2 ** (i - 1);
      if (last instanceof HttpError && last.retryAfterS !== undefined) wait = Math.max(wait, last.retryAfterS * 1000);
      if (wait > REPONSE_MS) break; // longue attente demandée : à dire, pas à subir en silence
      await sleep(wait, q.signal);
    }
    let r: Response;
    const b = borne(q);
    try {
      r = await c.fetch(c.origin + q.path, {
        method: q.method,
        headers: q.headers,
        body: q.body,
        credentials: "same-origin",
        redirect: "error",
        keepalive: q.keepalive,
        signal: b.signal,
      });
    } catch (e) {
      b.fin();
      if (q.signal?.aborted) throw e;
      last = e; // coupure réseau, ou aucune réponse en REPONSE_MS
      continue;
    }
    b.repondu();
    if (!r.ok) {
      last = await httpError(r).finally(b.fin);
      // 429 « budget » : l'ouverture a lu tout son budget d'octets ; il ne se recharge pas
      // (seul un nouveau déverrouillage rouvre la lecture) : jamais de nouvel essai.
      if (isBudget(last)) throw last;
      if (r.status >= 500 || r.status === 429) continue;
      throw last;
    }
    try {
      return await read(r);
    } catch (e) {
      if (q.signal?.aborted) throw e;
      // BadResponse : réponse invalide ; toute autre erreur de lecture : corps interrompu (réseau).
      last = e;
      if (!q.retry && e instanceof BadResponse) throw e;
    } finally {
      b.fin();
    }
  }
  if (last instanceof HttpError || last instanceof BadResponse) throw last;
  throw new Error("reseau");
}

const json = (v: unknown): { headers: Record<string, string>; body: string } => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(v),
});

function obj(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null) throw new BadResponse();
  return v as Record<string, unknown>;
}
function num(o: Record<string, unknown>, k: string): number {
  const v = o[k];
  if (!Number.isSafeInteger(v)) throw new BadResponse();
  return v as number;
}
function str(o: Record<string, unknown>, k: string): string {
  const v = o[k];
  if (typeof v !== "string") throw new BadResponse();
  return v;
}
// Corps illisible en JSON : coupure (TypeError d'undici / du navigateur) ou JSON invalide.
const readJSON = async (r: Response) => {
  const t = await r.text(); // une coupure lève ici
  try {
    return obj(JSON.parse(t));
  } catch {
    throw new BadResponse();
  }
};
const none = async (r: Response) => {
  await r.arrayBuffer();
};

export type Captcha = {
  /** Défi transmis à solveCaptcha (réponse du serveur sans shown_at). */
  challenge: Record<string, unknown>;
  /** Jeton signé de l'heure d'émission, lié au sel du défi. */
  shownAt: string;
  /** Sel du défi (il porte sa fin de validité, « expires= ») ; null s'il manque. */
  salt: string | null;
  /**
   * Fin de validité du défi sur l'horloge monotone du client (performance.now(), ms) :
   * réception + CAPTCHA_LIFETIME_MS, ou moins si le serveur l'indique (voir captcha()).
   */
  expiresAt: number;
  /** Instant de réception (performance.now()) : départ du délai CAPTCHA_MIN_MS. */
  receivedAt: number;
};

/** Défi redemandé au bout de 2 min ; le serveur l'accepte 10 min (captchaTTL). */
export const CAPTCHA_LIFETIME_MS = 120_000;

/**
 * GET /api/shares/day-left : octets que cette connexion peut encore réserver aujourd'hui en
 * gratuit (D42-37), avec son plafond réel du jour (`day_max`, ENVOI-1 : plus bas que 4 Go sur un
 * petit serveur) ; `max` absent d'un serveur plus ancien ou s'il est incohérent ; null en cas d'échec.
 */
export async function dayAllowance(c: Ctx): Promise<{ left: number; max?: number } | null> {
  try {
    const o = await send(c, { method: "GET", path: "/api/shares/day-left" }, readJSON);
    const v = o["day_left"];
    const m = o["day_max"];
    if (!Number.isSafeInteger(v) || (v as number) < 0) return null;
    const left = v as number;
    return Number.isSafeInteger(m) && (m as number) > 0 && (m as number) >= left ? { left, max: m as number } : { left };
  } catch {
    return null;
  }
}

/**
 * L'horloge du serveur n'est jamais comparée à celle du client (décalage possible de
 * plusieurs minutes) : la validité se mesure sur l'horloge monotone du client à partir de la
 * réception, 2 min au plus. Si la réponse porte un en-tête Date, la durée restante selon le
 * serveur (« expires= » du sel − Date, deux heures du serveur) peut seulement la réduire.
 * L'en-tête Date est à la seconde : l'écart (< 1 s) est couvert par la marge de 15 s de createShare.
 */
export async function captcha(c: Ctx): Promise<Captcha> {
  const { o, date } = await send(c, { method: "GET", path: "/api/captcha", retry: true }, async (r) => ({
    o: await readJSON(r),
    date: r.headers.get("Date"),
  }));
  const receivedAt = performance.now();
  const { shown_at, ...challenge } = o;
  if (typeof shown_at !== "string") throw new BadResponse();
  const salt = typeof challenge.salt === "string" ? challenge.salt : null;
  let validMs = CAPTCHA_LIFETIME_MS;
  const exp = salt === null ? null : /[?&]expires=(\d{10})(?:&|$)/.exec(salt);
  const serverNow = date === null ? NaN : Date.parse(date);
  if (exp && Number.isFinite(serverNow)) validMs = Math.min(validMs, Number(exp[1]) * 1000 - serverNow);
  return { challenge, shownAt: shown_at, salt, expiresAt: receivedAt + validMs, receivedAt };
}

/** Création (spec §29.8) : ni id, ni durée, ni ouvertures, ni sel, ni V_preuve à ce stade. */
export type CreateBody = {
  bucket: number;
  hp: string;
  shown_at: string;
  altcha: string;
};

/**
 * Réponse 201 : jeton d'envoi et nombre de segments du palier. K_accès et S_gestion passent en
 * en-tête : le serveur en tire V_accès et V_gestion, clés de recherche du partage (index
 * uniques) ; 400 si l'un d'eux existe déjà (même lien deux fois).
 */
export async function create(
  c: Ctx,
  kAcces: KAcces,
  sGestion: SGestion,
  b: CreateBody,
  jeton?: string,
): Promise<{ uploadToken: string; segments: number; dayLeft?: number }> {
  const q: Req = { method: "POST", path: "/api/shares", ...json(b) };
  q.headers = { ...q.headers, "X-Shh-Access": b64u(kAcces), "X-Shh-Manage": b64u(sGestion) };
  // Partage payant (conception du paiement §7) : le jeton anonyme, et rien qui désigne le pass.
  if (jeton !== undefined) {
    if (!/^[A-Za-z0-9_-]{472}$/.test(jeton)) throw new Error("jeton_invalide");
    q.headers = { ...q.headers, Authorization: `PrivateToken token=${jeton}` };
  }
  const o = await send(c, q, readJSON);
  // day_left (facultatif : serveur plus ancien) : octets que la connexion peut encore réserver aujourd'hui.
  const left = o["day_left"];
  return { uploadToken: str(o, "upload_token"), segments: num(o, "segments"), ...(Number.isSafeInteger(left) && (left as number) >= 0 ? { dayLeft: left as number } : {}) };
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

/**
 * Reprise d'un envoi en cours (D42-31) : après un redémarrage du serveur, le jeton d'envoi
 * n'est plus reconnu (404) ; S_gestion, en en-tête, en obtient un neuf pour le même brouillon,
 * avec son palier réservé. Tout ce que le serveur a acquitté est gardé. 404 : brouillon inconnu
 * (échu, effacé), à recommencer. Rejouable (aucun effet de plus).
 */
export async function resume(c: Ctx, sGestion: SGestion): Promise<{ uploadToken: string; bucket: number; segments: number; payes: number }> {
  const o = await send(c, { method: "POST", path: "/api/manage/resume", headers: { "X-Shh-Manage": b64u(sGestion) }, retry: true }, readJSON);
  // D42-85, D42-97 : tranches de 10 Mio payées (partage payant ; 0 en gratuit). Serveur plus ancien : 0.
  const payes = typeof o.payes === "number" ? num(o, "payes") : 0;
  return { uploadToken: str(o, "upload_token"), bucket: num(o, "bucket"), segments: num(o, "segments"), payes };
}

/**
 * Un seul essai (le budget de coupure de createShare réessaie ; renvoyer un segment le
 * remplace, spec §7.4). Erreur HTTP → HttpError ; coupure et annulation transmises telles quelles.
 */
export async function putSegment(
  c: Ctx,
  token: string,
  n: number,
  data: Uint8Array<ArrayBuffer>,
  onBytes: (sent: number) => void,
  signal?: AbortSignal,
  /** Plage de morceaux à partir du morceau `from` du segment (brouillon). */
  from?: number,
): Promise<void> {
  const headers = { ...bearer(token), "Content-Type": "application/octet-stream" };
  const q = from === undefined ? "" : `?from=${from}`;
  const r = await c.upload(`${c.origin}/api/shares/segments/${n}${q}`, headers, data, onBytes, signal);
  if (r.status < 200 || r.status > 299) throw httpErrorOf(r.status, r.json);
}

/**
 * Finalisation d'un brouillon (spec §29.8, §41.14), seule finalisation (spec H-5) : tout ce qui
 * dépend du mot de passe, puis le palier final, l'en-tête (48 octets) et le morceau chiffré du
 * manifeste, en base64url ; le serveur remplit d'aléa tous les morceaux manquants.
 */
export type FinalizeBody = {
  salt: string;
  kdf_ops: number;
  kdf_mem: number;
  proof_v: string;
  envelope: string;
  ttl_hours: number;
  max_opens: number;
  bucket: number;
  header: string;
  tail: string;
  /** Plages [début, fin) de morceaux de petits éléments retirés, remplies d'aléa. */
  void?: [number, number][];
};

/**
 * Agrandit la réservation d'un brouillon au palier `bucket` (un essai). Gratuit pour tous depuis
 * D42-85 : un partage payant paie ce qu'il envoie (pay), pas sa réservation.
 */
export async function grow(c: Ctx, token: string, bucket: number, signal?: AbortSignal): Promise<void> {
  const q: Req = { method: "POST", path: "/api/shares/grow", ...json({ bucket }), signal, longue: true };
  q.headers = { ...q.headers, ...bearer(token) };
  await send(c, q, none);
}

/** Jetons par paiement au plus (share.JetonsParPaiement du serveur ; D42-97 : 100, soit 1 Go). */
export const JETONS_PAR_PAIEMENT = 100;

/**
 * D42-85, D42-97 : paie 1 à 100 tranches de 10 Mio de plus d'un envoi payant (1 jeton anonyme de la
 * formule par tranche), avant d'en envoyer les segments ; tous dépensés ou aucun (400 : refusés,
 * rendus par le serveur). Un seul essai, jamais rejoué : un jeton ne se dépense qu'une fois.
 * Rend le total des tranches payées.
 */
export async function pay(c: Ctx, token: string, jetons: readonly string[], signal?: AbortSignal): Promise<number> {
  if (jetons.length < 1 || jetons.length > JETONS_PAR_PAIEMENT || !jetons.every((j) => /^[A-Za-z0-9_-]{472}$/.test(j))) throw new Error("jeton_invalide");
  const q: Req = { method: "POST", path: "/api/shares/pay", ...json({ jetons }), signal };
  q.headers = { ...q.headers, ...bearer(token) };
  const o = await send(c, q, readJSON);
  return num(o, "payes");
}

/** Efface sur le serveur les segments [from, to) d'un élément retiré (un essai). */
export async function erase(c: Ctx, token: string, from: number, to: number, signal?: AbortSignal): Promise<void> {
  const q: Req = { method: "POST", path: "/api/shares/erase", ...json({ from, to }), signal, longue: true };
  q.headers = { ...q.headers, ...bearer(token) };
  await send(c, q, none);
}

/** Signe de vie d'un brouillon (corps vide, un essai). */
export async function keep(c: Ctx, token: string): Promise<void> {
  await send(c, { method: "POST", path: "/api/shares/keep", headers: bearer(token) }, none);
}

export async function finalize(c: Ctx, token: string, b: FinalizeBody, signal?: AbortSignal): Promise<number> {
  const q: Req = { method: "POST", path: "/api/shares/finalize", ...json(b), signal, longue: true };
  q.headers = { ...q.headers, ...bearer(token) };
  const o = await send(c, q, readJSON);
  return num(o, "expires_in_s");
}

export type Meta = { expiresInS: number; salt: string; kdf: { ops: number; mem: number }; bucket: number; segments: number; opensLeft: number };

/** Octroi d'ouverture (spec §41.4) : 40 octets, soit 54 caractères base64url exactement. */
const GRANT_RE = /^[A-Za-z0-9_-]{54}$/;

const grantHeader = (grant?: string): Record<string, string> => (grant ? { "X-Shh-Grant": grant } : {});
/**
 * Ouverture du créateur (décision du propriétaire du 5 décembre 2026 ; serveur :
 * share/createur.go) : S_gestion en X-Shh-Manage, jamais avec un octroi ; rien n'est consommé.
 */
const accesHeaders = (grant?: string, gestion?: SGestion): Record<string, string> => {
  if (gestion && grant) throw new Error("octroi_et_gestion");
  return gestion ? { "X-Shh-Manage": b64u(gestion) } : grantHeader(grant);
};

/**
 * meta ; avec un octroi (rechargement), un partage dont toutes les ouvertures sont prises
 * (« draining ») reste lisible pour l'ouverture en cours : opens_left vaut alors 0.
 */
export async function meta(c: Ctx, kAcces: KAcces, grant?: string, gestion?: SGestion): Promise<Meta> {
  const o = await send(
    c,
    { method: "GET", path: "/api/shares/meta", headers: { "X-Shh-Access": b64u(kAcces), ...accesHeaders(grant, gestion) }, retry: true },
    readJSON,
  );
  const k = obj(o.kdf);
  return {
    expiresInS: expiresOf(o),
    salt: str(o, "salt"),
    kdf: { ops: num(k, "ops"), mem: num(k, "mem") },
    bucket: num(o, "bucket"),
    segments: num(o, "segments"),
    // Créateur : lisible même quand toutes les ouvertures sont prises (« draining »).
    opensLeft: opensLeft(num(o, "opens_left"), (grant !== undefined && grant !== "") || gestion !== undefined),
  };
}

/**
 * Bornes des valeurs du serveur, aux maxima de toutes les formules (un destinataire ne sait pas
 * laquelle a servi) ; marge de 15 min pour l'arrondi de l'échéance côté serveur. Au-delà, la
 * réponse est refusée : un serveur ne fait pas afficher « 27 777 h » ni « 999 999 ouvertures ».
 */
export const EXPIRES_MAX_S = Math.max(...Object.values(PAID).flatMap((f) => f.ttlDays)) * 24 * 3600 + 900;
function expiresOf(o: Record<string, unknown>): number {
  const v = num(o, "expires_in_s");
  if (v < 0 || v > EXPIRES_MAX_S) throw new BadResponse();
  return v;
}

/** Un partage lisible a au moins une ouverture restante (ruling 5), sauf rouvert par octroi ;
 *  jamais plus que OPENS_SEEN_MAX (D4 ; un partage créé peut en avoir 10). */
function opensLeft(n: number, reopen: boolean): number {
  if (n < (reopen ? 0 : 1) || n > OPENS_SEEN_MAX) throw new BadResponse();
  return n;
}

/**
 * last_open (D42-22) : entier 0 ou 1 exactement, tout le reste refusé (un booléen
 * aussi : true et false n'ont pas la même longueur, que verrait un observateur du trafic
 * chiffré ; spec §29.8). 1 seulement à 0 ouverture restante.
 */
function lastOpenOf(o: Record<string, unknown>, left: number): boolean {
  const v = o["last_open"];
  if ((v !== 0 && v !== 1) || (v === 1 && left !== 0)) throw new BadResponse();
  return v === 1;
}

function grantOf(o: Record<string, unknown>): string {
  const g = str(o, "grant");
  if (!GRANT_RE.test(g)) throw new BadResponse();
  return g;
}

/** Enveloppe E rendue par unlock : 60 octets, soit 80 caractères base64url exactement. */
export const ENVELOPE_CHARS = 80;

function envelopeOf(o: Record<string, unknown>): Uint8Array<ArrayBuffer> {
  const s = str(o, "envelope");
  if (s.length !== ENVELOPE_CHARS) throw new BadResponse();
  try {
    return unb64u(s);
  } catch {
    throw new BadResponse();
  }
}

// Jamais rejoué : un déverrouillage réussi consomme une ouverture (sauf avec un octroi
// valable : même ouverture, spec §41.4 ; ou pour le créateur, avec S_gestion : aucune), un échec
// compte un essai. Créateur : ni octroi (grant ""), ni « dernière ouverture ».
export async function unlock(
  c: Ctx,
  kAcces: KAcces,
  kPreuve: KPreuve,
  grant?: string,
  gestion?: SGestion,
): Promise<{ downloadToken: string; segments: number; envelope: Uint8Array<ArrayBuffer>; grant: string; opensLeft: number; lastOpen: boolean }> {
  const o = await send(
    c,
    {
      method: "POST",
      path: "/api/shares/unlock",
      ...json({ proof: b64u(kPreuve) }),
      headers: { "Content-Type": "application/json", "X-Shh-Access": b64u(kAcces), ...accesHeaders(grant, gestion) },
    },
    readJSON,
  );
  // opens_left : ouvertures encore possibles après celle-ci (0 : c'était la dernière).
  const left = opensLeft(num(o, "opens_left"), true);
  if (gestion) {
    if (str(o, "grant") !== "" || o["last_open"] !== 0) throw new BadResponse();
    return { downloadToken: str(o, "download_token"), segments: num(o, "segments"), envelope: envelopeOf(o), grant: "", opensLeft: left, lastOpen: false };
  }
  return { downloadToken: str(o, "download_token"), segments: num(o, "segments"), envelope: envelopeOf(o), grant: grantOf(o), opensLeft: left, lastOpen: lastOpenOf(o, left) };
}

export async function getSegment(c: Ctx, token: string, n: number, size: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  return send(c, { method: "GET", path: `/api/shares/segments/${n}`, headers: bearer(token), retry: true, signal }, async (r) => {
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length !== size) throw new BadResponse(); // rejoué
    return b;
  });
}

export async function done(c: Ctx, token: string): Promise<void> {
  // Rejouable : done_mask |= bit de l'ouverture. keepalive : envoyé même si la page se ferme.
  await send(c, { method: "POST", path: "/api/shares/done", headers: bearer(token), retry: true, keepalive: true }, none);
}

/**
 * GET /api/shares/watch (spec §41.8) : requête tenue 25 s au
 * plus par le serveur. 204 → "alive" ; 410 {"error":"gone"} → "gone" ; 404 (serveur sans la
 * route) → "stop" : la surveillance s'arrête pour de bon ; toute autre réponse ou erreur
 * (429, 5xx, réseau coupé) → "retry" : passagère, la boucle de surveillance réessaie
 * (3, F2 : une seule requête perdue désarmait la révocation jusqu'à la
 * fermeture de la page). Annulable (signal).
 */
export type WatchResult = "alive" | "gone" | "stop" | "retry";

export async function watch(c: Ctx, token: string, signal?: AbortSignal): Promise<WatchResult> {
  try {
    await send(c, { method: "GET", path: "/api/shares/watch", headers: bearer(token), signal }, none);
    return "alive";
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e instanceof HttpError && e.status === 410 && e.code === "gone") return "gone";
    return e instanceof HttpError && e.status === 404 ? "stop" : "retry";
  }
}

/**
 * Destinataire : K_accès, K_preuve et l'octroi de son ouverture (toujours exigé ; seul le dernier destinataire détruit) ; expéditeur : S_gestion.
 */
export type DestroyAuth = { kAcces: KAcces; kPreuve: KPreuve; grant: string } | { sGestion: SGestion };

/**
 * Catégorie d'un signalement (conception compte §21.10.1) : codes fixes, mêmes dans le site et
 * les apps (1 Terrorisme … 9 Données personnelles exposées, 10 Autre).
 */
export type Categorie = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export const CATEGORIES: readonly Categorie[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const CATEGORIE_AUTRE: Categorie = 10;

/**
 * Destinataire (K_accès + K_preuve) : POST /api/shares/destroy, corps `{"proof":…,"grant":…}` ;
 * seulement par la dernière ouverture (sinon 409 still_open).
 * Expéditeur (S_gestion) : POST /api/manage/destroy, S_gestion en en-tête, corps vide (spec
 * §32). keepalive : la requête survit à la fermeture de la page (annulation d'un envoi,
 * `pagehide`).
 */
export async function destroy(c: Ctx, a: DestroyAuth, keepalive?: boolean): Promise<void> {
  const q: Req =
    "sGestion" in a
      ? { method: "POST", path: "/api/manage/destroy", headers: { "X-Shh-Manage": b64u(a.sGestion) }, keepalive }
      : {
          method: "POST",
          path: "/api/shares/destroy",
          body: JSON.stringify({ proof: b64u(a.kPreuve), grant: a.grant }),
          headers: { "Content-Type": "application/json", "X-Shh-Access": b64u(a.kAcces) },
        };
  await send(c, q, none);
}

/**
 * Signalement par un destinataire : POST
 * /api/shares/destroy, corps exact `{"proof":…,"reason":"report","categorie":n,"grant":…}`.
 * L'octroi de l'ouverture porte une voix ; le partage n'est effacé, pour tous, que quand les
 * voix atteignent la moitié des ouvertures permises (arrondie au-dessus). Rend vrai si cette
 * voix l'a effacé. Le serveur ne garde que la voix (n° d'ouverture) et des compteurs, en
 * mémoire (conception compte §21.10.2).
 */
export async function report(c: Ctx, a: { kAcces: KAcces; kPreuve: KPreuve }, categorie: Categorie, grant: string): Promise<boolean> {
  if (!CATEGORIES.includes(categorie)) throw new Error("categorie_invalide");
  const o = await send(
    c,
    {
      method: "POST",
      path: "/api/shares/destroy",
      body: JSON.stringify({ proof: b64u(a.kPreuve), reason: "report", categorie, grant }),
      headers: { "Content-Type": "application/json", "X-Shh-Access": b64u(a.kAcces) },
    },
    readJSON,
  );
  // 0 ou 1 (même longueur de réponse dans les deux cas).
  if (o.detruit !== 0 && o.detruit !== 1) throw new BadResponse();
  return o.detruit === 1;
}

export type Status = { opensUsed: number; maxOpens: number; expiresInS: number; state: string };

/** État d'un partage suivi par « Mes partages » ; « absent » : supprimé, échu ou effacé. */
export type Suivi = { opensUsed: number; maxOpens: number; expiresInS: number; state: string; cause?: string };
/**
 * Cause d'un « absent » (PG-6, campagne d'essais du 6 décembre) : champ facultatif `cause` du
 * serveur, lu seulement s'il a l'une de ces formes (le site l'ignore sinon).
 */
const CAUSE_API = /^(?:wrong_password|recipient|report|owner)$/;

/**
 * POST /api/manage/watch (« Mes partages » en direct) : rend tout de suite si l'état d'un
 * des partages diffère de `connus`, sinon au premier changement ou après 25 s au plus. Les
 * secrets de gestion vont dans le corps, jamais dans l'adresse. Sans nouvel essai : la page
 * relance elle-même.
 */
export async function surveiller(c: Ctx, suivis: { sGestion: SGestion; opensUsed: number; state: string }[], signal?: AbortSignal): Promise<Suivi[]> {
  const body = JSON.stringify({ suivis: suivis.map((x) => ({ gestion: b64u(x.sGestion), opens_used: x.opensUsed, state: x.state })) });
  const o = await send(c, { method: "POST", path: "/api/manage/watch", headers: { "Content-Type": "application/json" }, body, signal }, readJSON);
  const etats = (o as { etats?: unknown }).etats;
  if (!Array.isArray(etats) || etats.length !== suivis.length) throw new BadResponse();
  return etats.map((e) => {
    const x = e as Record<string, unknown>;
    const cause = typeof x.cause === "string" && CAUSE_API.test(x.cause) ? x.cause : undefined;
    return { opensUsed: num(x, "opens_used"), maxOpens: num(x, "max_opens"), expiresInS: num(x, "expires_in_s"), state: str(x, "state"), ...(cause ? { cause } : {}) };
  });
}

export async function status(c: Ctx, sGestion: SGestion): Promise<Status> {
  const o = await send(
    c,
    { method: "GET", path: "/api/manage/status", headers: { "X-Shh-Manage": b64u(sGestion) }, retry: true },
    readJSON,
  );
  return { opensUsed: num(o, "opens_used"), maxOpens: num(o, "max_opens"), expiresInS: num(o, "expires_in_s"), state: str(o, "state") };
}
