// Routeur interne (UI §9). Il lit le chemin, sous « /s » seulement, la FORME du « # »
// (spec §32 : « #m<43> » gestion, sinon ouverture) sans jamais en garder le contenu : la clé est
// lue une fois par readLink (app/link.ts), puis retirée de l'adresse. Un « # » à la racine (ancienne
// forme, refusée) n'ouvre rien : l'accueil le retire de l'adresse.
import { flushSync } from "svelte";
import { MANAGE_FRAGMENT } from "../engine/pure";
import type { Lang } from "../i18n/format";
import { getLang } from "../i18n/i18n.svelte";
import { BILINGUE, PAGES_BILINGUES, cheminEn, langueDuChemin } from "./langues";
import { runTransition } from "../ui/viewTransition";
import { createLeaveGuard } from "./leave-guard";
import { arriverSurLEcran, partirDeLEcran, retablirDefilement, surPopCouche } from "./precedent";

/**
 * Marque de l'entrée d'historique d'une ouverture déverrouillée (aucun secret) : un
 * rechargement de cette entrée, sans « # », revient à l'écran d'ouverture : état « reopen »
 * si l'onglet garde l'octroi (spec §41.4), sinon « Lien incomplet » (Terminer, destruction,
 * 30 min d'inactivité…). Une autre entrée (accueil) reste l'accueil.
 */
export const REOPEN_MARK = "shhOg";
export function markReopen(h: History): void {
  h.replaceState({ [REOPEN_MARK]: true }, "", shownPath(location.pathname));
}

/**
 * Adresse affichée une fois le lien lu (« /s » n'est
 * montré que quand il sert) : la page « /s » remplace son adresse par l'accueil (« / ») après
 * avoir lu et retiré le « # ». Un rechargement de « / » marqué (markReopen) repart vers « /s »
 * (moveToLinkPage), où l'écran d'ouverture retrouve l'octroi de l'onglet (spec §41.4). Toute
 * autre adresse est rendue telle quelle.
 */
export function shownPath(pathname: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return pathname === base + "/s" || pathname === base + "/s.html" ? base + "/" : pathname;
}
const reopenHere = () =>
  typeof history !== "undefined" && (history.state as Record<string, unknown> | null)?.[REOPEN_MARK] === true;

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

/** Pages du compte, seulement si __COMPTES__ : chemin → route. */
export type CompteRoute = "compte" | "inscription" | "connexion" | "recuperation" | "achat";

/**
 * Pages du salon, seulement si __SALONS__ (site avec compte, hors démo) : « /room »
 * (lien d'invitation « #c… », salon prêt, conversation ; aucun secret dans le chemin) et
 * « /room/new » (création, compte exigé). Relue par TestAppRoutesMatchClientRouter
 * (server/cmd/shhdrop), comparée à salonRoutes, servies en 200 avec SHH_SALONS=1 et SHH_COMPTES=1.
 */
export type SalonRoute = "salon" | "salonnouveau" | "salons";
const SALON_PATHS: Readonly<Record<string, SalonRoute>> = {
  "/room": "salon",
  "/room/new": "salonnouveau",
  // « Mes salons » (28 novembre, décision du propriétaire) : les salons créés, liste de l'appareil
  // et du compte, aucun secret dans l'adresse.
  "/rooms": "salons",
};
// Relue par TestAppRoutesMatchClientRouter (server/cmd/shhdrop) et comparée à compteRoutes du
// serveur, qui ne les sert en 200 qu'avec SHH_COMPTES=1 (sinon 404, comme toute page inconnue).
const COMPTE_PATHS: Readonly<Record<string, CompteRoute>> = {
  "/account": "compte",
  "/account/sign-up": "inscription",
  "/account/sign-in": "connexion",
  "/account/recovery": "recuperation",
  // Achat d'une offre payante (D42-65 : compte exigé) : la page Offres, dans l'application, où la
  // session du compte est ouverte ; « /pricing » (page d'information) y mène au choix d'une offre.
  "/pricing/buy": "achat",
  // Ancienne page Profil, réunie à la page Compte (25 novembre) : adresse remplacée (ANCIENNES).
  "/account/profile": "compte",
};

export type Route = {
  /** envoyer : page d'envoi (composeur, même vide), où mène « Commencer » (retours DROP). */
  name: "home" | "envoyer" | "envois" | "open" | "manage" | InfoRoute | "offres" | "offert" | CompteRoute | SalonRoute | "notfound";
};

