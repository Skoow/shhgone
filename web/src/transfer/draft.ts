// Brouillon d'envoi (spec §41.14, D41-19) : le partage est créé au premier fichier, chaque
// fichier est chiffré sous sa propre clé et envoyé aussitôt, en arrière-plan ; retirer un
// fichier interrompt son envoi et efface ses segments sur le serveur ; au clic, `finalize`
// attend la fin des envois, puis tire R, reprend K_mdp (Argon2id calculé pendant la composition,
// `password`, spec §29.4.4) et fait l'enveloppe, chiffre le manifeste des seuls éléments gardés (dans l'ordre affiché) et finalise. Le lien n'existe qu'après.
// Le serveur ne reçoit que K_accès et S_gestion (création), des segments chiffrés, des numéros
// de segments, et à la fin le sel, Argon2id, V_preuve, E, l'en-tête et le manifeste chiffré.
// Partage sans mot de passe (D42-28, `password: null`) : mêmes champs, K_sans à la place de K_mdp,
// lien « #l » ; rien ne dit au serveur lequel des deux il reçoit.
import {
  CHUNK,
  CHUNK_CT,
  HEADER,
  KDF_CREATE,
  SEG_CHUNKS,
  couvert,
  TEXT_BYTES_MAX,
  TEXT_MAX,
  accessKeys,
  b64u,
  checkOrigin,
  cleanTitle,
  contentKeys,
  CREATION_SANS_BOURRAGE,
  dataSegmentsOf,
  deriveAccess,
  elementSealer,
  fileSha256,
  footprintFor,
  forget,
  jetonsPour,
  isGeneratedPassword,
  isSmall,
  manageLink,
  newKLien,
  newSGestion,
  newSeed,
  noPasswordKey,
  passwordKeyForCreate,
  randomBytes,
  reservationFor,
  seal,
  sealFinal,
  chunksNeeded,
  segmentsOfChunks,
  shareId,
  shareLink,
  shareLinkNoPassword,
  type ElementSealer,
  type FinalEntry,
  type Item,
  type KeepTtl,
  type KLien,
  type KMdp,
  type Palier,
  type Rights,
  type SGestion,
} from "../engine";
import { PARTAGE_MIN, limitesDe } from "../limits";
import * as api from "./api";
import {
  CAPTCHA_MIN_MS,
  NotFoundError,
  PREPARED_MIN_LEFT_MS,
  abortable,
  proofFields,
  senderError,
  sleep,
  throwIfAborted,
  withBudget,
  type CaptchaProof,
  type CreateOpts,
} from "./client";
import { readCaptcha, takeCaptcha, type PreparedCaptcha } from "./prepare";
import { SERVER_STALL_MS } from "./upload";

/**
 * Segments pleins réservés au plus à la création (D42-6) : palier 400, plafond de création du
 * serveur (CreateMaxBucket) ; la réservation grandit ensuite par grow, au fil de l'envoi.
 */
export const CREATE_SEGMENTS = 6;

/**
 * Envois de segments en vol au plus par élément (A13 ; le serveur accepte 3 segments d'avance
 * depuis D42-50, 2 avant : un segment de 4 Mio passe en 34 ms à 1 Gbit/s, moins que l'aller-retour
 * et l'écriture sur disque ; deux en vol plafonnaient vers 500 Mbit/s).
 */
export const PUT_IN_FLIGHT = 3;
/** Segments acceptés par Grow au-delà du dernier reçu (growMargin, server/internal/share/draft.go). */
const GROW_MARGIN = 3;

/**
 * Éléments envoyés en même temps au plus (D42-50) : deux petits fichiers (moins d'un segment)
 * à la fois ; un grand élément part seul. Le serveur ne laisse réserver que quelques segments
 * au-delà du dernier reçu (growMargin) et refuse deux agrandissements simultanés : seuls de
 * petits éléments, voisins dans les segments partagés, tiennent ensemble dans cette marge ; les
 * agrandissements passent un par un (growChain). Gain : un lot de photos ou de documents ne
 * paie plus chaque aller-retour et chaque écriture du serveur l'un après l'autre.
 */
export const ELEMENTS_IN_FLIGHT = 2;

/** Signe de vie du brouillon (le serveur efface un envoi sans nouvelle depuis 15 min). */
export const KEEP_MS = 240_000;

/** État d'une ligne du composeur. */
export type ElementPhase = "attente" | "chiffrement" | "envoi" | "pret" | "erreur";
export type ElementStatus = { phase: ElementPhase; sent: number; total: number; error?: unknown };

export type DraftOpts = api.Net & {
  /** Défi anti-robot résolu en arrière-plan à la création du brouillon (Worker). */
  solveCaptcha?: (challenge: unknown) => Promise<CaptchaProof>;
  /** Défi déjà récupéré et sa preuve en cours. */
  prepared?: () => { cap: PreparedCaptcha; proof: Promise<CaptchaProof> } | undefined;
  /**
   * Point d'accroche du nettoyage des métadonnées (non codé ici) : appelé avant
   * l'attribution de la place et le chiffrement ; rend le contenu à chiffrer (sa taille fixe
   * la place). Par défaut, le contenu tel quel.
   */
  prepare?: (data: Blob) => Promise<Blob>;
  /**
   * Empreinte SHA-256 (hexadécimal minuscule) du contenu chiffré d'un fichier, écrite dans le
   * manifeste. Par défaut, calculée par le moteur ; l'écran d'envoi réutilise
   * celle déjà affichée. Un échec n'empêche pas l'envoi : le fichier part sans empreinte.
   */
  sha256?: (data: Blob) => Promise<string>;
  /** Un état a changé (ligne, progression, création). */
  onChange?: () => void;
  /** Créer le brouillon dès le premier fichier (faux : seulement au clic, ex. createShare). */
  auto?: boolean;
  /**
   * Formule du partage (conception du paiement §11) : 0 gratuit (défaut), 1 Plus, 2 Pro. Fixée
   * pour toute la vie du brouillon (le serveur la lit dans le jeton dépensé à la création).
   */
  palier?: Palier;
  /**
   * Jeton anonyme de la formule (base64url), demandé une fois, à la création du brouillon ; il
   * part dans « Authorization: PrivateToken » et nulle part ailleurs. Obligatoire avec palier > 0.
   */
  jeton?: () => Promise<{ jeton: string; rendre: () => Promise<void> }>;
  /**
   * D42-85, D42-97 : `n` jetons de la formule (1 jeton = 1 tranche de 10 Mio envoyée, n ≤ 100),
   * payés ensemble (api.pay) avant d'envoyer les segments de ces tranches ; `rendre` les remet si
   * le serveur les a refusés. Sans lui, un partage payant ne dépasse pas 10 Mio (« aucun_jeton »).
   */
  jetons?: (n: number) => Promise<{ jetons: string[]; rendre: () => Promise<void> }>;
  keepMs?: number;
  /**
   * D42-99 : finaliser à la taille réelle (sans bourrage) plutôt qu'au palier. Par défaut
   * CREATION_SANS_BOURRAGE (déploiement en deux temps) ; donné ici pour les tests.
   */
  sansBourrage?: boolean;
};

