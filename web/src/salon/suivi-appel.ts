// Lignes système des appels (conception du 9 décembre, §3) : déduites, sur cet appareil, des
// changements d'état de l'appel (appel.ts). Rien n'est envoyé ni gardé hors de la page : ces lignes
// disent ce que cet appareil a vu (« Appel manqué », « Appel terminé · 2 min 05 »).
import type { SorteAppel } from "./conversation";

type Sonnerie = { de: number; video: boolean };
/** Ce qu'on lit de l'appel à chaque changement. `camera` : caméra allumée ; `debut` : à deux depuis cette heure ; `refus` : refusé par tous ceux que nous appelions. */
export type Instant = { etat: "aucun" | "sonne" | "entree" | "dans"; sonnerie: Sonnerie | null; manque: Sonnerie | null; camera: boolean; debut: number | null; refus: boolean };
export type EvAppel = { sorte: SorteAppel; siege: number; video: boolean; dureeS?: number };

const dedans = (e: Instant["etat"]) => e === "entree" || e === "dans";

export class SuiviAppel {
  #avant: Instant = { etat: "aucun", sonnerie: null, manque: null, camera: false, debut: null, refus: false };
  #video = false;
  #refus = false;
  /** Entrée en cours dans l'appel d'un autre ; la ligne n'est écrite qu'une fois dedans. */
  #rejoint: { video: boolean | null } | null = null;

  constructor(
    private readonly moi: number,
    /** Horloge monotone (ms), celle de `debut` : la durée ne dépend pas de l'heure de l'appareil. */
    private readonly maintenant: () => number,
  ) {}

  /** « Refuser » touché : la fin de la sonnerie qui suit est un refus, pas un appel manqué. */
  refuse(): void {
    this.#refus = true;
  }

  suivre(n: Instant): EvAppel[] {
    const a = this.#avant;
    const ev: EvAppel[] = [];
    // Un autre appelant prend la suite : celui d'avant a raccroché ou n'a pas eu de réponse.
    const suite = a.sonnerie !== null && n.sonnerie !== null && a.sonnerie.de !== n.sonnerie.de;
    if (suite) ev.push({ sorte: "manque", siege: a.sonnerie!.de, video: a.sonnerie!.video });
    // Un appel sonne chez nous : « X appelle ».
    if ((!a.sonnerie || suite) && n.sonnerie) ev.push({ sorte: "lance", siege: n.sonnerie.de, video: n.sonnerie.video });
    // Reçu pendant l'attente des appels gratuits : refusé tout seul, donc manqué (n° 28).
    if (!a.manque && n.manque) ev.push({ sorte: "manque", siege: n.manque.de, video: n.manque.video });
    if (!dedans(a.etat) && dedans(n.etat)) this.#rejoint = a.sonnerie || a.etat === "sonne" ? { video: a.sonnerie?.video ?? null } : null;
    if (a.etat !== "dans" && n.etat === "dans") {
      // Nous sommes entrés : en décrochant, en rejoignant un appel en cours, ou en appelant.
      this.#video = this.#rejoint?.video ?? n.camera;
      ev.push({ sorte: this.#rejoint ? "rejoint" : "lance", siege: this.moi, video: this.#video });
    } else if (a.sonnerie && !n.sonnerie && !dedans(n.etat)) {
      // La sonnerie s'arrête sans nous : refusée par nous, sinon manquée.
      ev.push({ sorte: this.#refus ? "refuse" : "manque", siege: a.sonnerie.de, video: a.sonnerie.video });
    }
    if (n.sonnerie === null) this.#refus = false;
    if (a.etat === "dans" && !dedans(n.etat)) {
      ev.push(a.debut === null ? { sorte: n.refus ? "refusee" : "sansreponse", siege: this.moi, video: this.#video } : { sorte: "fin", siege: this.moi, video: this.#video, dureeS: Math.max(0, Math.round((this.maintenant() - a.debut) / 1000)) });
    }
    this.#avant = { etat: n.etat, sonnerie: n.sonnerie, manque: n.manque, camera: n.camera, debut: n.debut, refus: n.refus };
    return ev;
  }
}
