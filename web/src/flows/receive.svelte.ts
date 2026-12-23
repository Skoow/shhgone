// Ouverture d'un partage par le destinataire (UI §9.7, §9.11, §12.1 ; spec §5.2, §32).
//
// Le lien (qui contient K_lien) est remis par valeur à createReceiver et ne vit que dans la
// fermeture : jamais dans l'état réactif exposé, un stockage, le titre ni la console. La barre
// d'adresse est nettoyée juste après la lecture (scrub), sauf dans un navigateur intégré
// d'application (S4), où le « # » reste jusqu'à « Continuer ici quand même ». Le mot de passe
// n'est jamais gardé : il ne vit que le temps de l'appel à unlock().
//
// Partage sans mot de passe (lien « #l », D42-28) : `noPassword`, aucun champ ; « Ouvrir » est
// le geste qui appelle unlock (jamais au chargement : aperçus de liens, robots).
//
// Rechargement et autres onglets (spec §41.4, UI §9.7.1) : après un déverrouillage, K_lien et
// l'octroi d'ouverture sont gardés dans l'onglet (session/open-grant.ts, jamais le mot de
// passe) ; un rechargement (adresse sans « # ») passe à l'état « reopen » et rouvre la même
// ouverture, mot de passe ressaisi. Un nouvel onglet avec le lien demande l'octroi aux autres
// onglets (session/tabs.ts).
//
// Retour plus tard (D42-22) : l'octroi vaut jusqu'à l'échéance du partage ; il est aussi gardé
// chiffré dans le navigateur (storage/returns.ts, jamais K_lien ni le mot de passe), sous
// l'étiquette du partage. Rouvrir le lien du message dans ce navigateur, même après avoir
// fermé l'onglet, passe à l'état « reopen » (mot de passe ressaisi, aucune ouverture de plus).
// Octroi gardé mais partage introuvable : « return_lost » (retour impossible, dit clairement).
//
// « Partages », onglet « Reçus » (D42-75) : un déverrouillage réussi est remis à `recu.ouvert`
// (lien, nom, taille, échéance, ouvertures restantes ; JAMAIS le mot de passe), qui ne garde
// rien sans compte connecté ; un retour sur un partage introuvable le note « Terminé »
// (`recu.fini`). Aucune requête de plus.
import type { LinkState } from "../app/link";
import { isNoPasswordLink } from "../engine/pure";
import { pageReturns, type Returns } from "../storage/returns";
import { finirRecu, gestionDuPartage, memoriserRecu, type Recu } from "../storage/partages.svelte";
import {
  AttemptsBlockedError,
  BadPasswordError,
  GrantInvalidError,
  LimitError,
  CorruptError,
  NotFoundError,
  ModeratedError,
  ReadBudgetError,
  ReopenLimitError,
  EgressLimitError,
  ServerError,
  fetchMeta,
  grantTag,
  openShare,
  type Opened,
} from "../index";
import {
  INACTIVITY_MS,
  RESTORE_MS,
  clearOpenGrant,
  loadOpenGrant,
  saveOpenGrant,
  startInactivityGuard,
  type OpenGrantEntry,
} from "../session/open-grant";
import { answerOtherTabs, askOtherTabs } from "../session/tabs";

/** Délai maximal de l'écriture du retour avant d'afficher le contenu (relecture). */
const SAVE_WAIT_MS = 2000;

export type ReceiveState =
  | "meta" // fetchMeta en cours (squelette)
  | "inapp" // navigateur intégré : bandeau, rien n'est demandé au serveur
  | "locked"
  | "reopen" // rechargement après un déverrouillage : même écran, « Rouvrir », aucune ouverture de plus
  | "unlocking"
  | "open"
  | "invalid"
  | "vanished" // disparu entre l'affichage et le geste (ouvertures prises, supprimé : par l'expéditeur ou après 50 essais faux)
  | "incomplete"
  | "corrupt" // contenu modifié en route : refusé, rien n'a été affiché
  | "egress" // limite de téléchargement du partage atteinte (403 egress_limit) : définitif
  | "moderated" // partage supprimé par l'administration (404 moderated, D42-77) : définitif
  | "return_lost" // octroi gardé ici, mais le serveur ne connaît plus le partage (D42-22)
  | "error"; // fetchMeta impossible (réseau, limite, serveur, maintenance) : page d'erreur, Réessayer

