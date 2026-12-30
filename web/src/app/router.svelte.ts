// Routeur interne (UI §9). Il ne lit que le chemin : le « # » d'une adresse n'est jamais lu.
import { flushSync } from "svelte";
import type { Lang } from "../i18n/format";
import { getLang } from "../i18n/i18n.svelte";
import { BILINGUE, PAGES_BILINGUES, cheminEn, langueDuChemin } from "./langues";
import { runTransition } from "../ui/viewTransition";
import { createLeaveGuard } from "./leave-guard";
import { arriverSurLEcran, partirDeLEcran, retablirDefilement, surPopCouche } from "./precedent";

/** Pages d'information (pied de page) : chemin → route. */
export type InfoRoute = "securite" | "confidentialite" | "conditions" | "mentions" | "signaler" | "verifier" | "contact" | "etat";
export const INFO_PATHS: Readonly<Record<string, InfoRoute>> = {
  "/security": "securite",
  "/privacy": "confidentialite",
  "/terms": "conditions",
  "/legal": "mentions",
  "/report": "signaler",
  // « Vérifier cette version » (spec §28.4) : section de la page Sécurité, ouverte à son titre
  // (pages/PagesApp.svelte) ; adresse gardée, citée par les Releases, le README et la spec.
  "/verify": "verifier",
  "/contact": "contact",
  // État du service (28 novembre) : ce que le serveur dit de lui-même (GET /api/status).
  "/status": "etat",
};

/** Pages du compte : chemin → route. */
export type CompteRoute = "compte" | "connexion" | "recuperation";
// Relue par TestAppRoutesMatchClientRouter (server/cmd/shhdrop) et comparée aux routes du serveur.
const COMPTE_PATHS: Readonly<Record<string, CompteRoute>> = {
  "/account": "compte",
  "/account/sign-in": "connexion",
  "/account/recovery": "recuperation",
  // Ancienne page Profil, réunie à la page Compte (25 novembre) : adresse remplacée (ANCIENNES).
  "/account/profile": "compte",
};

/**
 * Adresses de l'ancien service (partages, salons, offres, inscription ; décision du propriétaire,
 * 30 décembre 2026) : toutes mènent à la même page « Ce service est arrêté » (routes/Arrete.svelte).
 */
export const ADRESSES_ARRETEES: readonly string[] = [
  "/s",
  "/s.html",
  "/send",
  "/shares",
  "/room",
  "/room/new",
  "/rooms",
  "/pricing",
  "/pricing.html",
  "/pricing/return",
  "/pricing/gift",
  "/pricing/buy",
  "/account/sign-up",
  "/signup",
  "/sign-up",
  "/register",
];

export type Route = {
  name: "home" | InfoRoute | CompteRoute | "arrete" | "notfound";
};

export function match(pathname: string, base: string = import.meta.env.BASE_URL, bilingue: boolean = BILINGUE): Route {
  const prefix = base.endsWith("/") ? base.slice(0, -1) : base; // "" ou "/shhdrop"
  let p = pathname;
  if (prefix !== "") {
    if (p === prefix) p = "/";
    else if (p.startsWith(prefix + "/")) p = p.slice(prefix.length);
    else return { name: "notfound" };
  }
  // Version anglaise d'une page bilingue (« /en », « /en/security », app/langues.ts) : même
  // route que la version française ; « /en/… » d'une autre page est introuvable.
  if (p === "/en" || p.startsWith("/en/")) {
    const fr = langueDuChemin(p);
    if (fr === null || !bilingue) return { name: "notfound" };
    p = fr.chemin;
  }
  if (p === "/") return { name: "home" };
  if (ADRESSES_ARRETEES.includes(p)) return { name: "arrete" };
  // Pages d'information : aussi sous le nom de leur fichier (« /security.html », pages séparées).
  const page = p.endsWith(".html") ? p.slice(0, -5) : p;
  const info = Object.hasOwn(INFO_PATHS, page) ? INFO_PATHS[page] : undefined;
  if (info !== undefined) return { name: info };
  const compte = Object.hasOwn(COMPTE_PATHS, p) ? COMPTE_PATHS[p] : undefined;
  return { name: compte ?? "notfound" };
}

export const router = $state<{ current: Route }>({
  current: typeof location === "undefined" ? { name: "home" } : match(location.pathname),
});

/**
 * Anciennes adresses et adresses courantes (« /login »…) d'une page du compte : le serveur les
 * redirige (308) ; ici aussi, pour le serveur de développement et un lien suivi dans la page.
 */
export const ANCIENNES: Readonly<Record<string, string>> = {
  "/account/profile": "/account",
  "/login": "/account/sign-in",
  "/signin": "/account/sign-in",
  "/sign-in": "/account/sign-in",
};
function remplacerAncienne(): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const prefix = import.meta.env.BASE_URL.replace(/\/$/, "");
  const p = location.pathname.startsWith(prefix + "/") ? location.pathname.slice(prefix.length) : location.pathname;
  const vers = Object.hasOwn(ANCIENNES, p) ? ANCIENNES[p] : undefined;
  if (vers !== undefined) history.replaceState(history.state, "", href(vers));
}

