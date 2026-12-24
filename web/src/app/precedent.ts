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
  /**
   * Couches fermées pendant qu'un retrait était encore en route (history.back est asynchrone) :
   * leur entrée n'est pas encore l'entrée en cours, elle le sera peut-être après ce retrait (deux
   * couches fermées ensemble : la question « Quitter le salon ? » et l'écran gardé). Revues à
   * l'arrivée du popstate attendu.
   */
  let differes: number[] = [];
  /**
   * L'écran change (autre écran du routeur, ou autre fichier HTML, ex. Partages ou Offres depuis le
   * menu ☰) : une couche fermée d'ici là ne recule plus. Son history.back, asynchrone, annulerait le
   * chargement de l'autre fichier, ou arriverait après le pushState de l'écran (WebKit : l'adresse
   * revenait en arrière, l'écran non).
   */
  let depart = false;

  const idCourant = (): number => {
    const s = w.history.state as Record<string, unknown> | null;
    const v = s?.[CLE_COUCHE];
    return typeof v === "number" ? v : 0;
  };
  // Défilement : avec le mode « auto » des navigateurs, revenir sur l'entrée d'avant la couche
  // (retrait sans effet, ou « Précédent ») remet le défilement noté à l'ouverture de la couche, même
  // si l'écran a changé entre-temps (« Supprimer ce partage » depuis le bas du contenu : l'écran
  // « Supprimé » remonté en haut redescendait de 200 px). L'entrée sous une couche passe donc en
  // « manual » (mode de chaque entrée, recopié par pushState). « auto » ne revient qu'à la
  // navigation suivante du routeur (`retablirDefilement`), jamais au popstate du retrait : WebKit
  // remet le défilement après ce popstate, en lisant le mode à ce moment-là.
  const modeDefilement = (m: ScrollRestoration) => {
    try {
      if (w.history.scrollRestoration !== undefined && w.history.scrollRestoration !== m) w.history.scrollRestoration = m;
    } catch {
      // Navigateur qui refuse le réglage : défilement du navigateur, comme avant.
    }
  };
  const pousser = (id: number) => {
    const s = (w.history.state as Record<string, unknown> | null) ?? {};
    modeDefilement("manual");
    w.history.pushState({ ...s, [CLE_COUCHE]: id }, "", w.location.href);
  };
  /** Plus aucune couche ni retrait en route : l'entrée en cours retrouve le défilement du navigateur. */
  const retablirDefilement = () => {
    if (pile.length === 0 && ignorer === 0 && differes.length === 0) modeDefilement("auto");
  };

  /** Retire l'entrée en cours si c'est celle d'une couche fermée entre-temps. */
  function reculerDiffere(): void {
    const i = differes.indexOf(idCourant());
    if (i < 0) {
      differes = [];
      return;
    }
    differes.splice(i, 1);
    ignorer++;
    w.history.back();
  }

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
        if (depart) return;
        // Un retrait est déjà en route, ou une couche encore ouverte au-dessus tient l'entrée en
        // cours : l'entrée de celle-ci sera retirée au popstate qui suivra leur retrait.
        const cur = idCourant();
        if (ignorer > 0 || pile.some((c) => c.id === cur && c.id > e.id)) {
          differes.push(e.id);
          return;
        }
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
      if (ignorer === 0 && differes.length > 0) reculerDiffere();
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

  /**
   * Départ vers un autre écran ou l'autre fichier HTML : plus aucun retrait. Vrai si l'entrée en
   * cours est celle d'une couche : le départ la remplace alors, sans entrée en trop.
   */
  function partir(): boolean {
    depart = true;
    return idCourant() > 0;
  }
  /** Le routeur écrit l'entrée de l'écran : les retraits reprennent. Vrai : elle remplace celle d'une couche. */
  function arriver(): boolean {
    depart = false;
    return idCourant() > 0;
  }
  /** Page revenue du cache (bfcache, départ annulé ou « Précédent ») : les retraits reprennent. */
  function revenir(): void {
    depart = false;
  }

  return { ouvrir, surPop, retablirDefilement, partir, arriver, revenir, taille: () => pile.length };
}

const precedent = typeof window === "undefined" ? null : creerPrecedent(window);
if (precedent) window.addEventListener("pageshow", (e) => e.persisted && precedent.revenir());

/** Ouvre une couche fermée par « Précédent » ; hors navigateur (rendu du build), sans effet. */
export function ouvrirCouche(surPrecedent: () => void, opts: { garde?: boolean } = {}): Couche {
  return precedent?.ouvrir(surPrecedent, opts) ?? { fermer() {} };
}

/** Appelé par le routeur juste avant d'ajouter ou de remplacer l'entrée d'un écran. */
export function retablirDefilement(): void {
  precedent?.retablirDefilement();
}

/** Appelé en premier par le gestionnaire popstate du routeur. */
export function surPopCouche(): boolean {
  return precedent?.surPop() ?? false;
}

/** Appelé par le routeur avant de changer d'écran ou de charger l'autre fichier HTML ; vrai : remplacer l'entrée en cours. */
export function partirDeLEcran(): boolean {
  return precedent?.partir() ?? false;
}

/** Appelé par le routeur quand il écrit l'entrée du nouvel écran ; vrai : remplacer l'entrée en cours. */
export function arriverSurLEcran(): boolean {
  return precedent?.arriver() ?? false;
}