type El = {
  id: string;
  src: Blob;
  data?: Blob;
  first: number; // premier morceau ; -1 : pas encore placé
  chunks: number; // emprise en morceaux : les seuls nécessaires (D41-38)
  /**
   * Fin (morceau exclu) de la dernière plage dont l'envoi est parti ; 0 : aucune. Au-delà,
   * rien n'existe sur le serveur : un élément retiré ou en erreur y rend sa place (D42-6).
   */
  reach: number;
  parts: number; // requêtes d'envoi (une par segment touché)
  partsDone: number;
  phase: ElementPhase;
  acked: number;
  inflight: number;
  error?: unknown;
  /** Scelleur de l'élément : sa graine k reste dans le moteur ; forget() l'oublie. */
  sealer?: ElementSealer;
  ac: AbortController;
  /** Au moins un PUT parti : ses morceaux peuvent exister sur le serveur. */
  touched: boolean;
  /** Fin du traitement en cours (envoi interrompu compris). */
  done?: Promise<void>;
};

type Hold = { from: number; to: number; bytes: number }; // segments [from, to)

type Created = {
  /** Heure de la création (ms, horloge de l'appareil). */
  creeLe: number;
  kLien: KLien;
  sGestion: SGestion;
  token: string;
  bucket: number;
  /** D42-85, D42-97 : tranches de 10 Mio payées (partage payant : 1 dès la création ; 0 en gratuit). */
  payes: number;
  /** Reprise en cours après un redémarrage du serveur (resumeDraft), commune à tous les appels. */
  resuming?: Promise<boolean>;
};

type Hooks = Pick<CreateOpts, "pause" | "onRetry">;

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/**
 * Jetons refusés par le serveur (il répond alors toujours un code d'erreur), à rendre au
 * portefeuille ; coupure ou 5xx du mandataire (sans code) : ils ont pu être dépensés.
 */
const nonDepense = (e: unknown) => e instanceof api.HttpError && !(e.status >= 500 && e.code === `http_${e.status}`);

