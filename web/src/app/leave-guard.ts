// Garde de sortie par le bouton Retour : tant qu'une nouvelle clé de récupération n'est pas gardée,
// le Retour du navigateur ou du téléphone ne doit pas la faire perdre sans prévenir. Une entrée
// d'historique de garde (même adresse, état marqué, aucun secret) est ajoutée au clic (activation de
// l'utilisateur, sans quoi Chrome peut sauter l'entrée) ; un Retour qui la quitte demande
// confirmation : refus → l'entrée est remise et on reste ; accord → `onleave`, puis le vrai retour.
// Les menus et liens internes (router.navigate) passent par la même confirmation (leave). Fermer
// l'onglet ou quitter le site reste couvert par `beforeunload`.

export const STAY_MARK = "shhStay";

export type LeaveGuard = {
  /** Demande à la personne si elle veut vraiment quitter (vrai : quitter). */
  confirm: () => boolean;
  /** Sortie confirmée : oublier les secrets. */
  onleave: () => void;
};

export type HistoryWindow = {
  history: Pick<History, "state" | "pushState" | "back">;
  location: Pick<Location, "pathname" | "search">;
};

export function createLeaveGuard(w: HistoryWindow) {
  let active: { g: LeaveGuard; url: string } | null = null;
  /** Retours lancés par la garde elle-même (retrait de son entrée) : absorbés. */
  let skip = 0;
  const marked = () => (w.history.state as Record<string, unknown> | null)?.[STAY_MARK] === true;
  // Le reste de l'état est gardé : le numéro de la couche ouverte dessous (app/precedent.ts).
  const garder = (url: string) => w.history.pushState({ ...(w.history.state as object | null), [STAY_MARK]: true }, "", url);
  const here = () => w.location.pathname + w.location.search;

  return {
    /** Arme la garde ; rend la fonction qui la désarme (et retire son entrée si elle est au sommet). */
    arm(g: LeaveGuard): () => void {
      const url = here();
      if (!marked()) garder(url);
      const entry = { g, url };
      active = entry;
      return () => {
        if (active !== entry) return;
        active = null;
        if (marked()) {
          skip++;
          w.history.back();
        }
      };
    },
    /**
     * Navigation dans l'application (menus, liens, navigate()) : même confirmation que le Retour.
     * Refus → `go` faux, on reste. Accord (ou rien à garder) → `onleave`, plus de garde ; `replace` :
     * l'entrée de garde est au sommet, la nouvelle adresse doit la remplacer (sinon un Retour
     * ultérieur retomberait sur elle).
     */
    leave(): { go: boolean; replace: boolean } {
      if (!active) return { go: true, replace: false };
      const { g } = active;
      if (!g.confirm()) return { go: false, replace: false };
      active = null;
      g.onleave();
      return { go: true, replace: marked() };
    },
    /** Changement d'écran sans navigation (section d'une page) : même question ; vrai : l'écran peut partir. */
    demander: (): boolean => active?.g.confirm() ?? true,
    /** À appeler au début de chaque popstate : vrai si l'événement est absorbé (route inchangée). */
    onPop(): boolean {
      if (skip > 0) {
        skip--;
        return true;
      }
      if (!active) return false;
      if (marked()) return true; // retour sur l'entrée de garde (Avancer) : rien à faire
      const { g, url } = active;
      if (!g.confirm()) {
        garder(url);
        return true;
      }
      active = null;
      g.onleave();
      // Seule l'entrée de garde a été quittée : on est encore sur la même page, le vrai
      // retour reste à faire. Sinon (saut de plusieurs entrées), le routeur suit l'adresse.
      if (here() !== url) return false;
      w.history.back();
      return true;
    },
  };
}