/** Offre payante à acheter, avec sa durée (« plus-month »…). */
export type Achat = `${"plus" | "pro"}-${"month" | "year"}`;
const ACHAT = /^(?:plus|pro)-(?:month|year)$/;
export const estAchat = (v: string): v is Achat => ACHAT.test(v);
/** Où revenir après la connexion : le salon à créer, ou l'offre choisie. */
/** « offres » : « ?next=pricing », retour à la page Offres (campagne d'essais du 6 décembre, COMPTE-21). */
export type Suite = "salon" | "offres" | Achat;

/**
 * Seuls paramètres d'adresse du site (conception compte §10.4 ; D42-65) : « ?next=room » (posé
 * par « Créer un salon » sans session) ou « ?next=<offre>-<durée> » (posé par le choix d'une offre
 * payante, compte exigé), exactement, sur la connexion, l'inscription et la récupération ; et
 * « ?offer=<offre>-<durée> » sur « /pricing/buy » (offreChoisie). Aucune donnée : ils disent
 * seulement où revenir après la connexion. Toute autre requête est ignorée (jamais lue, jamais
 * recopiée).
 */
export function suite(search: string): Suite | null {
  if (search === "?next=room") return "salon";
  if (search === "?next=pricing") return "offres";
  const m = /^\?next=([a-z-]+)$/.exec(search);
  return m && estAchat(m[1]!) ? m[1] : null;
}
/** « ?offer=plus-month » de « /pricing/buy » : l'offre choisie sur la page Offres, ou null. */
export function offreChoisie(search: string): Achat | null {
  const m = /^\?offer=([a-z-]+)$/.exec(search);
  return m && estAchat(m[1]!) ? m[1] : null;
}
/** `chemin` (connexion, inscription, récupération) avec son « ?next=… ». */
export function avecSuite(chemin: string, s: Suite | null): string {
  return s === null ? chemin : `${chemin}?next=${s === "salon" ? "room" : s === "offres" ? "pricing" : s}`;
}
/**
 * Écran d'arrivée après la connexion ou l'inscription (décision du propriétaire, 17 décembre) : les
 * Discussions, sinon la page d'envoi ; jamais l'accueil, page à part qui rechargerait et poserait le verrou.
 */
export const arrivee = (salons: boolean = __SALONS__): string => (salons ? "/rooms" : "/send");
/** Où « Continuer » mène après la connexion : le salon à créer, l'offre choisie, sinon `defaut`. */
export function apresConnexion(s: Suite | null, defaut: string, salons: boolean = __SALONS__): string {
  if (s === "salon") return salons ? "/room/new" : defaut;
  if (s === "offres") return "/pricing";
  return s === null ? defaut : `/pricing/buy?offer=${s}`;
}

export function match(pathname: string, hash = "", base: string = import.meta.env.BASE_URL, reopen = false, comptes: boolean = __COMPTES__, salons: boolean = __SALONS__, bilingue: boolean = BILINGUE): Route {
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
  if (p === "/") {
    // Ouverture déverrouillée rechargée sous « / » (adresse montrée, shownPath) : retour à « /s ».
    if (hash === "" && reopen) return { name: "open" };
    return { name: "home" };
  }
  // Liens sous « /s » : ouverture et gestion, dans leur
  // propre page (s.html). Sans fragment de la bonne forme : l'écran d'ouverture dit « Lien
  // incomplet » (ou rouvre, après un rechargement de l'ouverture déverrouillée).
  if (p === "/s" || p === "/s.html") {
    if (MANAGE_FRAGMENT.test(hash)) return { name: "manage" };
    return { name: "open" };
  }
  // Pages d'information : aussi sous le nom de leur fichier (« /security.html », pages séparées).
  const page = p.endsWith(".html") ? p.slice(0, -5) : p;
  const info = Object.hasOwn(INFO_PATHS, page) ? INFO_PATHS[page] : undefined;
  if (info !== undefined) return { name: info };
  if (p === "/pricing") return { name: "offres" };
  if (p === "/pricing.html") return { name: "offres" };
  // Retour de la page hébergée du prestataire de paiement (conception du paiement §2) : la page
  // des Offres, qui affiche l'état du paiement ; aucune donnée dans l'adresse.
  if (p === "/pricing/return") return { name: "offres" };
  // Accès offert par l'exploitant (conception du paiement, « Accès offerts ») : écran de
  // l'application (le compte y est ouvert) qui range le pass qui suit « # », lu puis effacé de
  // l'adresse (ui/OffersGift.svelte).
  if (p === "/pricing/gift") return { name: "offert" };
  if (p === "/send") return { name: "envoyer" };
  // « Mes partages » (spec §33, D42-30) : liste locale, aucun secret dans l'adresse.
  if (p === "/shares") return { name: "envois" };
  // Pages du compte : sans __COMPTES__ (défaut, démo), la même 404 qu'une adresse inconnue.
  const compte = comptes && Object.hasOwn(COMPTE_PATHS, p) ? COMPTE_PATHS[p] : undefined;
  if (compte !== undefined) return { name: compte };
  // Salon : sans __SALONS__ (démo, site sans compte), la même 404.
  const salon = salons && Object.hasOwn(SALON_PATHS, p) ? SALON_PATHS[p] : undefined;
  if (salon !== undefined) return { name: salon };
  // « /s/ » reste réservé aux futurs liens universels (spec §16) : aucune route aujourd'hui.
  return { name: "notfound" };
}

