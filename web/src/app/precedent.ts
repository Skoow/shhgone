// « Précédent » comme dans une application (décision du propriétaire du 6 décembre, campagne
// d'essais, n° 9 ; MOBILE-2, 3, 4) : le bouton ou le geste « Précédent » du téléphone ferme d'abord
// ce qui est ouvert par-dessus l'écran (menu ☰, feuille, visionneuse) ; un écran « gardé » (salon,
// appel) demande confirmation au lieu d'être quitté.
//
// Mécanisme commun : chaque couche ouverte pousse une entrée d'historique à la MÊME adresse (rien
// de plus dans l'adresse ; l'état ne porte qu'un numéro, aucun secret). « Précédent » retire cette
// entrée : la couche se ferme (ou, gardée, se remet en place et appelle son `surPrecedent`, qui
// affiche « Quitter le salon ? »). Fermée par ✕, Échap ou un clic, la couche retire elle-même son
// entrée (history.back), sans effet visible. router.svelte.ts appelle `surPop` avant tout le
// reste dans son gestionnaire popstate.
//
// Branchement (salon, appels) :
//   const c = ouvrirCouche(() => demanderQuitter(), { garde: true });
//   … à la sortie confirmée : c.fermer() puis navigate(…) ; au démontage : c.fermer().

export type Couche = {
  /** Retire la couche (fermée par l'interface, ou démontée) ; sans effet si déjà retirée. */
  fermer: () => void;
};

type Entree = { id: number; surPrecedent: () => void; garde: boolean };

export const CLE_COUCHE = "shhCouche";

export function creerPrecedent(w: Pick<Window, "history" | "location">) {
  const pile: Entree[] = [];
  let suivant = 0;
  let ignorer = 0;

  const idCourant = (): number => {
    const s = w.history.state as Record<string, unknown> | null;
    const v = s?.[CLE_COUCHE];
    return typeof v === "number" ? v : 0;
  };
  const pousser = (id: number) => {
    const s = (w.history.state as Record<string, unknown> | null) ?? {};
    w.history.pushState({ ...s, [CLE_COUCHE]: id }, "", w.location.href);
  };

  function ouvrir(surPrecedent: () => void, opts: { garde?: boolean } = {}): Couche {
    const e: Entree = { id: ++suivant, surPrecedent, garde: opts.garde === true };
    // Numéro toujours plus grand que celui de l'entrée en cours (rechargement : la pile repart).
    if (e.id <= idCourant()) e.id = suivant = idCourant() + 1;
    pile.push(e);
    pousser(e.id);
    return {
      fermer() {
        const i = pile.indexOf(e);
        if (i < 0) return;
        pile.splice(i, 1);
        // L'entrée de la couche est l'entrée en cours : on la retire sans rien changer à l'écran.
        if (idCourant() === e.id) {
          ignorer++;
          w.history.back();
        }
      },
    };
  }

  /** Gestionnaire popstate : vrai si l'événement concernait une couche (le routeur ne fait rien). */
  function surPop(): boolean {
    if (ignorer > 0) {
      ignorer--;
      return true;
    }
    const cur = idCourant();
    const parties = pile.filter((c) => c.id > cur);
    if (parties.length === 0) return false;
    // De la plus haute à la plus basse : menu, feuille, visionneuse, puis l'écran gardé.
    for (const c of parties.reverse()) {
      if (c.garde) {
        // Écran gardé : remis en place, puis la question (« Quitter le salon ? »).
        pousser(c.id);
        c.surPrecedent();
        return true;
      }
      pile.splice(pile.indexOf(c), 1);
      c.surPrecedent();
    }
    return true;
  }

  return { ouvrir, surPop, taille: () => pile.length };
}

const precedent = typeof window === "undefined" ? null : creerPrecedent(window);

/** Ouvre une couche fermée par « Précédent » ; hors navigateur (rendu du build), sans effet. */
export function ouvrirCouche(surPrecedent: () => void, opts: { garde?: boolean } = {}): Couche {
  return precedent?.ouvrir(surPrecedent, opts) ?? { fermer() {} };
}

/** Appelé en premier par le gestionnaire popstate du routeur. */
export function surPopCouche(): boolean {
  return precedent?.surPop() ?? false;
}
