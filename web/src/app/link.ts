// Barre d'adresse sans secret (UI §12.1) : le site ne lit jamais ce qui suit « # » (un ancien lien
// de partage y portait sa clé) ; il le retire de l'adresse et de l'entrée d'historique.

import { href } from "./router.svelte";

// Chemin nu : commence par un seul « / », sans « # », « ? » ni « \\ » (comme navigate()).
const BARE_PATH = /^\/(?!\/)[^\\#?]*$/;

/**
 * Remplace l'entrée courante par `pathname` seul : ni « # », ni requête (aucune entrée
 * ajoutée, état nul). Rend `false` sans rien écrire si `pathname` n'est pas un chemin nu.
 *
 * Résidu assumé (Si1, même classe que D9) : l'entrée PerformanceNavigationTiming garde l'URL
 * d'origine, fragment compris, et aucune API ne l'efface. Seul un script de MÊME origine pourrait
 * la relire ; c'est déjà empêché (CSP stricte, Trusted Types, zéro ressource tierce).
 */
export function scrubAddressBar(h: History, pathname: string): boolean {
  if (!BARE_PATH.test(pathname)) return false;
  h.replaceState(null, "", pathname);
  return true;
}

/** Retire tout ce qui suit le chemin de l'adresse courante, sans le lire ; chemin non nu (« //x ») : l'accueil. */
export function retirerDiese(): void {
  if (!scrubAddressBar(history, location.pathname)) scrubAddressBar(history, href("/"));
}