/** Message affiché à l'état « locked », ou page d'erreur de l'état « error » (tâche UP). */
export type ReceiveError =
  | "bad_password"
  | "password_required"
  | "limit"
  | "rate" // limite générale des requêtes de la connexion (429 « rate », 7 décembre)
  | "network"
  | "server"
  | "maintenance"
  | "memory" // cet appareil n'a pas assez de mémoire pour Argon2id ; aucune ouverture comptée
  | "budget" // partage relu trop de fois pour le moment (429 « budget »)
  | "grant_invalid" // l'ouverture précédente n'est plus reconnue : déverrouiller en utilisera une nouvelle
  | "reopen_limit" // trop de rechargements : une nouvelle ouverture sera comptée
  | "attempts_blocked" // 10 essais faux depuis cette connexion : bloquée pour ce partage (campagne d'essais, n° 22)
  | "password_needed" // lien « sans mot de passe » refusé : le partage en demande un (lien modifié, OUV-10)
  | null;

export type GrantStore = { load(): OpenGrantEntry | null; save(e: OpenGrantEntry): void; clear(): void };

export type ReceiverDeps = {
  fetchMeta: (link: string, expectedOrigin: string, grant?: string, gestion?: string) => Promise<{ expiresInS: number; opensLeft: number }>;
  openShare: (link: string, password: string, expectedOrigin: string, grant?: string, gestion?: string) => Promise<Opened>;
  /**
   * Lien de gestion de ce partage s'il a été envoyé depuis ce compte ou cet onglet (« Partages »,
   * 5 décembre 2026), ou null : l'expéditeur y entre sans compter d'ouverture.
   */
  gestionDe: (link: string) => Promise<string | null>;
  /** Octroi gardé dans l'onglet (session/open-grant.ts). */
  grants: GrantStore;
  /** Étiquette du partage entre onglets (grantTag). */
  tag: (link: string, expectedOrigin: string) => Promise<string>;
  /** Octroi détenu en mémoire par un autre onglet (askOtherTabs), ou null. */
  askTabs: (tag: string) => Promise<string | null>;
  /** Répondre aux autres onglets (answerOtherTabs) ; rend l'arrêt. */
  answerTabs: (getGrant: (tag: string) => string | null) => () => void;
  /** Octrois gardés pour revenir jusqu'à l'échéance (storage/returns.ts, D42-22). */
  returns: Returns;
  /** Attente (délai maximal de l'écriture du retour). */
  wait: (ms: number) => Promise<void>;
  /** Minuterie répétée (garde d'inactivité) ; rend l'arrêt. */
  every: (ms: number, f: () => void) => () => void;
  /** Horloge en millisecondes. */
  now: () => number;
  /** Nom de l'application dont le navigateur intégré affiche la page, ou null (app/env.ts). */
  inAppBrowser: () => string | null;
  /** Retire le « # » et la requête de l'adresse et de l'historique (app/link.ts). */
  scrub: () => void;
  /** Origine attendue des liens : location.origin. */
  origin: string;
  /** Faux si le navigateur se sait hors ligne (navigator.onLine) : page « hors ligne » sans requête. */
  online: () => boolean;
  /** Type de la navigation qui a chargé la page (PerformanceNavigationTiming.type), "" inconnu. */
  navType: () => string;
  /** Sortie de la page (pagehide). */
  onHide: (f: () => void) => void;
  /** « Partages », onglet « Reçus » (D42-75) : rien n'est gardé sans compte connecté. */
  recu: { ouvert: (r: Recu) => Promise<void> | void; fini: (lien: string) => void };
};

