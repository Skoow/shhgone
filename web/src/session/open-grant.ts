// Octroi d'ouverture gardé dans l'onglet (spec §41.4, UI §9.7.1) : seul module autorisé à
// toucher sessionStorage (source-rules.test.ts), avec une autre exception : ui/section.ts, qui y
// garde le temps d'un rechargement l'identifiant d'une section de l'accueil (rien de secret), et
// la démo (demo/persist.ts, hors du build de production). Exception écrite à « aucun stockage
// navigateur » : l'entrée est propre à l'onglet. Elle ne disparaît PAS forcément à sa
// fermeture : Chromium l'écrit sur le disque du profil (« Session Storage ») et la rend à
// l'onglet restauré (constaté par persist.spec.ts) ; d'où RESTORE_MS. Elle contient
// que K_lien (43 caractères, déjà dans le « # » du lien) et l'octroi : JAMAIS le mot de passe,
// R, une clé de contenu ni le clair. Partage protégé : sans le mot de passe, elle n'ouvre rien ;
// elle évite seulement qu'un rechargement compte une ouverture de plus. Partage SANS mot de passe
// (marque « l », D42-28) : elle rouvre le contenu, comme le lien lui-même (déjà dans l'historique
// du navigateur, spec §5.3) ; elle reste bornée à l'onglet, 30 min d'inactivité et RESTORE_MS.

export const OPEN_GRANT_KEY = "shh.og";
/** 30 min sans activité (clic, touche, défilement, visibilité) : l'entrée est effacée. */
export const INACTIVITY_MS = 30 * 60_000;
/**
 * hors rechargement (onglet fermé puis restauré, retour arrière), l'entrée ne vaut que
 * 2 min après la dernière sortie de page (`last`, posé à pagehide) : un rechargement prend
 * moins, une réouverture plus tardive redemande une ouverture.
 */
export const RESTORE_MS = 2 * 60_000;

export type OpenGrantEntry = { v: 1; link: string /* K_lien, 43 car. (précédé de « l » sans mot de passe, D42-28) */; grant: string /* 54 car. */; last: number };

// Fragment du lien sans le « # » : K_lien (43), précédé de la marque « l » pour un partage sans mot
// de passe (D42-28) : 44 caractères, jamais confondus (longueurs différentes).
const LINK = /^l?[A-Za-z0-9_-]{43}$/;
const GRANT = /^[A-Za-z0-9_-]{54}$/;

function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null; // stockage refusé (réglage du navigateur) : rien n'est gardé
  }
}

/** Écrit l'entrée (après un openShare réussi seulement) ; seuls les quatre champs sont copiés. */
export function saveOpenGrant(e: OpenGrantEntry): void {
  if (e.v !== 1 || !LINK.test(e.link) || !GRANT.test(e.grant) || !Number.isFinite(e.last)) return;
  try {
    store()?.setItem(OPEN_GRANT_KEY, JSON.stringify({ v: 1, link: e.link, grant: e.grant, last: e.last }));
  } catch {
    /* quota ou refus : le rechargement comptera une ouverture, comme sans octroi */
  }
}

/** Lit l'entrée ; toute forme inattendue est effacée et donne null. */
export function loadOpenGrant(): OpenGrantEntry | null {
  const s = store();
  let raw: string | null = null;
  try {
    raw = s?.getItem(OPEN_GRANT_KEY) ?? null;
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const keys = Object.keys(o).sort().join(",");
    if (
      keys === "grant,last,link,v" &&
      o.v === 1 &&
      typeof o.link === "string" &&
      LINK.test(o.link) &&
      typeof o.grant === "string" &&
      GRANT.test(o.grant) &&
      typeof o.last === "number" &&
      Number.isFinite(o.last)
    ) {
      return { v: 1, link: o.link, grant: o.grant, last: o.last };
    }
  } catch {
    /* JSON invalide */
  }
  clearOpenGrant();
  return null;
}

export function clearOpenGrant(): void {
  try {
    store()?.removeItem(OPEN_GRANT_KEY);
  } catch {
    /* rien à effacer */
  }
}

/**
 * Garde d'inactivité : `touch()` à chaque activité ; 30 min sans activité → clearOpenGrant puis
 * onExpire (une fois, puis la garde s'arrête). `now` en millisecondes ; vérifiée à la minute
 * par `every` et à chaque touch (une activité après 30 min d'absence ne sauve pas l'entrée).
 */
export function startInactivityGuard(
  now: () => number,
  onExpire: () => void,
  every: (ms: number, f: () => void) => () => void = (ms, f) => {
    const id = setInterval(f, ms);
    return () => clearInterval(id);
  },
): { touch(): void; stop(): void; readonly stopped: boolean } {
  let last = now();
  let stopped = false;
  let off: () => void = () => undefined;
  const check = () => {
    if (stopped || now() - last < INACTIVITY_MS) return false;
    stopped = true;
    off();
    clearOpenGrant();
    onExpire();
    return true;
  };
  off = every(60_000, check);
  return {
    touch() {
      if (!check() && !stopped) last = now();
    },
    stop() {
      stopped = true;
      off();
    },
    get stopped() {
      return stopped;
    },
  };
}

