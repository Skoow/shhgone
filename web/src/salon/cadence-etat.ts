// Cadence d'écriture de l'état du salon gardé sur l'appareil (décision du propriétaire du
// 6 décembre, campagne d'essais, n° 5 ; défaut corrigé le 6 décembre : salons-rejoints.spec.ts).
//
// Au plus une écriture par `minMs`, mais la PREMIÈRE d'une rafale part tout de suite (bord
// montant), et non `minMs` plus tard : l'écriture faite au départ de la page (`pagehide`) est une
// suite d'étapes asynchrones (WebCrypto, IndexedDB) que le navigateur abandonne quand la page est
// remplacée. Avec l'ancienne écriture différée d'une seconde, quitter la page moins d'une seconde
// après l'entrée ne gardait aucun état : au retour, le créateur seul refondait un groupe neuf.
// Les changements suivants, dans la même seconde, sont regroupés en une écriture à la fin de
// cette seconde.

import type { Horloge } from "./client";

export type CadenceEtat = {
  /** Un changement à garder : écrit tout de suite, ou à la fin de la fenêtre en cours. */
  demander(): void;
  /** Écrit tout de suite (page cachée ou quittée), sans attendre la fenêtre. */
  maintenant(): void;
  /** Plus aucune écriture (salon fini, page quittée). */
  arreter(): void;
};

/** Horloge monotone de la page (un réglage de l'heure de l'appareil ne décale pas la fenêtre). */
const horlogeDeLaPage: Horloge = {
  maintenant: () => performance.now(),
  plus_tard: (ms, f) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  },
};

/**
 * `ecrire` rend vrai s'il a écrit (faux : rien de sûr à garder pour l'instant, hors du groupe ou
 * rattrapage pas fini ; la fenêtre ne compte alors pas, le changement suivant écrira tout de suite).
 */
export function cadenceEtat(ecrire: () => boolean, minMs: number, h: Horloge = horlogeDeLaPage): CadenceEtat {
  let derniere: number | undefined;
  let annuler: (() => void) | undefined;
  let arrete = false;
  const faire = () => {
    annuler?.();
    annuler = undefined;
    if (arrete) return;
    if (ecrire()) derniere = h.maintenant();
  };
  return {
    demander() {
      if (arrete || annuler) return;
      const attente = derniere === undefined ? 0 : derniere + minMs - h.maintenant();
      if (attente <= 0) return faire();
      annuler = h.plus_tard(attente, () => {
        annuler = undefined;
        faire();
      });
    },
    maintenant: faire,
    arreter() {
      arrete = true;
      annuler?.();
      annuler = undefined;
    },
  };
}
