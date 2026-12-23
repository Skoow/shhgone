// Fin de vie chez le destinataire (UI §9.8 pied, §9.10, §12.2).
// - Fin de lecture complète (fermeture « partage disparu », gone.svelte.ts) : done() → wipe() →
//   révocation des URL. Plus de bouton « Terminer et effacer ».
// - Sortie de page (pagehide, démontage) : wipe() et révocation seulement, SANS done() (spec
//   §41.4, D42-22) : l'ouverture reste valable jusqu'à l'échéance, pour qu'un rechargement ou un
//   retour depuis ce navigateur la rouvre.
// - Détruire : opened.destroy(), puis wipe() ; la dissolution (onDestroyed) ne commence qu'après
//   la réponse du serveur ; un enregistrement en cours garde ses clés jusqu'à sa fin (spec
//   §41.8, l'appelant ferme par gone.svelte.ts). Signaler : opened.report(catégorie), une voix : si elle
//   efface le partage, même fin ; sinon « reported », la lecture continue, rien n'est effacé.
import { LimitError, NotFoundError, type Categorie, type Opened } from "../index";
import { revokeAll } from "../viewers/blobs";

/** Sortie de page : effacement local, aucune requête (l'octroi rouvre l'ouverture au rechargement). */
export function release(opened: Opened): void {
  opened.wipe();
  revokeAll();
}

/**
 * Fin de lecture complète. Ne lève jamais : un done() en échec (réseau) n'empêche
 * pas l'effacement local ; le serveur efface de toute façon à l'échéance.
 */
export async function finish(opened: Opened): Promise<void> {
  try {
    await opened.done();
  } catch {
    /* réseau : sans conséquence pour l'effacement local */
  } finally {
    opened.wipe();
    revokeAll();
  }
}

export type DestroyOutcome = "destroyed" | "reported" | "gone" | "network" | "limit" | "rate";

/**
 * Détruire (report = null) ou Signaler (report = catégorie) depuis l'écran de contenu.
 * - succès → wipe(), révocation, onDestroyed(), « destroyed » ;
 * - signalement compté sans effacer (moins de la moitié des ouvertures) → « reported » ;
 * - NotFoundError (déjà expiré ou détruit) → même fin, « gone » ;
 * - 429 (LimitError) → rien n'est effacé, « limit » : « Trop de demandes… » (ruling 7) ; « rate »
 *   pour la limite générale des requêtes de la connexion (7 décembre) ;
 * - toute autre erreur (réseau) → rien n'est effacé, « network » : Réessayer reste possible.
 */
export async function destroyFromContent(
  opened: Opened,
  report: Categorie | null,
  deps: { onDestroyed: () => void; enCours?: () => boolean } = { onDestroyed: () => undefined },
): Promise<DestroyOutcome> {
  let outcome: DestroyOutcome;
  try {
    if (report !== null) {
      if (!(await opened.report(report))) return "reported";
    } else await opened.destroy();
    outcome = "destroyed";
  } catch (e) {
    if (e instanceof LimitError) return e.debit ? "rate" : "limit";
    if (!(e instanceof NotFoundError)) return "network";
    outcome = "gone";
  }
  if (deps.enCours?.()) return outcome;
  opened.wipe();
  revokeAll();
  deps.onDestroyed();
  return outcome;
}