type Events = { addEventListener(ev: string, f: () => void, o?: AddEventListenerOptions): void; removeEventListener(ev: string, f: () => void, o?: AddEventListenerOptions): void };

/**
 * Garde au niveau de l'application : l'entrée de l'onglet, qui
 * contient K_lien, est effacée après INACTIVITY_MS sans activité, quel que soit l'écran (la garde
 * de l'écran de contenu s'arrête quand on le quitte). Une activité après l'échéance ne sauve pas
 * l'entrée. Tourne toute la vie de la page ; rend de quoi l'arrêter.
 */
export function watchOpenGrant(
  target: Events,
  now: () => number = () => Date.now(),
  every: (ms: number, f: () => void) => () => void = (ms, f) => {
    const id = setInterval(f, ms);
    return () => clearInterval(id);
  },
): () => void {
  let last = now();
  const check = () => {
    if (now() - last >= INACTIVITY_MS) clearOpenGrant();
  };
  const touch = () => {
    check();
    last = now();
  };
  const EVENTS = ["pointerdown", "keydown", "scroll", "visibilitychange"] as const;
  const opts = { capture: true, passive: true };
  for (const ev of EVENTS) target.addEventListener(ev, touch, opts);
  const off = every(60_000, check);
  return () => {
    off();
    for (const ev of EVENTS) target.removeEventListener(ev, touch, opts);
  };
}

// --- Lien confié par « Partages » (PG-21, décision du propriétaire du 6 décembre, n° 21) -------
// « Vérifier le contenu » (envoi) et « Rouvrir » (reçu) ne mettent JAMAIS le lien secret dans
// l'adresse (ni historique du navigateur, ni sa synchronisation, ni barre d'état au survol),
// comme les salons (audit du 5 décembre). « /s » est une autre page (s.html) : la mémoire ne
// survit pas à la navigation ; le fragment (K_lien, avec la marque « l » d'un partage sans mot de
// passe ; JAMAIS le mot de passe) est confié à l'onglet un court instant, puis repris et effacé
// par la page « /s » à son chargement. Même contenu que l'octroi ci-dessus (K_lien), même
// stockage propre à l'onglet ; valable CONFIE_MS seulement (une page qui ne charge pas ne le
// laisse pas traîner au-delà).
export const CONFIE_KEY = "shh.ol";
export const CONFIE_MS = 30_000;

/** Confie « #K » ou « #lK » avant la navigation vers « /s » ; forme refusée : rien. Rend vrai si c'est gardé. */
export function confierLienPartage(fragment: string, now: number = Date.now()): boolean {
  const f = fragment.startsWith("#") ? fragment.slice(1) : "";
  if (!LINK.test(f)) return false;
  try {
    const s = store();
    if (!s) return false;
    s.setItem(CONFIE_KEY, JSON.stringify({ v: 1, link: f, t: now }));
    return true;
  } catch {
    return false;
  }
}

/** Fragment confié (« #K » ou « #lK »), une seule fois : effacé à la lecture ; trop vieux ou mal formé : null. */
export function reprendreLienPartage(now: number = Date.now()): string | null {
  const s = store();
  let raw: string | null = null;
  try {
    raw = s?.getItem(CONFIE_KEY) ?? null;
    s?.removeItem(CONFIE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (o.v !== 1 || typeof o.link !== "string" || !LINK.test(o.link) || typeof o.t !== "number") return null;
    if (now - o.t < 0 || now - o.t > CONFIE_MS) return null;
    return "#" + o.link;
  } catch {
    return null;
  }
}

// Effacé dès la lecture (6 décembre, reste de l'intégration de la campagne d'essais) : avant, la
// page « /s » ne reprenait le lien qu'au montage de l'écran d'ouverture, après le chargement de la
// langue (et de la démo) ; une page qui n'allait pas au bout (erreur, navigateur non pris en
// charge, écran de gestion, lien collé dans l'adresse) le laissait dans l'onglet. Désormais :
// lu et effacé au tout début du point d'entrée de « /s », gardé dans la mémoire de la page
// seulement, pris une fois par l'écran ; et toute autre page du site l'efface à son démarrage.
let confieLu: string | null = null;

/** Point d'entrée de « /s », avant toute attente : le lien confié est lu et effacé de l'onglet. */
export function lireLienConfieAuChargement(now: number = Date.now()): void {
  confieLu = reprendreLienPartage(now);
}

/** Le lien lu au chargement de « /s », une seule fois (puis null). */
export function prendreLienConfie(): string | null {
  const f = confieLu;
  confieLu = null;
  return f;
}

/** Démarrage de l'application et des pages d'information : un lien confié resté là est effacé. */
export function oublierLienConfie(): void {
  try {
    store()?.removeItem(CONFIE_KEY);
  } catch {
    // stockage refusé : rien n'a pu y être confié
  }
}
