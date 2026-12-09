// Lignes système des appels (conception du 9 décembre, §3) : déduites, sur cet appareil, des
// changements d'état de l'appel (appel.ts). Rien n'est envoyé ni gardé hors de la page : ces lignes
// disent ce que cet appareil a vu (« Appel manqué », « Appel terminé · 2 min 05 »).
import type { SorteAppel } from "./conversation";

type Sonnerie = { de: number; video: boolean };
/** Ce qu'on lit de l'appel à chaque changement. `camera` : caméra allumée (appel vidéo). */
export type Instant = { etat: "aucun" | "sonne" | "entree" | "dans"; sonnerie: Sonnerie | null; manque: Sonnerie | null; camera: boolean };
export type EvAppel = { sorte: SorteAppel; siege: number; video: boolean; dureeS?: number };

const dedans = (e: Instant["etat"]) => e === "entree" || e === "dans";

export class SuiviAppel {
  #avant: Instant = { etat: "aucun", sonnerie: null, manque: null, camera: false };
  #dansDepuis: number | null = null;
  #video = false;
  #refus = false;

  constructor(
    private readonly moi: number,
    /** Horloge monotone (ms) : la durée ne dépend pas de l'heure de l'appareil. */
    private readonly maintenant: () => number,
  ) {}

  /** « Refuser » touché : la fin de la sonnerie qui suit est un refus, pas un appel manqué. */
  refuse(): void {
    this.#refus = true;
  }

  suivre(n: Instant): EvAppel[] {
    const a = this.#avant;
    const ev: EvAppel[] = [];
    // Un appel sonne chez nous : « X appelle ».
    if (!a.sonnerie && n.sonnerie) ev.push({ sorte: "lance", siege: n.sonnerie.de, video: n.sonnerie.video });
    // Reçu pendant l'attente des appels gratuits : refusé tout seul, donc manqué (n° 28).
    if (!a.manque && n.manque) ev.push({ sorte: "manque", siege: n.manque.de, video: n.manque.video });
    if (!dedans(a.etat) && dedans(n.etat)) {
      // Nous entrons : en décrochant, en rejoignant un appel en cours, ou en appelant.
      this.#video = a.sonnerie?.video ?? n.camera;
      ev.push({ sorte: a.sonnerie || a.etat === "sonne" ? "rejoint" : "lance", siege: this.moi, video: this.#video });
    } else if (a.sonnerie && !n.sonnerie && !dedans(n.etat)) {
      // La sonnerie s'arrête sans nous : refusée par nous, sinon manquée.
      ev.push({ sorte: this.#refus ? "refuse" : "manque", siege: a.sonnerie.de, video: a.sonnerie.video });
    }
    if (n.sonnerie === null) this.#refus = false;
    if (a.etat !== "dans" && n.etat === "dans") this.#dansDepuis = this.maintenant();
    if (a.etat === "dans" && !dedans(n.etat)) {
      const dureeS = this.#dansDepuis === null ? 0 : Math.max(0, Math.round((this.maintenant() - this.#dansDepuis) / 1000));
      ev.push({ sorte: "fin", siege: this.moi, video: this.#video, dureeS });
      this.#dansDepuis = null;
    }
    this.#avant = { etat: n.etat, sonnerie: n.sonnerie, manque: n.manque, camera: n.camera };
    return ev;
  }
}