export const router = $state<{ current: Route }>({
  current: typeof location === "undefined" ? { name: "home" } : match(location.pathname, location.hash, undefined, reopenHere()),
});

/**
 * Anciennes adresses (25 novembre) : « /account/profile » (Profil réuni à la page Compte ;
 * « /shares » est de nouveau « Mes partages » depuis le 26 novembre, D42-30). Remplacées dans la barre d'adresse, sans
 * nouvelle entrée d'historique du navigateur ; la route est déjà la bonne (match).
 */
// Adresses courantes (« /login »…, campagne d'essais du 6 décembre, COMPTE-20) : le serveur les
// redirige (308) ; ici aussi, pour le serveur de développement et un lien suivi dans la page.
export const ANCIENNES: Readonly<Record<string, string>> = {
  "/account/profile": "/account",
  "/login": "/account/sign-in",
  "/signin": "/account/sign-in",
  "/sign-in": "/account/sign-in",
  "/signup": "/account/sign-up",
  "/sign-up": "/account/sign-up",
  "/register": "/account/sign-up",
};
function remplacerAncienne(): void {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const prefix = import.meta.env.BASE_URL.replace(/\/$/, "");
  const p = location.pathname.startsWith(prefix + "/") ? location.pathname.slice(prefix.length) : location.pathname;
  const vers = Object.hasOwn(ANCIENNES, p) ? ANCIENNES[p] : undefined;
  if (vers !== undefined) history.replaceState(history.state, "", href(vers) + location.hash);
}

// Ne réaffecte que si la route change : un popstate sans effet (lien vers la page courante,
// « # » retiré) ne relance ni les effets ni le focus.
function sync(): void {
  remplacerAncienne();
  const next = match(location.pathname, location.hash, undefined, reopenHere());
  if (next.name !== router.current.name) router.current = next;
}

/** Garde du bouton Retour et des liens internes pendant un envoi et sur « Lien prêt » (app/leave-guard.ts). */
export const leaveGuard = typeof window === "undefined" ? null : createLeaveGuard(window);

