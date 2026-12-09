// « Qui parle » pendant un appel (conception des appels §1) : la tuile de
// celui qui parle s'allume. Tout se passe dans ce navigateur, sur le son déjà reçu ou capté :
// rien n'est envoyé, rien n'est gardé, aucun message de plus dans le salon.
//
// Sans Web Audio (9 décembre) : sur iPhone, un AudioContext branché sur un flux d'appel peut
// changer la session audio et la sortie du son. Le niveau vient des statistiques WebRTC que le
// navigateur tient déjà (totalAudioEnergy et totalSamplesDuration : son reçu, inbound-rtp ;
// notre micro, media-source), lues 10 fois par seconde (Appel.energie).
//
// `niveauEnergie` et `Parole` sont purs ; `suivreParole` les branche sur une lecture (tests :
// parole.test.ts).
import type { Energie } from "./appel";

/**
 * Niveau moyen (0 à 1) entre deux relevés d'énergie : racine de l'énergie ajoutée divisée par la
 * durée ajoutée (définition de totalAudioEnergy, WebRTC Statistics). 0 sans durée nouvelle
 * (rien reçu entre les deux) ou si un compteur a reculé (nouvelle connexion).
 */
export function niveauEnergie(avant: Energie, apres: Energie): number {
  const d = apres.d - avant.d;
  const e = apres.e - avant.e;
  if (!(d > 0) || !(e >= 0)) return 0;
  return Math.min(1, Math.sqrt(e / d));
}

/**
 * Hystérésis : « parle » dès que le niveau dépasse `seuil`, « se tait » seulement après `tenue` ms
 * sous 70 % du seuil (pas de clignotement entre deux syllabes).
 */
export class Parole {
  #parle = false;
  #calme = 0;
  constructor(
    readonly seuil = 0.04,
    readonly tenue = 450,
  ) {}
  get parle(): boolean {
    return this.#parle;
  }
  /** Nouvelle mesure à l'instant `t` (ms) ; vrai si l'état a changé. */
  mesure(n: number, t: number): boolean {
    if (n >= this.seuil) {
      this.#calme = 0;
      if (this.#parle) return false;
      this.#parle = true;
      return true;
    }
    if (!this.#parle) return false;
    if (n >= this.seuil * 0.7) {
      this.#calme = 0;
      return false;
    }
    if (this.#calme === 0) this.#calme = t;
    if (t - this.#calme < this.tenue) return false;
    this.#parle = false;
    this.#calme = 0;
    return true;
  }
}

/**
 * Relit `lire` toutes les `pas` ms (une lecture à la fois) et appelle `f` à chaque changement
 * (parle / se tait). Lecture absente (pas encore de connexion) : silence. Renvoie l'arrêt.
 */
export function suivreParole(
  lire: () => Promise<Energie | null>,
  f: (parle: boolean) => void,
  o: { pas?: number; maintenant?: () => number; repeter?: (g: () => void, ms: number) => () => void } = {},
): () => void {
  const pas = o.pas ?? 100;
  const maintenant = o.maintenant ?? (() => performance.now());
  const repeter =
    o.repeter ??
    ((g, ms) => {
      const id = setInterval(g, ms);
      return () => clearInterval(id);
    });
  const p = new Parole();
  let avant: Energie | null = null;
  let enCours = false;
  let fini = false;
  const arreter = repeter(() => {
    if (enCours || fini) return;
    enCours = true;
    void lire()
      .catch(() => null)
      .then((x) => {
        enCours = false;
        if (fini) return;
        const n = x && avant ? niveauEnergie(avant, x) : 0;
        avant = x;
        if (p.mesure(n, maintenant())) f(p.parle);
      });
  }, pas);
  return () => {
    fini = true;
    arreter();
    if (p.parle) f(false);
  };
}