export type Receiver = {
  readonly state: ReceiveState;
  /** Durée de vie restante lue par fetchMeta (secondes, au moment de la réponse). */
  readonly expiresInS: number;
  /** Ouvertures restantes lues par fetchMeta (0 avant), pour « encore N fois » (ruling 5). */
  readonly opensLeft: number;
  /** Secondes restantes, recalculées à chaque lecture (0 avant fetchMeta). */
  remainingS(): number;
  readonly attemptsLeft: number | undefined;
  readonly retryAfterS: number | undefined;
  readonly error: ReceiveError;
  /** Application du navigateur intégré (état « inapp »). */
  readonly app: string | null;
  readonly opened: Opened | undefined;
  /** Un autre onglet de ce navigateur détient l'ouverture : l'ouvrir ici n'en compte pas d'autre. */
  readonly otherTab: boolean;
  /** Rechargement : l'écran dit « Rouvrir » (états reopen et unlocking qui en vient). */
  readonly reopening: boolean;
  /** Partage envoyé d'ici (« Partages ») : l'ouvrir ne compte pas d'ouverture (5 décembre 2026). */
  readonly createur: boolean;
  /** Partage sans mot de passe (lien « #l », D42-28) : « Ouvrir » sans champ ; le geste reste demandé. */
  readonly noPassword: boolean;
  /** Activité (clic, touche, défilement, visibilité) : repousse l'effacement après 30 min. */
  touch(): void;
  continueHere(): void;
  unlock(password: string): Promise<void>;
  /** Compte à rebours à zéro avant le déverrouillage : « Lien invalide », sans requête (A22). */
  expire(): void;
  /** État « error » : relit fetchMeta. */
  retry(): Promise<void>;
  /**
   * Fin de l'ouverture (Terminer, destruction, disparition, échéance ; clés déjà effacées) :
   * plus aucune référence au contenu déchiffré, octroi effacé de l'onglet.
   */
  forget(): void;
  /**
   * « Oublier ce partage sur cet appareil », contenu affiché : retour gardé
   * (IndexedDB, base supprimée si vide) et entrée de l'onglet effacés, plus de réponse aux
   * autres onglets. Le contenu reste affiché jusqu'à la sortie de la page ; y revenir comptera
   * une ouverture (ou sera impossible si toutes sont prises). Rien n'est demandé au serveur.
   */
  forgetHere(): Promise<void>;
  /**
   * Écran démonté (autre route, nouveau lien) : un calcul ou une lecture en cours n'aboutit plus
   * à rien ; minuteries arrêtées. L'entrée de l'onglet n'est gardée que si le contenu était
   * affiché (spec §41.4) ; sinon, comme forget.
   */
  dispose(): void;
};

const isCode = (e: unknown, code: string) => e instanceof Error && e.message === code;

/** Ce que « Reçus » garde d'une ouverture réussie (D42-75) : ni mot de passe, ni nom d'élément, ni contenu. */
function recuDe(lien: string, o: Opened, echeance: number): Recu {
  const items = Array.isArray(o.manifest?.items) ? o.manifest.items : [];
  const taille = items.reduce((n, i) => n + (Number.isSafeInteger(i?.size) && i.size > 0 ? i.size : 0), 0);
  return { lien, nom: typeof o.manifest?.title === "string" ? o.manifest.title : "", taille, elements: items.length, echeance, restantes: o.opensLeft };
}

/** Fragment d'un lien de partage `${origin}/s#<clé>` : K_lien (43 caractères), précédé de « l » sans mot de passe (D42-28). */
const keyOf = (l: string) => l.slice(l.lastIndexOf("#") + 1);