// Ne réaffecte que si la route change : un popstate sans effet (lien vers la page courante,
// « # » retiré) ne relance ni les effets ni le focus.
function sync(): void {
  remplacerAncienne();
  const next = match(location.pathname);
  if (next.name !== router.current.name) router.current = next;
}

/** Garde du bouton Retour et des liens internes tant qu'une nouvelle clé n'est pas gardée (app/leave-guard.ts). */
export const leaveGuard = typeof window === "undefined" ? null : createLeaveGuard(window);

// Retour du système (geste, bouton) : même glissement, vers la droite, sur téléphone.
if (typeof window !== "undefined")
  window.addEventListener("popstate", () => {
    // Menu ou dialogue ouvert : « Précédent » le ferme (app/precedent.ts, décision du 6 décembre n° 9).
    if (surPopCouche()) return;
    if (leaveGuard?.onPop()) return;
    const moves = match(location.pathname).name !== router.current.name;
    if (moves && phone()) void runTransition(() => flushSync(sync), { back: true });
    else sync();
  });

const base = () => import.meta.env.BASE_URL;

/**
 * Pages servies par leur propre fichier HTML (pages séparées) : le
 * serveur répond « security.html » à « /security ». L'accueil (« / », index.html) a aussi son
 * propre fichier et son script (src/accueil/main.ts). Entre l'application (app.html), ces pages et
 * l'accueil, un lien charge l'autre page (navigation complète) ; à l'intérieur de l'une ou de
 * l'autre, rien ne change.
 */
export const PAGE_ROUTES: ReadonlySet<Route["name"]> = new Set<Route["name"]>(["securite", "confidentialite", "conditions", "mentions", "signaler", "verifier", "contact", "etat"]);
type Entry = "app" | "pages" | "accueil";
let entry: Entry = "app";
/** Appelé une fois par le point d'entrée des pages d'information (src/pages/main.ts) et de l'accueil (src/accueil/main.ts). */
export function setEntry(e: Entry): void {
  entry = e;
}
const entryOf = (name: Route["name"]): Entry => (name === "home" ? "accueil" : PAGE_ROUTES.has(name) ? "pages" : "app");
/** Vrai si `path` est servi par un autre fichier HTML que la page courante. */
export function otherEntry(path: string): boolean {
  return entryOf(match(href(path)).name) !== entry;
}

/**
 * Chemin de la page courante, pour « aria-current » : sans « .html » (une page d'information
 * peut être ouverte sous le nom de son fichier) ; au rendu du build (pas de location), celui de
 * la route courante.
 */
export function currentPath(): string {
  if (typeof location !== "undefined") return location.pathname.replace(/\.html$/, "");
  const n = router.current.name;
  const info = Object.keys(INFO_PATHS).find((k) => INFO_PATHS[k] === n);
  return href(info ?? "/");
}

/**
 * Adresse complète d'un chemin de l'application. Page bilingue en anglais
 * (app/langues.ts) : sa version « /en… », pour rester dans la langue affichée.
 */
export function href(path: string, lang: Lang = getLang(), bilingue: boolean = BILINGUE): string {
  const p = bilingue && PAGES_BILINGUES.includes(path) ? cheminEn(lang, path) : path;
  return base().replace(/\/$/, "") + p;
}

/** Chemin interne seulement : « /… », sans « // », « \ », « # » ni « ? ». */
export function navigate(path: string, opts: { back?: boolean; replace?: boolean } = {}): void {
  if (!/^\/(?!\/)[^\\#?]*$/.test(path)) throw new Error("chemin interne attendu");
  // Nouvelle clé pas encore gardée : la même confirmation que le Retour.
  const leave = leaveGuard?.leave() ?? { go: true, replace: false };
  if (!leave.go) return;
  // L'autre fichier HTML (application ↔ page d'information) : chargement complet.
  if (otherEntry(path)) {
    // Couche ouverte (menu ☰) : son entrée d'historique est remplacée, et sa fermeture ne recule
    // plus (son history.back annulait le chargement).
    if (partirDeLEcran() || leave.replace || opts.replace) location.replace(href(path));
    else location.assign(href(path));
    return;
  }
  // Couche ouverte (menu ☰) : fermée d'ici l'écriture de l'écran, elle ne recule pas ; l'écran prend son entrée.
  partirDeLEcran();
  const go = () => {
    const couche = arriverSurLEcran();
    retablirDefilement(); // entrée laissée en « manual » par une couche (app/precedent.ts)
    if (couche || leave.replace || opts.replace) history.replaceState(null, "", href(path));
    else history.pushState(null, "", href(path));
    sync();
    if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
  };
  // Téléphone : l'écran glisse (en arrière : vers la droite ; fondu en mouvement réduit).
  if (phone()) void runTransition(() => flushSync(go), { back: opts.back });
  else go();
}
const phone = () => typeof matchMedia === "function" && matchMedia("(max-width: 899px)").matches;

/** Gestionnaire de clic pour un <a href> interne : navigation sans rechargement, sauf clic modifié. */
export function followLink(e: MouseEvent, path: string): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(path);
}

// Au chargement : une ancienne adresse est remplacée tout de suite (ANCIENNES).
remplacerAncienne();