export function createDraft(origin: string, o: DraftOpts = {}) {
  checkOrigin(origin);
  const palier: Palier = o.palier ?? 0;
  if (palier !== 0 && !o.jeton) throw new Error("jeton_absent");
  const formule = palier === 0 ? "free" : palier === 1 ? "plus" : "pro";
  /** Segments et morceaux de données au plus de la formule. */
  const dataSegments = dataSegmentsOf(palier);
  const dataChunks = dataSegments * SEG_CHUNKS;
  const c = api.ctx(origin, o);
  const els = new Map<string, El>();
  /** Places (segments) de grands éléments retirés, gardées jusqu'à la fin de leur effacement sur le serveur. */
  const holds = new Set<Hold>();
  /** Effacements qui ont échoué : réessayés avant la finalisation, qui échoue sinon. */
  const stuck = new Set<Hold>();
  /**
   * Morceaux [début, fin) de petits éléments retirés après un envoi : jamais
   * effacés sur le disque tout de suite (clé oubliée, indéchiffrables), jamais réutilisés,
   * remplacés par de l'aléa par le serveur à finalize (`void`). Sauf au-delà de `topRecu`,
   * où ils ne sont peut-être jamais arrivés (`placer`).
   */
  let voids: [number, number][] = [];
  /** 1 + plus haut segment dont un envoi est acquitté : la marge du serveur (GROW_MARGIN) part de là. */
  let topRecu = 0;
  /** Éléments retirés dont l'envoi interrompu n'est pas encore fini. */
  let partants = 0;
  let created: Created | null = null;
  /** Données réservables aujourd'hui par ce brouillon (quota du jour de la connexion), si connues. */
  let allowance: number | undefined;
  let creating: Promise<Created> | null = null;
  let backgroundFailed = false;
  let closed = false;
  let pumping = false;
  let keepTimer: ReturnType<typeof setInterval> | undefined;
  let hooks: Hooks = {};
  let waiters: (() => void)[] = [];
  let deadline = 0;
  let losses = 0;
  /**
   * Finalisation en cours : liste et contenus figés jusqu'à son issue. Un `sync`
   * reçu entre-temps (un « Nettoyer » qui se termine) est gardé et appliqué après un échec ;
   * après un succès, le brouillon est clos et il ne sert plus. `retry` est ignoré.
   */
  let finalizing = false;
  /** Appel `finalize` du serveur en cours. */
  let conclusion = false;
  let deferred: { id: string; data: Blob }[] | null = null;
  /** Réveille une finalisation qui attend (abandon : elle échoue sur `closed`). */
  let wake: (() => void) | undefined;

  // --- K_mdp pendant la composition (spec §29.1, §29.4.4 ; A5) -------------------------------
  // Le sel est tiré avec le brouillon ; K_mdp du mot de passe généré se calcule dès que la
  // composition a un élément, un calcul à la fois (64 Mio chacun), et se recalcule si le mot de
  // passe change (résultat périmé mis à zéro). Il reste dans la mémoire de la page, comme R et
  // le mot de passe affiché, jusqu'à l'enveloppe (puis zéro), ou jusqu'à l'abandon (zéro).
  const salt = randomBytes(16);
  /** Mot de passe dont K_mdp est voulu (le dernier donné), s'il a la forme générée. */
  let wantPw: string | undefined;
  let kMdpReady: { pw: string; k: KMdp } | undefined;
  let kMdpRun: { pw: string; p: Promise<void> } | undefined;
  /** Mot de passe dont le calcul d'avance a échoué (moteur ou mémoire) : refait au clic seulement. */
  let kMdpFailed: string | undefined;
  const dropKMdp = () => {
    kMdpReady?.k.fill(0);
    kMdpReady = undefined;
  };
  function precompute() {
    const pw = wantPw;
    if (closed || finalizing || kMdpRun || pw === undefined || pw === kMdpFailed || els.size === 0 || kMdpReady?.pw === pw) return;
    const p = passwordKeyForCreate(pw, salt)
      .then(
        (k) => {
          if (closed || wantPw !== pw || kMdpReady) k.fill(0); // périmé (ou abandon) : effacé
          else kMdpReady = { pw, k };
        },
        () => void (kMdpFailed = pw),
      )
      .finally(() => {
        kMdpRun = undefined;
        precompute();
      });
    kMdpRun = { pw, p };
  }
  /** K_mdp pour `pw` (calcul d'avance attendu ou réutilisé, sinon fait maintenant) ; l'appelant l'efface. */
  async function kMdpFor(pw: string): Promise<KMdp> {
    if (kMdpRun?.pw === pw) await kMdpRun.p;
    if (kMdpReady?.pw === pw) {
      const k = kMdpReady.k;
      kMdpReady = undefined;
      return k;
    }
    dropKMdp();
    return passwordKeyForCreate(pw, salt);
  }

  let report: (() => void) | undefined;
  const changed = () => {
    o.onChange?.();
    report?.();
    const w = waiters;
    waiters = [];
    for (const f of w) f();
  };
  const nextChange = () => new Promise<void>((r) => waiters.push(r));

  function totalOf(e: El): number {
    return e.chunks * CHUNK_CT + (e.first === 0 && e.chunks > 0 ? HEADER : 0);
  }

  // --- création -------------------------------------------------------------------------

  async function obtain(solve: DraftOpts["solveCaptcha"], prepared: ReturnType<NonNullable<DraftOpts["prepared"]>>, signal?: AbortSignal): Promise<Created> {
    if (!solve) throw new Error("captcha");
    prepared?.proof.catch(() => undefined);
    const kLien = newKLien();
    const sGestion = newSGestion();
    const acc = await deriveAccess(kLien);
    try {
      let cap = prepared && prepared.cap.expiresAt - performance.now() > PREPARED_MIN_LEFT_MS ? takeCaptcha(prepared.cap, origin) : undefined;
      let proof: Promise<CaptchaProof>;
      if (cap !== undefined) proof = prepared!.proof;
      else {
        const fresh = await abortable(readCaptcha(c), signal);
        throwIfAborted(signal);
        cap = takeCaptcha(fresh, origin)!;
        proof = solve(fresh.challenge);
      }
      const fields = proofFields(await abortable(proof, signal));
      const wait = cap.receivedAt + CAPTCHA_MIN_MS - performance.now();
      if (wait > 0) await sleep(wait, signal);
      throwIfAborted(signal);
      // Réservation : fichiers déjà placés et en attente, au plus CREATE_SEGMENTS segments
      // (D42-6 : le serveur refuse plus) ; la suite vient par grow, au fil de l'envoi.
      const pending = segmentsOfChunks(usedChunks() + chunksNeeded([...els.values()].filter((e) => e.first < 0).map((e) => e.src.size)));
      const bucket = reservationFor(Math.min(CREATE_SEGMENTS, dataSegments, pending), palier);
      // Jeton de la formule : pris ici, juste avant la création (jamais plus tôt).
      const pris = palier === 0 ? undefined : await o.jeton!();
      // Jamais interrompue : un brouillon créé resterait inconnu.
      const r = await api.create(c, acc.kAcces, sGestion, { bucket, hp: "", shown_at: cap.shownAt, ...fields }, pris?.jeton).catch(async (e: unknown) => {
        if (nonDepense(e)) await pris?.rendre().catch(() => undefined);
        throw e;
      });
      // Place du jour : cette réservation (au moins PARTAGE_MIN pour un partage gratuit, D42-104)
      // plus ce que la connexion peut encore réserver.
      if (r.dayLeft !== undefined) allowance = (palier === 0 ? Math.max((bucket - 1) * CHUNK, PARTAGE_MIN) : (bucket - 1) * CHUNK) + r.dayLeft;
      return { creeLe: Date.now(), kLien, sGestion, token: r.uploadToken, bucket, payes: palier === 0 ? 0 : 1 };
    } catch (e) {
      kLien.fill(0);
      sGestion.fill(0);
      throw e;
    } finally {
      acc.kAcces.fill(0);
    }
  }

  function adopt(cr: Created) {
    if (closed) {
      void api.destroy(c, { sGestion: cr.sGestion }, true).catch(() => undefined);
      // En-tête déjà écrit par destroy : les secrets ne servent plus (comme lost).
      cr.kLien.fill(0);
      cr.sGestion.fill(0);
      return;
    }
    created = cr;
    deadline = Date.now() + SERVER_STALL_MS;
    keepTimer ??= setInterval(() => void ping(), o.keepMs ?? KEEP_MS);
    changed();
    void pump();
  }

  // --- défi demandé d'avance (A6) ------------------------------------------------------
  // À l'arrivée sur la page d'envoi : défi lu et preuve lancée tout de suite ; le minimum de 3 s
  // du serveur s'écoule pendant la composition. Un défi échu (2 min) n'est pas renouvelé ici :
  // obtain en demande alors un neuf, comme sans warm.
  let warmed: { cap: PreparedCaptcha; proof: Promise<CaptchaProof> } | undefined;
  let warming: Promise<void> | undefined;
  function warm() {
    const solve = o.solveCaptcha;
    if (!solve || closed || created || creating || warming) return;
    if (warmed && warmed.cap.expiresAt - performance.now() > PREPARED_MIN_LEFT_MS) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    warming = readCaptcha(c)
      .then(
        (cap) => {
          if (closed || created) return;
          const proof = solve(cap.challenge);
          proof.catch(() => undefined);
          warmed = { cap, proof };
        },
        () => undefined, // échec : obtain demandera un défi au premier fichier
      )
      .finally(() => {
        warming = undefined;
      });
  }
  /** Défi d'avance, à usage unique (sinon celui fourni par l'appelant). */
  function takeWarm(): ReturnType<NonNullable<DraftOpts["prepared"]>> {
    const w = warmed;
    warmed = undefined;
    return w ?? o.prepared?.();
  }

  /** Création en cours : adoptée à son arrivée, même si le clic qui l'a demandée est annulé entre-temps. */
  function creer(p: Promise<Created>): Promise<Created> {
    creating = p;
    p.then(
      (cr) => {
        creating = null;
        adopt(cr);
      },
      () => {
        creating = null;
        changed();
      },
    );
    return p;
  }

  /** Création en arrière-plan au premier fichier ; un échec attend le clic (finalize). */
  function background() {
    if (!o.auto || created || creating || backgroundFailed || closed || els.size === 0) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    // Défi d'avance en cours de lecture : attendu, pour ne pas en demander un second.
    creer((warming ?? Promise.resolve()).then(() => obtain(o.solveCaptcha, takeWarm()))).catch(() => {
      backgroundFailed = true;
    });
  }

  /** Fichier ajouté hors ligne ou page cachée : la création part au retour, sans autre geste. */
  function ecouter(oui: boolean) {
    const m = oui ? "addEventListener" : "removeEventListener";
    if (typeof window !== "undefined") window[m]("online", background);
    if (typeof document !== "undefined") document[m]("visibilitychange", background);
  }
  if (o.auto) ecouter(true);

  async function ping() {
    const cr = created;
    if (!cr || closed) return;
    try {
      await authed(cr, (t) => api.keep(c, t));
    } catch (e) {
      // Pendant l'appel final, un 404 veut peut-être dire « partage prêt » : finish tranche.
      if (e instanceof api.HttpError && e.status === 404 && !conclusion) lost(cr);
    }
  }

  // --- reprise après un redémarrage du serveur (D42-31) ----------------------------------
  // Le serveur garde le brouillon, ses segments acquittés et sa réservation, mais un jeton
  // d'envoi ne survit pas à son redémarrage (clé tirée au démarrage) : le 404 qu'il rend est
  // suivi d'une reprise par S_gestion (POST /api/manage/resume), une seule pour tous les appels
  // en cours, puis l'appel est refait avec le jeton neuf. Rien d'acquitté n'est renvoyé (le
  // moteur ne rechiffre pas une plage déjà produite) ; ce qui ne l'était pas l'est par les
  // nouveaux essais habituels. Brouillon inconnu du serveur (échu, effacé) : le 404 d'origine,
  // et le repli d'avant (lost : tout repart sous un nouveau brouillon).

  /** Appel porteur du jeton d'envoi, repris après un redémarrage du serveur (resumeDraft). */
  async function authed<T>(cr: Created, f: (token: string) => Promise<T>): Promise<T> {
    const used = cr.token;
    try {
      return await f(used);
    } catch (e) {
      if (!(e instanceof api.HttpError && e.status === 404) || closed || created !== cr) throw e;
      if (!(await resumeDraft(cr, used))) throw e;
      return f(cr.token);
    }
  }

  /**
   * Jeton neuf pour le brouillon cr (vrai), ou brouillon inconnu du serveur (faux). Déjà repris
   * depuis le jeton `used` : vrai tout de suite. Coupure : l'erreur passe (nouvel essai de l'appelant).
   */
  function resumeDraft(cr: Created, used: string): Promise<boolean> {
    if (cr.token !== used) return Promise.resolve(true);
    cr.resuming ??= api
      .resume(c, cr.sGestion)
      .then(
        (r) => {
          cr.token = r.uploadToken;
          cr.bucket = Math.max(cr.bucket, r.bucket);
          // D42-85 : le serveur relu (un redémarrage peut perdre une tranche payée non écrite).
          cr.payes = r.payes;
          return true;
        },
        (e: unknown) => {
          if (e instanceof api.HttpError && e.status === 404) return false;
          throw e;
        },
      )
      .finally(() => {
        cr.resuming = undefined;
      });
    return cr.resuming;
  }

  /** Brouillon effacé par le serveur (échéance, ou inconnu après un redémarrage) : tout repartira sous un nouveau. */
  function lost(cr: Created) {
    if (created !== cr) return;
    created = null;
    // Au cas où il existerait encore (404 d'un essai rejoué) : destruction au mieux.
    void api.destroy(c, { sGestion: cr.sGestion }, true).catch(() => undefined);
    cr.kLien.fill(0);
    cr.sGestion.fill(0);
    for (const e of els.values()) {
      e.ac.abort();
      e.ac = new AbortController();
      e.first = -1;
      e.sealer?.forget();
      e.sealer = undefined;
      e.acked = e.inflight = e.partsDone = e.reach = 0;
      e.touched = false;
      e.phase = "attente";
      e.error = undefined;
    }
    voids = [];
    topRecu = 0;
    holds.clear();
    stuck.clear();
    // Pas de nouvelle création en arrière-plan (un serveur qui répond 404 en boucle ferait
    // créer brouillon sur brouillon) : elle attend le clic ; une finalisation en cours échoue.
    backgroundFailed = true;
    losses++;
    changed();
  }

  // --- place --------------------------------------------------------------------------
  // Empaquetage contigu (décision du propriétaire du 6 décembre, campagne d'essais, n° 23) :
  // tout élément, petit ou grand, prend ses ⌈taille / 64 Kio⌉ morceaux consécutifs au premier
  // ajustement, à cheval sur des segments s'il le faut (une requête par segment touché) ;
  // segments en cours d'effacement et morceaux retirés exclus. Avant, un élément d'un segment
  // ou plus partait d'une frontière de segment et gardait son dernier segment pour lui seul
  // (jusqu'à 4 Mio perdus par fichier : 200 photos de 8 Mo ne tenaient pas sous 2 Go).

  function takenChunks(): Uint8Array {
    const t = new Uint8Array(dataChunks);
    for (const e of els.values()) {
      if (e.first < 0 || e.chunks === 0) continue;
      // En erreur : seule la place déjà partie reste prise (un essai neuf la reprend ailleurs) ;
      // un élément placé derrière laisserait sinon un trou jamais reçu (D42-6) ou un grow refusé.
      const end = e.phase === "erreur" ? Math.min(e.first + e.chunks, e.reach) : e.first + e.chunks;
      if (end > e.first) t.fill(1, e.first, end);
    }
    for (const h of holds) t.fill(1, h.from * SEG_CHUNKS, h.to * SEG_CHUNKS);
    for (const [a, z] of voids) t.fill(1, a, z);
    return t;
  }

  /** Fin (morceau exclu) de la place prise la plus haute. */
  function usedChunks(): number {
    const t = takenChunks();
    let hi = t.length;
    while (hi > 0 && t[hi - 1] === 0) hi--;
    return hi;
  }

  function place(size: number): number {
    const n = footprintFor(size);
    if (n === 0) return 0;
    const t = takenChunks();
    for (let a = 0, run = 0; a < dataChunks; a++) {
      run = t[a] ? 0 : run + 1;
      if (run === n) return a - n + 1;
    }
    throw new Error("trop_gros");
  }

  /** Segment n encore refusé par Grow : hors de la réservation et trop loin du dernier acquitté. */
  const loin = (cr: Created, n: number) => (n + 1) * SEG_CHUNKS + 1 > cr.bucket && n >= topRecu + GROW_MARGIN;

  /**
   * Place de e. Au-delà du dernier segment acquitté, une place partie puis abandonnée (élément
   * retiré ou en erreur) n'est peut-être jamais arrivée : laissée là, elle éloigne les éléments
   * suivants jusqu'au refus de Grow. Elle est donc effacée sur le serveur, puis réutilisée.
   */
  async function placer(cr: Created, e: El, size: number): Promise<void> {
    const signal = e.ac.signal;
    for (;;) {
      throwIfAborted(signal);
      const bas = topRecu * SEG_CHUNKS;
      const vivant = [...els.values()].some((x) => x.first >= 0 && x.phase !== "erreur" && x.first + x.chunks > bas);
      if (!vivant && partants === 0 && usedChunks() > bas) {
        if (stuck.size > 0) {
          await effacerRestes();
          continue;
        }
        if (![...holds].some((h) => h.to > topRecu)) {
          await rendre(cr);
          continue;
        }
      }
      e.first = place(size);
      if (!loin(cr, Math.floor(e.first / SEG_CHUNKS))) return;
      e.first = -1;
      await abortable(nextChange(), signal);
    }
  }

  /** Efface sur le serveur toute la place prise au-delà de `topRecu` (plus rien n'y vit), puis la rend. */
  async function rendre(cr: Created): Promise<void> {
    const bas = topRecu * SEG_CHUNKS;
    const h: Hold = { from: topRecu, to: Math.ceil(usedChunks() / SEG_CHUNKS), bytes: 0 };
    for (const x of els.values()) {
      if (x.first < 0 || x.phase !== "erreur" || x.reach <= bas) continue;
      voids.push([x.first, x.reach]);
      x.first = -1;
      x.reach = 0;
      x.touched = false;
    }
    voids = voids.filter(([a]) => a < bas).map(([a, z]) => [a, Math.min(z, bas)]);
    holds.add(h);
    const ok = await eraseOnServer(cr, h);
    if (created !== cr) return;
    holds.delete(h);
    if (!ok) voids.push([bas, h.to * SEG_CHUNKS]);
    changed();
    if (!ok) throw new Error("reseau");
  }

  /** Effacements restés en échec : réessayés ; « reseau » s'ils échouent encore. */
  async function effacerRestes(): Promise<void> {
    const cr = created;
    for (const h of [...stuck]) {
      // Pris avant l'effacement : demandé deux fois, le second toucherait une place déjà reprise.
      if (!stuck.delete(h)) continue;
      const ok = !cr || (await eraseOnServer(cr, h));
      if (ok) holds.delete(h);
      else if (created === cr) stuck.add(h);
      changed();
      if (!ok) throw new Error("reseau");
    }
  }

  // --- envoi ----------------------------------------------------------------------------

  async function pump() {
    if (pumping) return;
    pumping = true;
    // Éléments en cours d'envoi lancés par cette pompe (ELEMENTS_IN_FLIGHT) ; `grand` : l'un
    // d'eux occupe des segments entiers (il part seul).
    const actifs = new Set<Promise<void>>();
    let grand = false;
    try {
      for (;;) {
        const cr = created;
        if (!cr || closed) break;
        const e = [...els.values()].find((x) => x.phase === "attente");
        if (!e) break;
        const petit = isSmall(e.src.size);
        if (actifs.size > 0 && (!petit || grand || actifs.size >= ELEMENTS_IN_FLIGHT)) {
          await Promise.race(actifs);
          continue;
        }
        // send passe l'élément en « chiffrement » sans attendre : il n'est plus repris ici.
        const run = send(cr, e);
        e.done = run.catch(() => undefined);
        if (!petit) grand = true;
        const fin: Promise<void> = e.done.then(() => {
          actifs.delete(fin);
          if (!petit) grand = false;
        });
        actifs.add(fin);
      }
      await Promise.all(actifs);
    } finally {
      pumping = false;
    }
    // Un élément ajouté pendant les derniers envois : repris.
    if (created && !closed && [...els.values()].some((x) => x.phase === "attente")) void pump();
  }

  /** Agrandissements de la réservation, un à la fois (le serveur refuse deux Grow en même temps). */
  let growChain: Promise<unknown> = Promise.resolve();

  async function send(cr: Created, e: El): Promise<void> {
    const signal = e.ac.signal;
    try {
      e.phase = "chiffrement";
      changed();
      e.data ??= o.prepare ? await o.prepare(e.src) : e.src;
      throwIfAborted(signal);
      e.chunks = footprintFor(e.data.size);
      await placer(cr, e, e.data.size);
      deadline = Math.max(deadline, Date.now() + SERVER_STALL_MS);
      const sealer = await elementSealer(e.data, e.first, palier);
      e.sealer = sealer;
      e.parts = sealer.pieces.length;
      // A13 : PUT_IN_FLIGHT envois au plus en même temps (le serveur accepte 3 segments au-delà du
      // dernier reçu, et 4 envois par jeton) ; chiffrement toujours dans l'ordre, une
      // fois par plage. Le premier échec arrête l'élément ; les envois partis sont attendus.
      const sending = new Map<number, number>(); // plage → octets partis de cet essai
      const flying = new Set<Promise<void>>();
      const failure: { hit: boolean; e?: unknown } = { hit: false }; // objet : lu après les envois (fermetures)
      const show = () => {
        let n = 0;
        for (const b of sending.values()) n += b;
        e.inflight = n;
        changed();
      };
      try {
        for (const [j, p] of sealer.pieces.entries()) {
          await abortable(Promise.resolve().then(() => hooks.pause?.()), signal);
          throwIfAborted(signal);
          if (failure.hit) throw failure.e;
          // Réservation agrandie au fil de l'envoi (le serveur n'accepte que 3 segments
          // au-delà du dernier reçu).
          const n = p.seg;
          while (flying.size > 0 && loin(cr, n)) await Promise.race(flying);
          if (failure.hit) throw failure.e;
          if ((n + 1) * SEG_CHUNKS + 1 > cr.bucket) {
            const need = reservationFor(n + 1, palier);
            // Un à la fois, et pas deux fois : un autre élément a pu agrandir pendant l'attente.
            const g = growChain.then(async () => {
              if ((n + 1) * SEG_CHUNKS + 1 <= cr.bucket) return;
              await withBudget(Date.now() + SERVER_STALL_MS, { signal }, (s) => authed(cr, (t) => api.grow(c, t, need, s)));
              cr.bucket = Math.max(cr.bucket, need);
            });
            growChain = g.catch(() => undefined);
            await g;
          }
          // D42-85, D42-97 : partage payant, les tranches de 10 Mio de ce segment payées avant l'envoi.
          if (palier !== 0 && !couvert(n, cr.payes)) await payerJusqua(cr, n, false, signal);
          const data = await sealer.piece(j);
          // Le chiffrement ne s'interrompt pas : brouillon perdu ou élément retiré entre-temps →
          // on s'arrête ici, sans remettre l'élément en « envoi ».
          throwIfAborted(signal);
          if (failure.hit) throw failure.e;
          e.phase = "envoi";
          changed();
          e.touched = true;
          e.reach = Math.max(e.reach, n * SEG_CHUNKS + p.from + p.chunks);
          // Segment entier : envoi simple ; sinon, plage de morceaux (?from).
          const from = p.from === 0 && p.chunks === SEG_CHUNKS ? undefined : p.from;
          const putOnce = () =>
            withBudget(deadline, { signal, onRetry: (r) => hooks.onRetry?.(r) }, (s) =>
              authed(cr, (t) =>
                api.putSegment(c, t, n, data, (b) => {
                  sending.set(j, Math.min(b, data.length));
                  show();
                }, s, from),
              ),
            );
          // 402 « jetons » : le serveur n'a pas (ou plus) cette tranche payée (paiement coupé,
          // redémarrage) : payée, puis un seul nouvel envoi.
          const put = putOnce().catch(async (err: unknown) => {
            if (!(palier !== 0 && err instanceof api.HttpError && err.status === 402 && err.code === "jetons")) throw err;
            await payerJusqua(cr, n, true, signal);
            return putOnce();
          }).then(
            () => {
              sending.delete(j);
              if (created === cr) topRecu = Math.max(topRecu, n + 1);
              e.acked += data.length;
              e.partsDone++;
              deadline = Date.now() + SERVER_STALL_MS;
              show();
            },
            (err: unknown) => {
              sending.delete(j);
              if (!failure.hit) Object.assign(failure, { hit: true, e: err });
              show();
            },
          );
          flying.add(put);
          void put.finally(() => flying.delete(put));
          if (flying.size >= PUT_IN_FLIGHT) await Promise.race(flying);
          if (failure.hit) throw failure.e;
        }
        await Promise.all(flying);
        if (failure.hit) throw failure.e;
      } finally {
        await Promise.all(flying); // jamais rejetées : chaque envoi rend son erreur dans `failure`
      }
      e.phase = "pret";
      changed();
    } catch (err) {
      e.inflight = 0;
      if (signal.aborted || isAbort(err)) return;
      if (err instanceof api.HttpError && err.status === 404) return lost(cr);
      e.phase = "erreur";
      e.error = senderError(err);
      changed();
    }
  }

  /**
   * D42-85, D42-97 : paie les tranches de 10 Mio jusqu'au segment n compris (jetonsPour(n + 1)),
   * par paiements de 100 jetons au plus (api.JETONS_PAR_PAIEMENT), un paiement à la fois (et pas
   * deux fois : un autre élément a pu payer pendant l'attente). `refuse` : le serveur vient de
   * répondre 402 pour n, il a au plus jetonsPour(n + 1) − 1 tranches. Jetons refusés par le serveur
   * (il répond alors toujours un code d'erreur) : rendus au portefeuille ; coupure ou 5xx du
   * mandataire (sans code) : ils ont pu être dépensés, jamais rendus (un jeton dépensé échouerait
   * plus tard) ni rejoués.
   */
  let payChain: Promise<unknown> = Promise.resolve();
  function payerJusqua(cr: Created, n: number, refuse: boolean, signal: AbortSignal): Promise<void> {
    const g = payChain.then(async () => {
      if (refuse) cr.payes = Math.min(cr.payes, jetonsPour(n + 1) - 1);
      while (!couvert(n, cr.payes)) {
        throwIfAborted(signal);
        if (!o.jetons) throw new Error("aucun_jeton");
        const lot = await o.jetons(Math.min(api.JETONS_PAR_PAIEMENT, jetonsPour(n + 1) - cr.payes));
        try {
          cr.payes = Math.max(cr.payes, await authed(cr, (t) => api.pay(c, t, lot.jetons)));
        } catch (e) {
          if (nonDepense(e)) await lot.rendre().catch(() => undefined);
          throw e;
        }
      }
    });
    payChain = g.catch(() => undefined);
    return g;
  }

  /**
   * Efface sur le serveur les segments d'un élément retiré : un effacement à la
   * fois (le serveur répond 503 « busy » à deux opérations simultanées), nouveaux essais
   * 1, 2, 4… 30 s jusqu'à l'échéance SERVER_STALL_MS ; 404 : brouillon déjà effacé. Rend
   * faux si l'effacement n'a pas pu se faire.
   */
  let eraseChain: Promise<unknown> = Promise.resolve();
  function eraseOnServer(cr: Created, h: Hold): Promise<boolean> {
    const run = eraseChain.then(async () => {
      try {
        await withBudget(Date.now() + SERVER_STALL_MS, {}, (s) => authed(cr, (t) => api.erase(c, t, h.from, h.to, s)));
        return true;
      } catch (e) {
        return e instanceof api.HttpError && e.status === 404;
      }
    });
    eraseChain = run;
    return run;
  }

  /**
   * Retire e : envoi interrompu et attendu, puis segments effacés ; la place reste prise (et
   * comptée dans `removing`) jusqu'au succès de l'effacement.
   */
  async function drop(e: El) {
    e.ac.abort();
    els.delete(e.id);
    // abort fait : plus aucun envoi ne part ; seuls les morceaux [first, sent) ont pu partir
    // (D42-6 : le reste de sa place est libre aussitôt). Les segments entièrement à lui parmi
    // eux sont gardés puis effacés sur le serveur ; ses autres morceaux partis, dans un segment
    // partagé avec un voisin (début ou fin de l'élément), restent exclus et sont remplacés
    // d'aléa par le serveur à finalize (void), comme ceux d'un petit élément.
    const end = e.first + e.chunks;
    const sent = e.first >= 0 && e.chunks > 0 && e.touched ? Math.min(end, e.reach) : e.first;
    const from = Math.ceil(e.first / SEG_CHUNKS);
    const to = Math.min(Math.floor(end / SEG_CHUNKS), Math.ceil(sent / SEG_CHUNKS));
    const hold: Hold | null = sent > e.first && from < to ? { from, to, bytes: e.data?.size ?? e.src.size } : null;
    if (hold) holds.add(hold);
    const [lo, hi] = hold ? [from * SEG_CHUNKS, to * SEG_CHUNKS] : [sent, sent];
    for (const r of [[e.first, Math.min(sent, lo)], [Math.max(e.first, hi), sent]] as [number, number][]) if (r[0] < r[1]) voids.push(r);
    changed();
    let ok = true;
    partants++;
    try {
      await e.done; // jamais rejetée
      partants--;
      e.sealer?.forget();
      const cr = created;
      if (cr && hold) ok = await eraseOnServer(cr, hold);
    } finally {
      if (hold && ok) holds.delete(hold);
      if (hold && !ok) stuck.add(hold);
      // Place rendue : un élément qui ne tenait pas (« trop_gros », rien d'envoyé) retente seul.
      for (const x of els.values())
        if (x.phase === "erreur" && !x.touched && x.error instanceof Error && x.error.message === "trop_gros") {
          x.phase = "attente";
          x.error = undefined;
        }
      changed();
      void pump();
    }
  }

  function fresh(id: string, src: Blob): El {
    const chunks = footprintFor(src.size);
    return { id, src, first: -1, chunks, reach: 0, parts: Math.ceil(chunks / SEG_CHUNKS), partsDone: 0, phase: "attente", acked: 0, inflight: 0, ac: new AbortController(), touched: false };
  }

  // --- interface ------------------------------------------------------------------------

  const erasing = new Set<Promise<void>>();
  /** Éléments en cours de relance (restart), absents de `els` jusqu'à la fin de l'effacement. */
  const restarting = new Set<string>();

  /**
   * Aligne le brouillon sur la liste des fichiers (id, contenu) : nouveaux mis en file,
   * absents retirés (envoi interrompu, segments effacés), contenu changé renvoyé.
   */
  function syncList(list: { id: string; data: Blob }[]) {
    if (closed) return;
    if (finalizing) {
      deferred = list;
      return;
    }
    const want = new Map(list.map((x) => [x.id, x.data]));
    for (const id of restarting) if (!want.has(id)) restarting.delete(id); // retiré pendant sa relance
    for (const e of [...els.values()]) {
      const d = want.get(e.id);
      if (d !== e.src) {
        const p = drop(e);
        erasing.add(p);
        void p.finally(() => erasing.delete(p));
      }
    }
    for (const [id, data] of want)
      if (!els.has(id))
        els.set(id, fresh(id, data));
    changed();
    background();
    precompute();
    void pump();
  }

  /** Élément en erreur relancé : envoi interrompu et effacé, puis clé neuve, place neuve. */
  function restart(e: El): Promise<void> {
    restarting.add(e.id);
    const p = drop(e).then(() => {
      // Retiré entre-temps, ou déjà remis en file par syncList ou finalize.
      if (!restarting.delete(e.id) || els.has(e.id) || closed) return;
      els.set(e.id, fresh(e.id, e.src));
      backgroundFailed = false;
      changed();
      background();
      void pump();
    });
    erasing.add(p);
    void p.finally(() => erasing.delete(p));
    return p;
  }

  return {
    get created() {
      return created !== null;
    },
    /** Octets d'éléments retirés dont l'effacement sur le serveur n'est pas encore confirmé. */
    get removing() {
      let n = 0;
      for (const h of holds) n += h.bytes;
      return n;
    },
    /** Aligne le brouillon sur la liste des fichiers (syncList). */
    sync: syncList,
    /** Arrivée sur la page d'envoi : défi anti-robot demandé et preuve lancée d'avance (A6). */
    warm,
    /**
     * Mot de passe généré affiché (A5) : K_mdp calculé d'avance, recalculé à chaque changement.
     * Un mot de passe d'une autre forme n'est pas calculé (finalize le refusera). null : partage
     * sans mot de passe (D42-28), rien à calculer (un K_mdp d'avance est effacé).
     */
    password(pw: string | null) {
      if (closed) return;
      wantPw = pw !== null && isGeneratedPassword(pw) ? pw : undefined;
      if (kMdpReady && kMdpReady.pw !== wantPw) dropKMdp();
      precompute();
    },
    /**
     * Quota du jour (connu à la création du brouillon) : `fits(n)` dit si n segments de données
     * tiennent dans ce que la connexion peut encore réserver (le serveur débite un palier entier) ;
     * `left` : octets réservables au total pour ce partage. undefined : inconnu (pas encore créé).
     */
    day(): { fits: (segments: number) => boolean; left: number } | undefined {
      const a = allowance;
      if (a === undefined) return undefined;
      return {
        left: a,
        fits: (n) => {
          try {
            return (reservationFor(Math.min(n, dataSegments), palier) - 1) * CHUNK <= a;
          } catch {
            return true; // au-delà de la formule : « trop gros », dit ailleurs
          }
        },
      };
    },
    status(id: string): ElementStatus | undefined {
      const e = els.get(id);
      return e && { phase: e.phase, sent: e.acked + e.inflight, total: totalOf(e), error: e.error };
    },
    /** Octets chiffrés envoyés et à envoyer, tous fichiers confondus. */
    progress(): { sent: number; total: number } {
      let sent = 0, total = 0;
      for (const e of els.values()) {
        sent += e.acked + e.inflight;
        total += totalOf(e);
      }
      return { sent, total };
    },
    /** Fenêtre d'envoi du brouillon : sa création et la durée de la formule ; undefined avant. */
    get fenetre(): { debut: number; ms: number } | undefined {
      return created ? { debut: created.creeLe, ms: limitesDe(formule).envoiMs } : undefined;
    },
    /** Réessayer un fichier en erreur : clé neuve, place neuve. */
    retry(id: string) {
      const e = els.get(id);
      if (finalizing || !e || e.phase !== "erreur") return;
      void restart(e);
    },
    /** Abandon (onglet fermé, retour, liste vidée) : brouillon détruit en keepalive (promesse : fin de la requête). */
    abandon(): Promise<void> {
      if (closed) return Promise.resolve();
      closed = true;
      deferred = null;
      wantPw = undefined;
      dropKMdp(); // un calcul en cours est effacé à son arrivée (closed)
      clearInterval(keepTimer);
      ecouter(false);
      wake?.();
      for (const e of els.values()) {
        e.ac.abort();
        e.sealer?.forget();
      }
      const cr = created;
      created = null;
      if (!cr) return creating ? creating.then(() => undefined, () => undefined) : Promise.resolve();
      const p = api.destroy(c, { sGestion: cr.sGestion }, true).catch(() => undefined);
      cr.kLien.fill(0);
      cr.sGestion.fill(0);
      return p;
    },
    finalize: (items: { id: string; item: Item }[], f: CreateOpts) => finalize(items, f),
  };

  async function finalize(list: { id: string; item: Item }[], f: CreateOpts): Promise<{ link: string; manage: string; expiresInS: number; title?: string }> {
    const lim = limitesDe(formule);
    if (!lim.ttlHours.includes(f.ttlHours)) throw new Error("duree_invalide");
    if (!Number.isInteger(f.maxOpens) || f.maxOpens < 1 || f.maxOpens > lim.maxOpens) throw new Error("ouvertures_invalides");
    f.prepared?.proof.catch(() => undefined);
    // Mot de passe de la forme générée (D41-15) : refusé avant toute requête. Sans mot de passe
    // (D42-28) : null explicite seulement (un oubli, undefined, reste refusé).
    const noPassword = f.password === null;
    if (!noPassword && (typeof f.password !== "string" || !isGeneratedPassword(f.password))) throw new Error("mot_de_passe_non_genere");
    throwIfAborted(f.signal);
    if (closed) throw new NotFoundError();
    if (finalizing) throw new Error("finalisation_en_cours");
    finalizing = true;
    const stopped = () => {
      if (closed) throw new NotFoundError(); // abandon pendant l'attente
    };
    try {
      hooks = { pause: f.pause, onRetry: f.onRetry };
      // « Réessayer » : un élément en erreur relançable repart (clé et place neuves)
      // avant l'attente ; un fichier devenu illisible ne le serait pas davantage.
      for (const { id } of list) {
        const e = els.get(id);
        if (e && e.phase === "erreur" && canRestart(e.error)) void restart(e);
      }
      let lastProg: [number, number] | undefined;
      let lastBytes: [number, number] | undefined;
      // Note jamais remise au brouillon (appel direct, createShare) : envoyée maintenant. Son
      // texte est vérifié (UTF-8, au plus TEXT_MAX points de code) avant tout envoi.
      for (const { id, item } of list) {
        if (item.kind !== "text" || els.has(id)) continue;
        const data = await textBlob(item.data);
        if (els.has(id)) continue; // relancée entre-temps
        els.set(id, fresh(id, data));
        changed();
        background();
        void pump();
      }
      await waitOrWake(Promise.all([...erasing]), f.signal);
      stopped();
      const lossesAtStart = losses;
      await effacerRestes();
      for (;;) {
        stopped();
        if (losses !== lossesAtStart) throw new NotFoundError(); // brouillon perdu pendant l'attente
        if (!created) {
          const p = creating ?? creer(obtain(f.solveCaptcha, f.prepared ?? takeWarm(), f.signal));
          await waitOrWake(p, f.signal).catch((e: unknown) => {
            throw senderError(e);
          });
          stopped();
          continue;
        }
        throwIfAborted(f.signal);
        const files = list.map((x) => els.get(x.id));
        if (files.some((e) => e === undefined)) throw new Error("element_inconnu");
        const failed = files.findIndex((e) => e!.phase === "erreur");
        if (failed >= 0) throw markElementFailure(failed, files[failed]!.error);
        report = () => {
          if (!created || files.some((e) => !els.has(e!.id))) return;
          const total = files.reduce((n, e) => n + totalOf(e!), 0);
          const sent = files.reduce((n, e) => n + e!.acked + e!.inflight, 0);
          const segsDone = files.reduce((n, e) => n + e!.partsDone, 0);
          const segsTotal = files.reduce((n, e) => n + e!.parts, 0);
          // Émis seulement quand la valeur change ; octets : maximum atteint (monotone).
          // Premier signal toujours (0, n) : « partage créé » pour l'écran d'envoi.
          if (lastProg === undefined && segsDone > 0) {
            lastProg = [0, segsTotal];
            f.onProgress?.(0, segsTotal);
          }
          if (lastProg === undefined || lastProg[0] !== segsDone || lastProg[1] !== segsTotal) {
            lastProg = [segsDone, segsTotal];
            f.onProgress?.(segsDone, segsTotal);
          }
          const shown = Math.min(sent, total);
          if (lastBytes === undefined || lastBytes[1] !== total || shown > lastBytes[0]) {
            lastBytes = [Math.max(shown, lastBytes?.[1] === total ? lastBytes[0] : 0), total];
            f.onBytes?.(lastBytes[0], total);
          }
        };
        report();
        if (created && files.every((e) => e!.phase === "pret")) break;
        await waitOrWake(nextChange(), f.signal);
      }
      stopped();
      deadline = Date.now() + SERVER_STALL_MS;
      return await finish(created!, list, f);
    } catch (e) {
      throw failedElement(e) !== undefined ? e : senderError(e);
    } finally {
      hooks = {};
      report = undefined;
      finalizing = false;
      const later = deferred;
      deferred = null;
      if (later && !closed) syncList(later);
      precompute(); // échec : K_mdp prêt pour le prochain clic (succès : brouillon clos, rien)
    }
  }

  /** Attente d'une finalisation, interrompue par l'annulation (signal) ou par l'abandon (wake). */
  function waitOrWake<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    if (closed) return Promise.reject(new NotFoundError());
    return new Promise<T>((res, rej) => {
      wake = () => rej(new NotFoundError());
      abortable(p, signal).then(res, rej);
    }).finally(() => {
      wake = undefined;
    });
  }

  /**
   * Morceaux de petits éléments retirés à remplacer, dans le palier final hors
   * morceau du manifeste, triés et fusionnés ; au plus MAX_VOID plages (au-delà, ils restent
   * chiffrés sous une clé oubliée, indéchiffrables).
   */
  function voidRanges(bucket: number): [number, number][] {
    const out: [number, number][] = [];
    for (const [a, z0] of [...voids].sort((x, y) => x[0] - y[0])) {
      const z = Math.min(z0, bucket - 1);
      if (a >= z) continue;
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], z);
      else out.push([a, z]);
    }
    return out.slice(0, MAX_VOID);
  }

  async function finish(cr: Created, list: { id: string; item: Item }[], f: CreateOpts) {
    // Forme déjà vérifiée par finalize (null : sans mot de passe, D42-28).
    const noPassword = f.password === null;
    // R neuve à chaque finalisation (une ContentKeys par R, jamais recréée : moteur), opaque.
    const r = await newSeed();
    const wipe: Uint8Array[] = [];
    const engine: ({ free(): void } | undefined)[] = [r];
    try {
      const keys = await contentKeys(r);
      engine.push(keys);
      const entries: FinalEntry[] = [];
      for (const { id, item } of list) {
        const e = els.get(id)!;
        // Note (D41-36) : un élément comme un fichier, envoyé dès sa validation.
        if (item.kind === "text") entries.push({ kind: "text", name: item.name, mime: item.mime, size: e.data!.size, first: e.first, sealer: e.sealer! });
        else {
          // Empreinte des octets envoyés (e.data), jamais d'un autre Blob.
          const sum = await (o.sha256 ?? fileSha256)(e.data!).catch(() => undefined);
          throwIfAborted(f.signal);
          entries.push({ kind: "file", name: item.name, mime: item.mime, size: e.data!.size, first: e.first, sealer: e.sealer!, ...(item.clean ? { clean: item.clean } : {}), ...(sum && /^[0-9a-f]{64}$/.test(sum) ? { sha256: sum } : {}) });
        }
      }
      // Nom du partage : tel que saisi au moteur, qui le nettoie et refuse un nom
      // trop long (« titre_trop_long ») ; sa forme nettoyée, celle que lira le destinataire, est
      // rendue avec le lien pour « Lien prêt » et l'historique.
      const opts = { rights: f.rights as Rights | undefined, keepTtlH: f.keepTtlH as KeepTtl | undefined, title: f.title, palier, sansBourrage: o.sansBourrage ?? CREATION_SANS_BOURRAGE };
      const title = f.title === undefined ? undefined : await cleanTitle(f.title);
      // Empreintes en trop (200 fichiers aux noms très longs) : le manifeste déborderait ; il part
      // alors sans empreinte plutôt que d'empêcher l'envoi (le refus de validation n'use pas la
      // clé, moteur). Le composeur borne la taille sans les empreintes.
      const fin = await sealFinal(entries, keys, opts).catch((err: unknown) => {
        if (!(err instanceof Error && err.message === "manifeste_trop_gros" && entries.some((x) => x.kind === "file" && x.sha256))) throw err;
        return sealFinal(
          entries.map((x) => (x.kind === "file" ? { ...x, sha256: undefined } : x)),
          keys,
          opts,
        );
      });
      throwIfAborted(f.signal);
      // Sans mot de passe (D42-28) : K_sans = HKDF(K_lien, « shhdrop/v2/sans-mdp ») à la place de
      // K_mdp ; tout le reste (sel tiré, paramètres, V_preuve, E) part à l'identique : le serveur
      // ne distingue pas les deux sortes de partage.
      if (noPassword) dropKMdp();
      const kMdp = noPassword ? await noPasswordKey(cr.kLien) : await kMdpFor(f.password as string);
      wipe.push(kMdp);
      const ak = await accessKeys(cr.kLien, kMdp);
      engine.push(ak.kEnv);
      kMdp.fill(0);
      wipe.push(ak.kPreuve);
      const envelope = b64u(await seal(ak.kEnv, r, await shareId(cr.kLien), fin.header));
      forget(r);
      forget(ak.kEnv);
      throwIfAborted(f.signal);
      const body: api.FinalizeBody = {
        salt: b64u(salt),
        kdf_ops: KDF_CREATE.ops,
        kdf_mem: KDF_CREATE.mem,
        proof_v: b64u(ak.vPreuve),
        envelope,
        ttl_hours: f.ttlHours,
        max_opens: f.maxOpens,
        bucket: fin.bucket,
        header: b64u(fin.header),
        tail: b64u(fin.tail),
      };
      const v = voidRanges(fin.bucket);
      if (v.length > 0) body.void = v;
      conclusion = true;
      const expiresInS = await withBudget(deadline, f, async (s, attempt) => {
        try {
          // Reprise après un redémarrage (authed) ; si le brouillon est déjà « ready » (essai
          // précédent abouti sans réponse), la reprise rend 404 et status tranche ci-dessous.
          return await authed(cr, (t) => api.finalize(c, t, body, s));
        } catch (e) {
          // Essai précédent abouti sans réponse : status (S_gestion) tranche ; sans sa réponse
          // (coupure), nouvel essai : `lost` détruirait un partage peut-être prêt.
          if (attempt > 1 && e instanceof api.HttpError && e.status === 404) {
            const st = await api.status(c, cr.sGestion).catch((x: unknown) => {
              if (x instanceof api.HttpError && x.status === 404) return undefined;
              throw x;
            });
            if (st?.state === "ready") return st.expiresInS;
          }
          if (e instanceof api.HttpError && e.status === 404) lost(cr);
          throw e;
        }
      });
      closed = true;
      clearInterval(keepTimer);
      ecouter(false);
      const base = f.base ?? "/";
      // Lien « #l » (sans mot de passe, la marque reste dans le fragment) ou « #<K_lien> ».
      const link = noPassword ? await shareLinkNoPassword(origin, cr.kLien, base) : await shareLink(origin, cr.kLien, base);
      const out = { link, manage: await manageLink(origin, cr.sGestion, base), expiresInS, ...(title === undefined ? {} : { title }) };
      for (const e of els.values()) e.sealer?.forget();
      cr.kLien.fill(0);
      cr.sGestion.fill(0);
      created = null;
      return out;
    } finally {
      conclusion = false;
      for (const b of wipe) b.fill(0);
      for (const x of engine) forget(x);
    }
  }
}

