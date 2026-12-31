// Maintenance programmée (deploy/maintenance.sh, D42-32 de la spécification) : le serveur dit
// l'horaire annoncé par GET /api/status, lu au chargement puis toutes les quelques minutes ;
// en mode « redémarrage imminent », il refuse les nouvelles créations (503 maintenance). Rien d'autre n'est envoyé ni gardé : la requête ne porte aucune
// donnée, et la réponse ne dit que l'horaire public (à l'heure locale du visiteur à l'affichage).
// Les apps liront la même route.
import { formatClock } from "../i18n/format";
import { getLang, t } from "../i18n/i18n.svelte";
import { ecouterMaintenance } from "./signal";

/** `fermeture` : heure où les nouvelles créations ferment (serveur récent) ; absente d'un serveur ancien. */
export type Annonce = { debut: number; dureeMin: number; retour: number; imminente: boolean; fermeture?: number };

/** Services décrits par GET /api/status (page « État du service »). */
export const SERVICES = ["appels", "compte"] as const;
export type Service = (typeof SERVICES)[number];
/** « ok », « maintenance » (créations fermées avant un redémarrage), « suspendu » (créations gelées), « ferme » (pas ouvert). */
export type EtatService = "ok" | "maintenance" | "suspendu" | "ferme";
const ETATS: readonly string[] = ["ok", "maintenance", "suspendu", "ferme"];

/** Tout est fermé, app et site (D42-267) : message de l'exploitant (vide : celui du site), retour en secondes Unix (0 : pas dit). */
export type Fermeture = { texte: string; retour: number };
const TEXTE_MAX = 120;

/**
 * État lu (annonce null : aucune maintenance annoncée ; services null : pas encore lus, ou
 * réponse refusée ; `lu` : heure de la dernière lecture réussie, en millisecondes).
 */
export const maintenance = $state<{ annonce: Annonce | null; services: Record<Service, EtatService> | null; ferme: Fermeture | null; lu: number | null }>({ annonce: null, services: null, ferme: null, lu: null });

/** Fermeture d'une réponse (null : ouvert) ; mal formée, elle ferme sans message : le serveur refuse tout de toute façon. */
export function lireFerme(o: unknown): Fermeture | null {
  const f = typeof o === "object" && o !== null ? (o as { ferme?: unknown }).ferme : undefined;
  if (f === undefined || f === null) return null;
  const { texte, retour } = Object(f) as Record<string, unknown>;
  return { texte: typeof texte === "string" && [...texte].length <= TEXTE_MAX ? texte : "", retour: entier(retour) ? retour : 0 };
}

/** États des services d'une réponse, vérifiés un par un (null : absents ou invalides). */
export function lireServices(o: unknown): Record<Service, EtatService> | null {
  if (typeof o !== "object" || o === null) return null;
  const v = (o as { services?: unknown }).services;
  if (typeof v !== "object" || v === null) return null;
  const out = {} as Record<Service, EtatService>;
  for (const k of SERVICES) {
    const e = (v as Record<string, unknown>)[k];
    if (typeof e !== "string" || !ETATS.includes(e)) return null;
    out[k] = e as EtatService;
  }
  return out;
}

/** Lecture toutes les 5 min ; toutes les 2 min quand une maintenance est annoncée ; toutes les 30 s quand tout est fermé. */
export const PERIODE_MS = 5 * 60_000;
export const PERIODE_ANNONCE_MS = 2 * 60_000;
export const PERIODE_FERME_MS = 30_000;

const entier = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/** Réponse de /api/status, vérifiée champ par champ (null : rien, ou réponse refusée). */
export function lireEtat(o: unknown): Annonce | null {
  if (typeof o !== "object" || o === null) return null;
  const m = (o as { maintenance?: unknown }).maintenance;
  if (typeof m !== "object" || m === null) return null;
  const { debut, duree_min: dureeMin, retour, imminente } = m as Record<string, unknown>;
  if (!entier(debut) || !entier(dureeMin) || dureeMin > 1440 || !entier(retour) || retour !== debut + dureeMin * 60 || typeof imminente !== "boolean") return null;
  const f = (m as Record<string, unknown>).fermeture;
  return entier(f) && f <= debut ? { debut, dureeMin, retour, imminente, fermeture: f } : { debut, dureeMin, retour, imminente };
}

/** Au-delà, la lecture est abandonnée : partagée, elle bloquerait toutes les suivantes. */
const DELAI_MS = 15_000;
let enVol: Promise<boolean> | null = null;
/**
 * Lit l'état du service (une lecture en cours est partagée) ; une erreur de réseau laisse l'état
 * connu tel quel. Vrai : lu, services compris.
 */
export const rafraichir = (f: typeof fetch = (i, o) => globalThis.fetch(i, o)): Promise<boolean> => (enVol ??= lire(f).finally(() => (enVol = null)));