// Retour du système (geste, bouton) : même glissement, vers la droite, sur téléphone.
if (typeof window !== "undefined")
  window.addEventListener("popstate", () => {
    // Menu, feuille, visionneuse ouverts, ou écran gardé (salon) : « Précédent » les ferme ou
    // demande confirmation (app/precedent.ts, décision du 6 décembre n° 9).
    if (surPopCouche()) return;
    if (leaveGuard?.onPop()) return; // envoi en cours ou lien affiché : confirmé ou absorbé
    // Un « # » (lien collé, clé) se lit tout de suite, sans transition : l'écran qui le lit et
    // le gestionnaire hashchange d'App doivent voir la route à jour dans le même tour.
    const moves = match(location.pathname, location.hash, undefined, reopenHere()).name !== router.current.name;
    if (moves && phone() && location.hash === "") void runTransition(() => flushSync(sync), { back: true });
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
export const PAGE_ROUTES: ReadonlySet<Route["name"]> = new Set<Route["name"]>(["securite", "confidentialite", "conditions", "mentions", "signaler", "verifier", "contact", "etat", "offres"]);
/** Écrans de la page « /s » (s.html) : ouverture et gestion d'un partage. */
export const LINK_ROUTES: ReadonlySet<Route["name"]> = new Set<Route["name"]>(["open", "manage"]);
type Entry = "app" | "pages" | "s" | "accueil";
let entry: Entry = "app";
/** Appelé une fois par le point d'entrée des pages d'information (src/pages/main.ts), de l'accueil (src/accueil/main.ts) et de /s (src/open/main.ts). */
export function setEntry(e: Entry): void {
  entry = e;
}
const entryOf = (name: Route["name"]): Entry => (name === "home" ? "accueil" : PAGE_ROUTES.has(name) ? "pages" : LINK_ROUTES.has(name) ? "s" : "app");
/** Vrai si `path` est servi par un autre fichier HTML que la page courante. */
export function otherEntry(path: string): boolean {
  return entryOf(match(href(path), "").name) !== entry;
}

/**
 * Entrée « / » d'une ouverture déverrouillée (markReopen), rechargée : remplacée,
 * sans nouvelle entrée d'historique, par « /s » (où l'écran d'ouverture retrouve l'octroi de
 * l'onglet). Rend vrai si la page part ; l'appelant n'affiche alors rien.
 */
export function moveToLinkPage(loc: Pick<Location, "pathname" | "hash" | "replace">, reopen: boolean = reopenHere()): boolean {
  const name = match(loc.pathname, loc.hash, undefined, reopen).name;
  // Déjà sur « /s » (serveur sans s.html, qui rendrait index.html) : jamais de boucle.
  const onS = loc.pathname === href("/s") || loc.pathname === href("/s.html");
  if (!LINK_ROUTES.has(name) || (entry !== "app" && entry !== "accueil") || onS) return false;
  loc.replace(href("/s"));
  return true;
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
  return href(info ?? (n === "offres" ? "/pricing" : "/"));
}

/**
 * Adresse complète d'un chemin de l'application (préfixe de dépôt en démo). Page bilingue en
 * anglais (app/langues.ts) : sa version « /en… », pour rester dans la langue affichée.
 */
export function href(path: string, lang: Lang = getLang(), bilingue: boolean = BILINGUE): string {
  const p = bilingue && PAGES_BILINGUES.includes(path) ? cheminEn(lang, path) : path;
  return base().replace(/\/$/, "") + p;
}

/**
 * Chemin interne seulement : « /… », sans « // », « \ », « # » ni « ? » (aucun secret ne transite
 * ici) ; seules exceptions, « ?next=… » sur la connexion, l'inscription et la récupération, et
 * « ?offer=… » sur « /pricing/buy » (suite(), offreChoisie()).
 */
export function navigate(path: string, opts: { back?: boolean; replace?: boolean } = {}): void {
  const nu = path
    .replace(/^(\/account\/(?:sign-in|sign-up|recovery))\?next=(?:room|pricing|(?:plus|pro)-(?:month|year))$/, "$1")
    .replace(/^(\/pricing\/buy)\?offer=(?:plus|pro)-(?:month|year)$/, "$1");
  if (!/^\/(?!\/)[^\\#?]*$/.test(nu)) throw new Error("chemin interne attendu");
  // Envoi en cours ou « Lien prêt » pas encore copié : la même confirmation que le Retour.
  const leave = leaveGuard?.leave() ?? { go: true, replace: false };
  if (!leave.go) return;
  // L'autre fichier HTML (application ↔ page d'information) : chargement complet.
  if (otherEntry(nu)) {
    // Couche ouverte (menu ☰) : son entrée d'historique est remplacée, et sa fermeture ne recule
    // plus (son history.back annulait le chargement : Offres ne s'ouvrait pas sur téléphone).
    if (partirDeLEcran() || leave.replace || opts.replace) location.replace(href(path));
    else location.assign(href(path));
    return;
  }
  noterPagePrecedente();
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

/**
 * Page d'où l'on vient (connexion réussie, 4 décembre : retour à cette page, l'accueil à défaut) :
 * dernière page de l'application quittée par un lien interne, hors pages de connexion. Chemin
 * seul, jamais de « # » ni de « ? » ; une page de lien (« /s ») n'est jamais rendue. Depuis une
 * page d'information (autre fichier HTML) : rien (le site envoie « Referrer-Policy: no-referrer »).
 */
let precedente: string | null = null;
const CONNEXION = /^\/account\/(?:sign-in|sign-up|recovery)$/;
function noterPagePrecedente(): void {
  if (typeof location === "undefined") return;
  const prefix = base().replace(/\/$/, "");
  const p = prefix !== "" && location.pathname.startsWith(prefix + "/") ? location.pathname.slice(prefix.length) : location.pathname;
  const nom = match(href(p), "").name;
  if (CONNEXION.test(p) || nom === "notfound" || LINK_ROUTES.has(nom) || !/^\/(?!\/)[^\\#?]*$/.test(p)) return;
  precedente = p;
}
export function pagePrecedente(): string | null {
  return precedente;
}

/** Gestionnaire de clic pour un <a href> interne : navigation sans rechargement, sauf clic modifié. */
export function followLink(e: MouseEvent, path: string): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(path);
}

// Au chargement : une ancienne adresse est remplacée tout de suite (ANCIENNES).
remplacerAncienne();