/** Texte d'une note en Blob, vérifié : UTF-8 valide (« texte_invalide »), au plus TEXT_MAX points de code (« texte_trop_long »). */
export async function textBlob(data: Uint8Array<ArrayBuffer> | Blob): Promise<Blob> {
  if ((data instanceof Blob ? data.size : data.byteLength) > TEXT_BYTES_MAX) throw new Error("texte_trop_long");
  const raw = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    throw new Error("texte_invalide");
  }
  if ([...text].length > TEXT_MAX) throw new Error("texte_trop_long");
  return new Blob([raw]);
}

export type Draft = ReturnType<typeof createDraft>;

/**
 * Un élément de la liste n'a pas pu être envoyé : finalize rejette avec l'erreur de
 * son envoi, telle quelle (contrat de createShare), et `failedElement` en donne le rang dans la
 * liste finalisée. Sert à ne jamais prendre un refus d'envoi (`bad_request` d'un PUT) pour un
 * échec anti-robot, et à désigner la ligne en cause.
 */
const failedAt = new WeakMap<object, number>();
export function failedElement(e: unknown): number | undefined {
  return typeof e === "object" && e !== null ? failedAt.get(e) : undefined;
}
export function markElementFailure(index: number, e: unknown): unknown {
  // Erreur non objet (jamais en pratique) : enveloppée pour pouvoir être marquée.
  const err = typeof e === "object" && e !== null ? e : new Error(String(e));
  failedAt.set(err, index);
  return err;
}

/** Erreur d'envoi d'un élément qu'un nouvel essai peut lever (pas un fichier devenu illisible). */
function canRestart(e: unknown): boolean {
  if (e instanceof DOMException && (e.name === "NotReadableError" || e.name === "NotFoundError")) return false;
  return !(e instanceof Error && e.message === "trop_gros");
}

/** Plages de void envoyées au plus (limite du serveur) ; au-delà, restent indéchiffrables. */
export const MAX_VOID = 512;

