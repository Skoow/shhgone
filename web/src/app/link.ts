// Hygiène du lien (UI §12.1, spec §5.3) : le secret du « # » est lu une fois au démarrage de
// la route, puis retiré de la barre d'adresse et de l'entrée d'historique.
import { NO_PASSWORD_MARK, linkForm, splitPassword } from "../engine/pure";

/**
 * Résultat de la lecture. `link` contient le secret : il est passé par valeur au flux
 * (réception, gestion) et n'est jamais rangé dans un état réactif ou global.
 */
export type LinkState = { kind: "s" | "m"; link: string } | { kind: "incomplete" };

/** Lien de partage lu d'un QR code (D41-29) : mot de passe pris dans le fragment, ou null. */
export type ShareTake = { state: LinkState; password: string | null };

const INCOMPLETE: LinkState = Object.freeze({ kind: "incomplete" });

/**
 * Lit le lien de l'adresse courante (spec §32 : `${base}s#<clé>`, `${base}s#l<clé>` (sans mot de passe) ou `${base}s#m<clé>` ; l'ancienne
 * forme à la racine est refusée).
 * Seule la forme est vérifiée (linkForm, mêmes refus que parseLink du moteur) : la clé n'est pas
 * décodée ici, mais par le moteur au moment de l'utiliser (transfer/client.ts). Le chemin
 * doit être « /s » sous la base (« /s », ou « /shhgone/s » en démo) ; la requête est
 * ignorée : nos liens n'en portent jamais, mais les applications ajoutent des paramètres de
 * suivi (`?fbclid=…`) en gardant le fragment. Le lien rendu est remis sous « /s » à la racine
 * de l'origine (`${origin}/s#…`), la forme qu'attendent les fonctions du client. Tout échec (pas
 * de « # », clé mal formée, autre chemin, type différent de `expected`) donne « incomplet » :
 * rien n'est levé.
 */
export function readLink(href: string, expected: "s" | "m", base: string = import.meta.env.BASE_URL): LinkState {
  const lu = lire(href, expected, base);
  if (lu.kind !== "incomplete") return lu;
  const net = sansFinCollee(href);
  return net === null ? lu : lire(net, expected, base);
}

/**
 * Fin collée au lien (campagne d'essais, OUV-9) : un lien recopié d'une phrase garde souvent un
 * point, une parenthèse, une virgule ou le mot suivant (« …#<clé>). », « …#<clé>%20merci »).
 * Rend le lien sans cette fin quand le fragment commence par une clé complète (marque « m » ou
 * « l » facultative, puis exactement 43 caractères base64url) suivie d'un caractère qui ne peut
 * pas en faire partie ; null sinon. Rien n'est deviné : une clé trop courte reste « incomplète »,
 * et la clé gardée est revérifiée par linkForm puis par le moteur.
 */
function sansFinCollee(href: string): string | null {
  const i = href.indexOf("#");
  if (i < 0) return null;
  const m = /^([ml]?)([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])[\s\S]/.exec(href.slice(i + 1));
  return m ? href.slice(0, i + 1) + m[1] + m[2] : null;
}

function lire(href: string, expected: "s" | "m", base: string): LinkState {
  try {
    const p = linkForm(href, base);
    if (p.kind !== expected) return INCOMPLETE;
    // Marque du fragment gardée : « m » (gestion), « l » (partage sans mot de passe, D42-28).
    return { kind: p.kind, link: `${p.origin}/s#${p.kind === "m" ? "m" : p.noPassword ? NO_PASSWORD_MARK : ""}${p.key}` };
  } catch {
    return INCOMPLETE;
  }
}

// Chemin nu : commence par un seul « / », sans « # », « ? » ni « \\ » (comme navigate()). Une
// adresse complète (location.href) réécrirait le secret : elle est refusée.
const BARE_PATH = /^\/(?!\/)[^\\#?]*$/;

/**
 * Remplace l'entrée courante par `pathname` seul : ni « # », ni requête (aucune entrée
 * ajoutée, état nul). Rend `false` sans rien écrire si `pathname` n'est pas un chemin nu ;
 * ne lève jamais (appelée dans un effet).
 *
 * Résidu assumé (Si1, même classe que D9) : l'entrée
 * PerformanceNavigationTiming (`performance.getEntriesByType("navigation")[0].name`) garde
 * l'URL d'origine, fragment compris, et aucune API ne l'efface (elle est figée au chargement).
 * `replaceState` ne nettoie que la barre d'adresse et l'historique. Seul un script de MÊME
 * origine pourrait la relire ; c'est déjà empêché (CSP stricte, Trusted Types, zéro ressource
 * tierce). Le mot de passe, lui, n'est jamais dans le fragment navigué (séparé avant).
 */
export function scrubAddressBar(h: History, pathname: string): boolean {
  if (!BARE_PATH.test(pathname)) return false;
  h.replaceState(null, "", pathname);
  return true;
}

/**
 * Lecture d'un lien de partage, mot de passe du QR code compris (D41-29) : le mot de passe
 * est séparé du fragment avant l'analyse ; le lien rendu est le lien simple. Un mot de passe
 * mal formé est ignoré (écran de saisie normal).
 */
export function readShare(href: string, base: string = import.meta.env.BASE_URL): ShareTake {
  const { href: plain, password } = splitPassword(href);
  const state = readLink(plain, "s", base);
  return { state, password: state.kind === "s" ? password : null };
}