async function lire(f: typeof fetch): Promise<boolean> {
  try {
    const r = await f("/api/status", { method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(DELAI_MS) });
    if (!r.ok) return false;
    const o: unknown = await r.json();
    maintenance.annonce = lireEtat(o);
    maintenance.services = lireServices(o);
    maintenance.ferme = lireFerme(o);
    maintenance.lu = Date.now();
    return maintenance.services !== null;
  } catch {
    // Hors ligne ou serveur qui redémarre : rien à changer.
    return false;
  }
}

/** Retour sur l'onglet : relecture seulement si la dernière date d'au moins cela. */
export const RELIRE_APRES_MS = 60_000;

/**
 * Lecture au chargement, puis périodique tant que l'onglet est visible (et au retour sur
 * l'onglet si la dernière lecture date de plus de RELIRE_APRES_MS) ; rend la fonction qui
 * l'arrête. Une seule surveillance par page.
 */
export function surveiller(w: Window, f?: typeof fetch): () => void {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  let fini = false;
  let enCours = false; // une seule lecture à la fois (retour sur l'onglet pendant une lecture)
  let derniere = -Infinity; // heure de la dernière lecture tentée
  const periode = () => (maintenance.ferme ? PERIODE_FERME_MS : maintenance.annonce ? PERIODE_ANNONCE_MS : PERIODE_MS);
  const cache = () => w.document.visibilityState === "hidden";
  const tour = async () => {
    if (enCours) return;
    enCours = true;
    clearTimeout(minuterie);
    minuterie = undefined;
    derniere = Date.now();
    try {
      await rafraichir(f);
    } finally {
      enCours = false;
    }
    // Onglet caché : aucune lecture de fond ; le retour sur l'onglet reprend la surveillance.
    if (fini || cache()) return;
    minuterie = setTimeout(tour, periode());
  };
  const visible = () => {
    if (cache() || enCours) return;
    const ecoule = Date.now() - derniere;
    if (ecoule >= RELIRE_APRES_MS) return void tour();
    // Lecture récente : pas de nouvelle requête, la période reprend où elle en était.
    if (minuterie === undefined) minuterie = setTimeout(tour, Math.max(0, periode() - ecoule));
  };
  void tour();
  w.document.addEventListener("visibilitychange", visible);
  return () => {
    fini = true;
    clearTimeout(minuterie);
    w.document.removeEventListener("visibilitychange", visible);
  };
}

/** Refus 503 « maintenance » reçu d'une création : le mode imminent est connu tout de suite. */
export function noterRefus(retour: number): void {
  if (!entier(retour)) return;
  const a = maintenance.annonce;
  maintenance.annonce = a && a.retour === retour ? { ...a, imminente: true } : { debut: retour, dureeMin: 0, retour, imminente: true };
}

/** À appeler par chaque client d'API sur une réponse en erreur : un 503 « maintenance » passe le site en mode imminent. */
export function signalerMaintenance(status: number, corps: unknown): void {
  const r = retourDe(status, corps);
  if (r !== null) noterRefus(r);
  // Tout vient de fermer (503 closed) : le message est lu tout de suite.
  else if (status === 503 && (corps as { error?: unknown } | null)?.error === "closed") void rafraichir();
}
// Les clients d'API passent par maintenance/signal.ts (sans Svelte) : l'état s'y abonne ici.
ecouterMaintenance(signalerMaintenance);

/** Corps d'une réponse 503 « maintenance » : son heure de retour, sinon null. */
export function retourDe(status: number, corps: unknown): number | null {
  if (status !== 503 || typeof corps !== "object" || corps === null) return null;
  const { error, retour } = corps as Record<string, unknown>;
  return error === "maintenance" && entier(retour) ? retour : null;
}

const jour = (s: number) => new Intl.DateTimeFormat(getLang(), { weekday: "long", day: "numeric", month: "long" }).format(new Date(s * 1000));

/** Texte du bandeau (heure locale du visiteur), ou "" sans annonce. */
export function texteBandeau(a: Annonce | null = maintenance.annonce): string {
  if (!a) return "";
  if (a.imminente) return texteRefus(a.retour);
  const texte = t("maintenance.annonce", { date: jour(a.debut), heure: formatClock(a.debut * 1000, getLang()), duree: a.dureeMin });
  // Heure où les créations ferment, si le serveur la donne.
  return a.fermeture !== undefined && a.fermeture < a.debut ? `${texte} ${t("maintenance.fermeture", { heure: formatClock(a.fermeture * 1000, getLang()) })}` : texte;
}

/** « Le serveur va redémarrer : réessayez après la maintenance (vers {heure}) ». */
export function texteRefus(retour: number): string {
  return t("maintenance.imminente", { heure: formatClock(retour * 1000, getLang()) });
}