export function createReceiver(link: LinkState, deps: Partial<ReceiverDeps> = {}): Receiver {
  const d: ReceiverDeps = {
    fetchMeta: (l, o, g, m) => fetchMeta(l, o, undefined, g, m),
    openShare: (l, p, o, g, m) => openShare(l, p, o, { grant: g, gestion: m }),
    gestionDe: (l) => gestionDuPartage(l),
    grants: { load: loadOpenGrant, save: saveOpenGrant, clear: clearOpenGrant },
    tag: grantTag,
    askTabs: (t) => askOtherTabs(t),
    answerTabs: (g) => answerOtherTabs(g),
    returns: pageReturns(),
    wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    every: (ms, f) => {
      const id = setInterval(f, ms);
      return () => clearInterval(id);
    },
    now: () => Date.now(),
    inAppBrowser: () => null,
    scrub: () => undefined,
    origin: typeof location === "undefined" ? "" : location.origin,
    online: () => typeof navigator === "undefined" || navigator.onLine !== false,
    navType: () => {
      try {
        return (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? "";
      } catch {
        return "";
      }
    },
    onHide: (f) => {
      if (typeof addEventListener === "function") addEventListener("pagehide", f);
    },
    recu: { ouvert: (r) => memoriserRecu(r), fini: (l) => void finirRecu(l) },
    ...deps,
  };

  // Seule référence au secret : oubliée dès qu'elle ne sert plus (ouvert, invalide, détruit).
  let secret: string | null = link.kind === "s" ? link.link : null;
  // Octroi d'ouverture à présenter (rechargement ou autre onglet), et celui de l'ouverture en
  // cours (en mémoire, pour répondre aux autres onglets et pour l'entrée de l'onglet).
  let grant: string | null = null;
  let reloaded = false;
  let held: { key: string; grant: string; tag: string | null } | null = null;
  let tagP: Promise<string | null> = Promise.resolve(null);
  /**
   * Ouverture du créateur (5 décembre 2026) : lien de gestion trouvé dans « Partages ». Ni octroi,
   * ni retour gardé, ni entrée « Reçus », ni réponse aux autres onglets : rien n'est consommé.
   */
  let gestion: string | null = null;
  let stopAnswer: () => void = () => undefined;
  const stored = d.grants.load();
  if (secret !== null && stored !== null && stored.link !== keyOf(secret)) d.grants.clear(); // autre partage
  else if (stored !== null && d.now() - stored.last >= INACTIVITY_MS) d.grants.clear();
  // Le navigateur écrit le stockage de l'onglet sur le disque et le rend avec un onglet
  // restauré (Ctrl+Maj+T, reprise après panne ; Chromium : navigation « back_forward »).
  // Hors rechargement, l'entrée ne vaut que RESTORE_MS après la dernière sortie de page.
  else if (stored !== null && d.navType() !== "reload" && d.now() - stored.last >= RESTORE_MS) d.grants.clear();
  else if (stored !== null) {
    if (secret === null) secret = d.origin + "/s#" + stored.link; // rechargement : plus de « # »
    grant = stored.grant;
    reloaded = true;
  }
  // Partage sans mot de passe (D42-28) : lu sur la forme du lien (marque « l » du fragment, aussi
  // gardée dans l'entrée de l'onglet), jamais demandé au serveur.
  let noPassword = secret !== null && isNoPasswordLink(secret);
  // Heure de sortie de page notée dans l'entrée (RESTORE_MS). Jamais retirée : sans entrée,
  // elle ne fait rien, et une ouverture suivante dans la page en a besoin.
  d.onHide(() => {
    const e = d.grants.load();
    if (e !== null) d.grants.save({ ...e, last: d.now() });
  });
  let expiresAt = 0;
  let limitedUntil = 0;
  let inflight = false;
  /** Écran quitté (forget) : un déverrouillage qui aboutit ensuite est effacé, jamais gardé. */
  let disposed = false;

  const s = $state({
    state: "meta" as ReceiveState,
    expiresInS: 0,
    opensLeft: 0,
    attemptsLeft: undefined as number | undefined,
    retryAfterS: undefined as number | undefined,
    error: null as ReceiveError,
    app: null as string | null,
    otherTab: false,
    reopening: reloaded,
    createur: false,
    noPassword,
  });
  let opened = $state.raw<Opened | undefined>(undefined);

  /** L'ouverture gardée s'arrête ici : plus d'entrée d'onglet, de retour gardé ni de réponse. */
  const drop = (): Promise<void> => {
    grant = null;
    held = null;
    stopAnswer();
    stopAnswer = () => undefined;
    d.grants.clear();
    return tagP.then((t) => (t === null ? undefined : d.returns.forget(t))).catch(() => undefined);
  };

  const end = (state: "invalid" | "vanished" | "incomplete" | "return_lost" | "corrupt" | "egress" | "moderated") => {
    // Partage qui n'existe plus : son entrée « Reçus » (s'il y en a une) passe « Terminé ».
    if (secret !== null && (state === "invalid" || state === "return_lost" || state === "vanished" || state === "moderated")) d.recu.fini(secret);
    secret = null;
    drop();
    s.state = state;
    s.error = null;
  };

  // 30 min sans activité : l'entrée de l'onglet (qui contient K_lien) est effacée, plus de
  // réponse aux autres onglets (l'écran ouvert reste utilisable). Le retour gardé (sans K_lien)
  // reste : rouvrir le lien du message reviendra sur la même ouverture (D42-22).
  const onIdle = () => {
    held = null;
    stopAnswer();
    d.grants.clear();
  };
  let guard = startInactivityGuard(d.now, onIdle, d.every);

  async function keep(o: Opened, key: string, tag: string | null): Promise<void> {
    if (guard.stopped) guard = startInactivityGuard(d.now, onIdle, d.every);
    held = { key, grant: o.grant, tag };
    d.grants.save({ v: 1, link: key, grant: o.grant, last: d.now() });
    // D42-22 : gardé jusqu'à l'échéance du partage (celle de l'octroi), pour revenir plus tard.
    stopAnswer = tag === null ? () => undefined : d.answerTabs((t) => (held !== null && t === held.tag ? held.grant : null));
    // Attendu (quelques ms) avant d'afficher le contenu : fermer l'onglet aussitôt après ne
    // perd pas le retour. Échec : silencieux, revenir comptera une ouverture. Au plus
    // SAVE_WAIT_MS : une base tenue par un autre onglet ne bloque jamais l'affichage.
    if (tag !== null && expiresAt > 0)
      await Promise.race([d.returns.save({ tag, grant: o.grant, expiresAt }).catch(() => undefined), d.wait(SAVE_WAIT_MS)]);
  }

  async function loadMeta(): Promise<void> {
    if (secret === null || inflight) return;
    if (!d.online()) {
      s.error = "network";
      s.state = "error";
      return;
    }
    inflight = true;
    s.state = "meta";
    s.error = null;
    try {
      const l = secret;
      tagP = d.tag(l, d.origin).catch(() => null);
      // Partage envoyé d'ici (« Partages ») : ouverture du créateur, sans octroi (au plus
      // SAVE_WAIT_MS : une base tenue par un autre onglet ne bloque jamais l'écran).
      if (grant === null && gestion === null) {
        gestion = await Promise.race([d.gestionDe(l).catch(() => null), d.wait(SAVE_WAIT_MS).then(() => null)]);
        if (secret === null || disposed) return;
        s.createur = gestion !== null;
      }
      if (grant === null && gestion === null) {
        // Nouvel onglet : un autre onglet détient-il déjà cette ouverture ? (400 ms au plus)
        const tag = await tagP;
        const g = tag === null ? null : await d.askTabs(tag).catch(() => null);
        if (secret === null) return;
        if (g !== null) {
          grant = g;
          s.otherTab = true;
        } else if (tag !== null) {
          // Retour plus tard depuis ce navigateur (D42-22) : même ouverture, mot de passe ressaisi.
          const kept = await Promise.race([d.returns.find(tag).catch(() => null), d.wait(SAVE_WAIT_MS).then(() => null)]);
          if (secret === null || disposed) return;
          if (kept !== null) {
            grant = kept;
            reloaded = true;
            s.reopening = true;
          }
        }
      }
      const m = gestion !== null ? await d.fetchMeta(l, d.origin, undefined, gestion) : grant === null ? await d.fetchMeta(l, d.origin) : await d.fetchMeta(l, d.origin, grant);
      if (secret === null || disposed) return; // déjà terminé pendant l'attente
      expiresAt = d.now() + m.expiresInS * 1000;
      s.expiresInS = m.expiresInS;
      s.opensLeft = m.opensLeft;
      if (m.expiresInS <= 0) end("invalid");
      else if (reloaded && grant !== null) s.state = "reopen";
      else s.state = "locked";
    } catch (e) {
      if (disposed) return;
      // Octroi présenté (rechargement, retour gardé, autre onglet) et partage introuvable : la
      // personne l'avait ouvert, mais ne peut plus y revenir (détruit ou expiré ; un redémarrage
      // du serveur garde les octrois depuis D42-31) : écran dédié (D42-22).
      // Supprimé par l'administration (D42-77) : dit tel quel, même avec un octroi gardé.
      if (e instanceof ModeratedError) end("moderated");
      else if (e instanceof NotFoundError && grant !== null) end("return_lost");
      else if (e instanceof NotFoundError || isCode(e, "lien_invalide") || isCode(e, "origine_invalide")) end("invalid");
      else if (e instanceof LimitError) {
        s.retryAfterS = e.retryAfterS;
        s.error = e.debit ? "rate" : "limit";
        s.state = "error";
      } else if (e instanceof ServerError) {
        s.error = e.maintenance ? "maintenance" : "server";
        s.state = "error";
      } else {
        s.error = "network";
        s.state = "error";
      }
    } finally {
      inflight = false;
    }
  }

  function start(): void {
    if (secret === null) end("incomplete");
    else void loadMeta();
  }

  /**
   * Octroi refusé : effacé, retour à l'écran normal ; la prochaine fois comptera une ouverture.
   * Plus aucune ouverture restante (partage « draining ») : déverrouiller serait refusé, on le
   * dit tout de suite (« retour impossible », avec la cause : limite des retours ou octroi).
   */
  function grantRefused(error: "grant_invalid" | "reopen_limit") {
    if (s.opensLeft === 0) {
      end("return_lost");
      s.error = error;
      return;
    }
    drop();
    reloaded = false;
    s.otherTab = false;
    s.reopening = false;
    s.error = error;
    s.state = "locked";
  }

  const app = d.inAppBrowser();
  if (app !== null) {
    // S4 : le « # » reste, pour « Ouvrir dans le navigateur » ; rien n'est demandé au serveur.
    s.app = app;
    if (secret === null) end("incomplete");
    else s.state = "inapp";
  } else {
    d.scrub();
    start();
  }

  const expired = () => expiresAt > 0 && d.now() >= expiresAt;

  return {
    get state() {
      return s.state;
    },
    get expiresInS() {
      return s.expiresInS;
    },
    get opensLeft() {
      return s.opensLeft;
    },
    remainingS() {
      return expiresAt === 0 ? 0 : Math.max(0, Math.ceil((expiresAt - d.now()) / 1000));
    },
    get attemptsLeft() {
      return s.attemptsLeft;
    },
    get retryAfterS() {
      return s.retryAfterS;
    },
    get error() {
      return s.error;
    },
    get app() {
      return s.app;
    },
    get opened() {
      return opened;
    },
    get otherTab() {
      return s.otherTab;
    },
    get noPassword() {
      return s.noPassword;
    },
    get reopening() {
      return s.reopening;
    },
    get createur() {
      return s.createur;
    },
    touch() {
      guard.touch();
    },
    continueHere() {
      if (s.state !== "inapp") return;
      d.scrub();
      start();
    },
    expire() {
      if (s.state === "locked" || s.state === "reopen" || s.state === "meta" || s.state === "error") end("invalid");
    },
    async retry() {
      if (s.state === "error") await loadMeta();
    },
    forget() {
      disposed = true;
      secret = null;
      opened = undefined;
      drop();
      guard.stop();
    },
    async forgetHere() {
      if (s.state !== "open") return;
      await drop();
    },
    dispose() {
      // Contenu déjà affiché : son entrée d'onglet et son retour gardé restent (spec §41.4,
      // D42-22 : un retour ou un rechargement rouvre la même ouverture jusqu'à l'échéance), mais
      // plus rien ne tourne ici (réponses aux autres onglets). Sinon : comme forget.
      if (s.state !== "open") return this.forget();
      disposed = true;
      secret = null;
      opened = undefined;
      held = null;
      stopAnswer();
      stopAnswer = () => undefined;
      guard.stop();
    },
    async unlock(password: string) {
      // Garde synchrone, avant tout await : un double appui ne fait qu'un appel.
      if ((s.state !== "locked" && s.state !== "reopen") || inflight || secret === null) return;
      const back = s.state;
      if (expired()) return end("invalid");
      if (d.now() < limitedUntil) return;
      if (password === "" && !noPassword) {
        s.error = "password_required";
        return;
      }
      inflight = true;
      s.state = "unlocking";
      s.error = null;
      try {
        const l = secret;
        const o = gestion !== null ? await d.openShare(l, password, d.origin, undefined, gestion) : grant === null ? await d.openShare(l, password, d.origin) : await d.openShare(l, password, d.origin, grant);
        secret = null; // les clés utiles sont dans Opened ; le lien ne sert plus
        if (gestion !== null) {
          // Créateur : rien à garder (ni octroi, ni retour, ni « Reçus ») ; il revient par son lien.
          if (disposed) return void o.done().catch(() => undefined);
          opened = o;
          s.state = "open";
          return;
        }
        const tag = disposed ? null : await tagP;
        if (disposed) {
          // Plus personne ne regarde : clés effacées, rien n'est gardé dans l'onglet.
          void o.done().catch(() => undefined);
          return;
        }
        // L'octroi n'est écrit qu'après un déverrouillage réussi (jamais le mot de passe).
        await keep(o, keyOf(l), tag);
        // « Reçus » (D42-75) : le lien (jamais le mot de passe), gardé seulement avec un compte.
        // Attendu (au plus SAVE_WAIT_MS) avant d'afficher le contenu, comme le retour : quitter la
        // page aussitôt après ne perd pas l'entrée. Échec : silencieux.
        if (!disposed && expiresAt > 0) await Promise.race([Promise.resolve(d.recu.ouvert(recuDe(l, o, expiresAt))).catch(() => undefined), d.wait(SAVE_WAIT_MS)]);
        if (disposed) {
          // Écran quitté pendant l'écriture : clés et retour effacés. L'entrée « Reçus » reste : une ouverture a été comptée.
          if (tag !== null) await d.returns.forget(tag).catch(() => undefined);
          void o.done().catch(() => undefined);
          return;
        }
        opened = o;
        s.state = "open";
      } catch (e) {
        if (disposed) return;
        if (e instanceof BadPasswordError) {
          s.attemptsLeft = e.attemptsLeft;
          s.error = "bad_password";
          s.state = back;
          if (noPassword && gestion === null) {
            // Lien marqué « sans mot de passe » (« #l ») mais le serveur en demande un : le lien a
            // été modifié (campagne d'essais, OUV-10). Le champ apparaît, sur la clé sans la marque.
            const k = keyOf(secret ?? "");
            if (k.startsWith("l")) secret = (secret ?? "").slice(0, (secret ?? "").lastIndexOf("#") + 1) + k.slice(1);
            noPassword = false;
            s.noPassword = false;
            s.error = "password_needed";
          }
        } else if (e instanceof GrantInvalidError) {
          grantRefused("grant_invalid");
        } else if (e instanceof ReopenLimitError) {
          grantRefused("reopen_limit");
        } else if (e instanceof CorruptError) {
          // Texte fixe, jamais « ce lien n'existe pas ».
          end("corrupt");
        } else if (e instanceof EgressLimitError) {
          // Limite de téléchargement du partage : définitive, aucun nouvel essai proposé.
          end("egress");
        } else if (e instanceof ModeratedError) {
          end("moderated");
        } else if (e instanceof NotFoundError) {
          // Le partage existait à l'affichage (meta a répondu) et n'existe plus : toutes ses
          // ouvertures ont été prises entre-temps, ou il a été supprimé (par l'expéditeur, ou par
          // le filet des 50 essais faux). Le serveur ne dit pas lequel : un texte neutre, jamais
          // « mot de passe incorrect » déduit d'un compteur local (campagne d'essais, OUV-1 à 3).
          end(grant !== null ? "return_lost" : "vanished");
        } else if (e instanceof AttemptsBlockedError) {
          // n° 22 : cette connexion a fait 10 essais faux ; bloquée pour ce partage, qui reste.
          s.retryAfterS = e.retryAfterS;
          limitedUntil = d.now() + e.retryAfterS * 1000;
          s.attemptsLeft = 0;
          s.error = "attempts_blocked";
          s.state = back;
        } else if (e instanceof LimitError) {
          s.retryAfterS = e.retryAfterS;
          limitedUntil = d.now() + e.retryAfterS * 1000;
          s.error = e.debit ? "rate" : "limit";
          s.state = back;
        } else if (isCode(e, "mot_de_passe_requis")) {
          // Aucun essai consommé (refus local, avant toute requête).
          s.error = "password_required";
          s.state = back;
        } else if (isCode(e, "lien_invalide") || isCode(e, "origine_invalide")) {
          end("invalid");
        } else if (isCode(e, "argon2_echec")) {
          s.error = "memory";
          s.state = back;
        } else if (e instanceof ReadBudgetError) {
          s.error = "budget";
          s.state = back;
        } else if (e instanceof ServerError) {
          s.error = e.maintenance ? "maintenance" : "server";
          s.state = back;
        } else {
          // Réseau : on ne sait pas si une ouverture a été consommée (UI §9.7) ; rien n'est affirmé.
          s.error = "network";
          s.state = back;
        }
      } finally {
        inflight = false;
      }
    },
  };
}
