// Flux d'envoi (UI §9.4) : phases, mesures, coupure, pause, annulation, erreurs et ordre des
// essais anti-robot autour de createShare. Aucune clé ici : le mot de passe n'est gardé que
// dans `result`, le lien et le lien de gestion n'existent qu'après la résolution.
import {
  LimitError,
  NotFoundError,
  SERVER_STALL_MS,
  failedElement,
  type CaptchaProof,
  type CreateOpts,
  type Item,
  type KeepTtl,
  type Rights,
  type TtlHours,
} from "../index";
import { createStats } from "./stats";

/** Pause bornée à 10 min (UI §9.4.4). */
export const PAUSE_MAX_MS = 600_000;
/** Aucun octet depuis 10 s pendant l'envoi → coupure affichée (sans rapport avec SERVER_STALL_MS). */
export const STALL_MS = 10_000;
/**
 * Nouvel essai annoncé (« Connexion perdue… ») à partir du RETRY_SHOWN-ième seulement (D42-31) :
 * une coupure de quelques secondes (mise à jour ou redémarrage du serveur, repris sans rien
 * perdre) passe sans rien montrer ; au-delà (≈ 3 s d'échecs, ou STALL_MS sans octet), elle s'affiche.
 */
export const RETRY_SHOWN = 3;
/** La pause est refusée s'il reste moins de 15 min avant la limite de l'envoi. */
export const PAUSE_MIN_LEFT_MS = 15 * 60_000;
const TICK_MS = 250;

export type Phase = "idle" | "keys" | "captcha" | "upload" | "paused" | "offline" | "finalize" | "sealed" | "cancelled" | "error";
/** `element` : un élément n'a pas pu être envoyé (refus du serveur), sa ligne est `failedItem`. */
export type SendError = "reseau" | "interrompu" | "limite" | "plein" | "gratuit_sature" | "gele" | "maintenance" | "captcha" | "fichier_modifie" | "element" | "inclus" | "inattendu";
/** Coches sous la capsule (benchmark M3) : chacune seulement après un progrès réel. */
export type Step = "chiffre" | "envoye" | "scelle";

/** `title` : nom du partage tel que le moteur l'a écrit (nettoyé), absent sans nom. */
type Created = { link: string; manage: string; expiresInS: number; title?: string };

export type SendDeps = {
  createShare: (origin: string, items: Item[], opts: CreateOpts) => Promise<Created>;
  solveCaptcha: (challenge: unknown) => Promise<CaptchaProof>;
  /** Fenêtre d'envoi du brouillon (Draft.fenetre) ; undefined tant qu'il n'existe pas sur le serveur. */
  fenetre: () => { debut: number; ms: number } | undefined;
  now?: () => number;
  wakeLock?: { acquire(): void; release(): void };
  /** Arme (true) ou désarme (false) la garde `beforeunload`. */
  onBeforeUnload?: (armed: boolean) => void;
  /** Une coche vient de s'allumer (annonce polie, une par étape). */
  onStep?: (s: Step) => void;
  /** La pause a pris fin d'elle-même (annonce). */
  onAutoResume?: () => void;
};

export type SendOpts = {
  origin: string;
  base: string;
  ttlHours: TtlHours;
  maxOpens: number;
  /** null : partage sans mot de passe (D42-28). */
  password: string | null;
  rights?: Rights;
  keepTtlH?: KeepTtl;
  /** Nom du partage, facultatif. */
  title?: string;
};

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "");

/** Élément illisible (fichier modifié ou déplacé) : premier fichier dont la lecture échoue. */
async function unreadable(items: Item[]): Promise<number | undefined> {
  for (let i = 0; i < items.length; i++) {
    const d = items[i]!.data;
    if (!(d instanceof Blob)) continue;
    try {
      await d.slice(0, 1).arrayBuffer();
    } catch {
      return i;
    }
  }
  return undefined;
}

export function createSender(deps: SendDeps) {
  const now = deps.now ?? (() => Date.now());
  let stats = createStats(now);

  let phase = $state<Phase>("idle");
  let sent = $state(0);
  let total = $state(0);
  let segments = $state({ done: 0, total: 0 });
  let retry = $state<{ inMs: number; offline: boolean; at: number } | undefined>();
  let error = $state<SendError | undefined>();
  let retryAfterS = $state<number | undefined>();
  let retryAt = $state<number | undefined>();
  let failedItem = $state<number | undefined>();
  /** D42-81 : Go manquants (« inclus ») : Go du partage, Go restants ce mois-ci, jour de remise à neuf. */
  let goManque = $state<{ besoin: number; reste: number | null; recharge: string | null; jour?: true } | undefined>();
  /**
   * Règle derrière une LimitError (le serveur répond « limit » dans tous les cas) :
   * à la création, 60 s au plus → trop d'envois en préparation à la fois (5 par connexion, un
   * autre onglet par exemple) ou trop de requêtes ; plus → quota du jour (jusqu'à minuit à Paris) ;
   * pendant l'envoi → débit ou octets du jour.
   */
  let limitKind = $state<"en_cours" | "jour" | "envoi" | "debit" | undefined>();
  let captchaLocal = $state(false);
  let createdOnServer = $state(false);
  /** Tout est arrivé au serveur : la finalisation a pu aboutir, même si sa réponse manque. */
  let finalisation = $state(false);
  let lastAckAt = $state(0);
  let pausing = $state(false);
  let resumeAt = $state<number | undefined>();
  let steps = $state<Step[]>([]);
  let result = $state.raw<(Created & { password: string | null }) | undefined>();
  let restoredAt = $state<number | undefined>();
  /** Horloge relue par les getters (comptes à rebours). */
  let clock = $state(now());

  let items: Item[] = [];
  let opts: SendOpts | undefined;
  let ac: AbortController | undefined;
  let run = 0;
  let lastByteAt = 0;
  let attentePause: Promise<void> | undefined;
  let releasePause: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const cancellable = () => !finalisation && ["keys", "captcha", "upload", "paused", "offline"].includes(phase);

  function step(s: Step) {
    if (steps.includes(s)) return;
    steps = [...steps, s];
    deps.onStep?.(s);
  }

  /** Temps qui reste avant la limite de l'envoi ; undefined avant la création. */
  const resteMs = () => {
    const f = deps.fenetre();
    return f && f.debut + f.ms - now();
  };

  function startTimer() {
    stopTimer();
    timer = setInterval(onTick, TICK_MS);
  }
  function stopTimer() {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  }
  function onTick() {
    const t = now();
    clock = t;
    if (phase === "upload" && t - lastByteAt >= STALL_MS) {
      phase = "offline";
      retry = undefined;
    }
    if (phase === "paused" && resumeAt !== undefined && t >= resumeAt) {
      resume();
      deps.onAutoResume?.();
    }
    if (phase === "error" && t >= (retryAt ?? 0)) stopTimer();
  }

  function end() {
    stopTimer();
    deps.wakeLock?.release();
    deps.onBeforeUnload?.(false);
    releasePause?.();
    releasePause = undefined;
    pausing = false;
    resumeAt = undefined;
  }

  function backOnline() {
    if (phase !== "offline") return;
    phase = "upload";
    retry = undefined;
    restoredAt = now();
    stats.reset();
  }

  function resetRun() {
    sent = total = 0;
    stats = createStats(now);
    segments = { done: 0, total: 0 };
    retry = undefined;
    error = undefined;
    retryAfterS = retryAt = failedItem = limitKind = goManque = undefined;
    captchaLocal = false;
    createdOnServer = false;
    finalisation = false;
    pausing = false;
    resumeAt = undefined;
    steps = [];
    restoredAt = undefined;
  }

  async function fail(e: unknown, id: number) {
    let code: SendError = "inattendu";
    // Échec d'un élément : sa ligne ; un refus du serveur (bad_request…) n'est pas un
    // échec anti-robot, c'est « element ».
    const line = failedElement(e);
    if (line !== undefined) {
      failedItem = line;
      if (!(e instanceof LimitError || e instanceof NotFoundError || e instanceof DOMException || ["reseau", "full", "gratuit_sature", "frozen", "maintenance"].includes(errMsg(e)))) code = "element";
    }
    if (e instanceof LimitError) {
      code = "limite";
      retryAfterS = e.retryAfterS;
      // Limite générale des requêtes de la connexion (429 « rate », 7 décembre) : son propre texte.
      limitKind = e.debit ? "debit" : createdOnServer || line !== undefined ? "envoi" : e.retryAfterS <= 60 ? "en_cours" : "jour";
      retryAt = now() + e.retryAfterS * 1000;
    } else if (e instanceof NotFoundError) code = "interrompu";
    else if (e instanceof DOMException && (e.name === "NotReadableError" || e.name === "NotFoundError")) {
      code = "fichier_modifie";
      const i = line ?? (await unreadable(items));
      if (id !== run) return;
      failedItem = i;
    } else if (errMsg(e) === "reseau") code = "reseau";
    else if (errMsg(e) === "full") code = "plein";
    // D42-104 : part gratuite du stockage atteinte (503 gratuit_sature) ; les envois payants passent.
    else if (errMsg(e) === "gratuit_sature") code = "gratuit_sature";
    else if (errMsg(e) === "frozen") code = "gele";
    // Redémarrage annoncé (D42-32) : création refusée jusqu'à la fin de la maintenance.
    else if (errMsg(e) === "maintenance") code = "maintenance";
    else if (errMsg(e) === "aucun_jeton") {
      code = "inclus";
      goManque = goManqueDe(e);
    }
    error = code;
    phase = "error";
    end();
    if (retryAt !== undefined) startTimer(); // compte à rebours de « Réessayer »
  }

  async function go(): Promise<void> {
    const id = ++run;
    const o = opts!;
    resetRun();
    phase = "keys";
    ac = new AbortController();
    const signal = ac.signal;
    deps.wakeLock?.acquire();
    deps.onBeforeUnload?.(true);
    startTimer();

    // Deux essais de preuve de travail (UI §9.4.2). Aucun troisième essai : le repli reCAPTCHA, jamais construit,
    // est retiré.
    for (let attempt = 1; attempt <= 2; attempt++) {
      let solverFailed = false;
      const live = () => id === run && !signal.aborted;
      try {
        const r = await deps.createShare(o.origin, items, {
          base: o.base,
          ttlHours: o.ttlHours,
          maxOpens: o.maxOpens,
          password: o.password,
          rights: o.rights,
          keepTtlH: o.keepTtlH,
          ...(o.title === undefined ? {} : { title: o.title }),
          signal,
          solveCaptcha: async (challenge) => {
            if (live()) phase = "captcha";
            try {
              return await deps.solveCaptcha(challenge);
            } catch (e) {
              solverFailed = true;
              throw e;
            }
          },
          onProgress: (done, n) => {
            if (!live()) return;
            const t = now();
            segments = { done, total: n };
            lastAckAt = lastByteAt = t;
            if (done === 0) {
              createdOnServer = true;
              if (phase === "keys" || phase === "captcha") phase = "upload";
            } else backOnline();
            // n = 0 : texte seul, rien à envoyer (spec §41.14) : finalisation tout de suite.
            // « Envoyé » attend le lien : rien n'est partagé avant la finalisation.
            if (done === n) {
              finalisation = true;
              step("chiffre");
              if (phase === "upload" || phase === "offline") phase = "finalize";
            }
          },
          onBytes: (s, n) => {
            if (!live()) return;
            const grew = s > sent;
            sent = s;
            total = n;
            stats.push(s, n);
            if (grew) {
              lastByteAt = now();
              backOnline();
            }
            if (n > 0 && s >= n) {
              step("chiffre");
              if (phase === "upload" || phase === "offline") phase = "finalize";
            }
          },
          onRetry: (r) => {
            if (!live() || phase === "paused" || r.attempt < RETRY_SHOWN) return;
            phase = "offline";
            retry = { inMs: r.inMs, offline: r.offline, at: now() };
          },
          pause: () => {
            // Appelé par chaque élément en vol : tous attendent la même reprise.
            if (live() && phase === "paused") return attentePause;
            if (!live() || !pausing) return;
            pausing = false;
            phase = "paused";
            const t = now();
            resumeAt = Math.min(t + PAUSE_MAX_MS, lastAckAt + SERVER_STALL_MS);
            deps.wakeLock?.release();
            return (attentePause = new Promise<void>((res) => (releasePause = res)));
          },
        });
        if (!live()) return;
        result = { ...r, password: o.password };
        step("chiffre");
        step("envoye");
        step("scelle");
        phase = "sealed";
        end();
        return;
      } catch (e) {
        if (id !== run || signal.aborted || isAbort(e)) return;
        const captchaFailed = failedElement(e) === undefined && !createdOnServer && (errMsg(e) === "bad_request" || solverFailed);
        if (captchaFailed) {
          if (attempt === 1) {
            phase = "keys";
            continue;
          }
          captchaLocal = solverFailed;
          error = "captcha";
          phase = "error";
          end();
          return;
        }
        await fail(e, id);
        return;
      }
    }
  }

  function resume() {
    if (phase === "paused") {
      phase = "upload";
      resumeAt = undefined;
      lastByteAt = now();
      stats.reset();
      deps.wakeLock?.acquire();
      const r = releasePause;
      releasePause = undefined;
      r?.();
    } else pausing = false;
  }

  return {
    get phase() {
      return phase;
    },
    get sent() {
      return sent;
    },
    get total() {
      return total;
    },
    get segments() {
      return segments;
    },
    /** Dernier onRetry (le brief nommait ce champ `retry`, déjà pris par la méthode retry()). */
    get netRetry() {
      return retry;
    },
    /** Temps restant avant le nouvel essai annoncé par onRetry. */
    get retryLeftMs() {
      return retry ? Math.max(0, retry.at + retry.inMs - clock) : undefined;
    },
    get pauseLeftMs() {
      return phase === "paused" && resumeAt !== undefined ? Math.max(0, resumeAt - Math.max(clock, now())) : undefined;
    },
    /** Temps pendant lequel le serveur garde l'envoi sans nouveau segment (échéance unique). */
    get keptMs() {
      return createdOnServer ? Math.max(0, lastAckAt + SERVER_STALL_MS - clock) : undefined;
    },
    get pausing() {
      return pausing;
    },
    get canPause() {
      void clock;
      return phase === "upload" && !pausing && (resteMs() ?? 0) >= PAUSE_MIN_LEFT_MS;
    },
    /** Limite de l'envoi en heures (6, ou 24 pour un partage payant), pour les textes. */
    get limiteH() {
      return (deps.fenetre()?.ms ?? 0) / 3600_000;
    },
    get tooSlow() {
      void clock;
      void sent;
      const reste = resteMs();
      if (reste === undefined || (phase !== "upload" && phase !== "offline")) return false;
      const eta = stats.eta();
      return eta !== null && eta * 1000 > reste;
    },
    /** Octets par seconde (null : pas encore mesurée, ou masquée en pause et pendant une coupure). */
    get rate() {
      void sent;
      void clock;
      return phase === "upload" ? stats.rate() : null;
    },
    get eta() {
      void sent;
      void clock;
      return phase === "upload" ? stats.eta() : null;
    },
    get percent() {
      void sent;
      void total;
      return stats.percent();
    },
    get restoredAt() {
      return restoredAt;
    },
    get error() {
      return error;
    },
    get retryAfterS() {
      return retryAfterS;
    },
    get limitKind() {
      return limitKind;
    },
    /** Secondes avant que Réessayer se réactive après une LimitError. */
    get retryWaitS() {
      return retryAt === undefined ? 0 : Math.max(0, Math.ceil((retryAt - clock) / 1000));
    },
    get failedItem() {
      return failedItem;
    },
    get goManque() {
      return goManque;
    },
    get captchaLocal() {
      return captchaLocal;
    },
    get createdOnServer() {
      return createdOnServer;
    },
    get steps() {
      return steps;
    },
    get result() {
      return result;
    },
    get cancellable() {
      return cancellable();
    },

    async start(list: Item[], o: SendOpts): Promise<void> {
      if (phase !== "idle") return;
      items = list;
      opts = o;
      await go();
    },
    pause(): void {
      if (this.canPause) pausing = true;
    },
    resume,
    /** Coupure signalée par l'événement `offline` du navigateur. */
    markOffline(): void {
      if (phase === "upload") {
        phase = "offline";
        retry = undefined;
      }
    },
    cancel(): void {
      if (!cancellable()) return;
      run++;
      ac?.abort();
      phase = "cancelled";
      steps = [];
      end();
    },
    async retry(): Promise<void> {
      if (phase !== "error" || opts === undefined) return;
      if (retryAt !== undefined && now() < retryAt) return;
      await go();
    },
    /** Oublie le résultat (Terminé, Supprimer) : les chaînes ne sont plus référencées ici. */
    forget(): void {
      stopTimer();
      result = undefined;
      items = [];
      opts = undefined;
    },
  };
}

export type Sender = ReturnType<typeof createSender>;

/** Détails d'une erreur GoManquants (paiement/jetons.ts, lue sans l'importer : pas de moteur ici). */
function goManqueDe(e: unknown): { besoin: number; reste: number | null; recharge: string | null; jour?: true } | undefined {
  if (typeof e !== "object" || e === null) return undefined;
  const o = e as { besoin?: unknown; reste?: unknown; recharge?: unknown; motif?: unknown };
  if (!Number.isSafeInteger(o.besoin)) return undefined;
  return {
    besoin: o.besoin as number,
    reste: Number.isSafeInteger(o.reste) ? (o.reste as number) : null,
    recharge: typeof o.recharge === "string" ? o.recharge : null,
    ...(o.motif === "jour" ? { jour: true as const } : {}),
  };
}
