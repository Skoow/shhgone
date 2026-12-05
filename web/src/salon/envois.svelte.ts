// File d'envoi des pièces du salon (décisions du propriétaire du 6 décembre, campagne d'essais :
// SM-3, SM-4, SM-6, SM-8). Rien ici ne touche une clé ni un contenu : chaque travail est une
// fonction (salon.svelte.ts) qui chiffre et envoie une pièce (pieces.ts, envoyerPiece).
//
// - Deux voies, une pièce à la fois dans chacune : les petites (16 Mio au plus, vocaux compris)
//   et les grosses. Une photo n'attend plus derrière une vidéo de 500 Mo (SM-8) ; le serveur
//   admet deux envois non finalisés par connexion, ce qui fait au plus deux pièces en vol.
// - Refus temporaires (cadence, coupure, redémarrage) : attendus sur place par envoyerPiece,
//   phase « pause » avec l'heure de la reprise, pour le compte à rebours de la bulle (SM-3, SM-6).
// - Échec : la pièce garde son état « echec » et son code ; « Réessayer » la remet en file, sans
//   rechoisir le fichier (gardé en mémoire de la page, comme avant) ; « Tout réessayer » (SM-4).
// - « Annuler » : une pièce en attente quitte la file ; une pièce en cours est abandonnée
//   (Worker arrêté, requêtes coupées) ; le serveur reprend tout seul un envoi jamais finalisé.
import { SvelteMap } from "svelte/reactivity";
import { AFFICHE_MAX, type PhaseEnvoi } from "./pieces";

export type Voie = "petite" | "grosse";
/** État d'une de nos pièces dans la file, pour la bulle ; absente : rien en cours (envoyée). */
export type EtatFile = { k: "attente" } | PhaseEnvoi | { k: "echec"; code: string };

export type Travail = {
  cle: string;
  voie: Voie;
  /** Chiffre et envoie la pièce ; lève l'erreur à montrer. `phase` : pour la bulle. */
  executer(signal: AbortSignal, phase: (p: PhaseEnvoi) => void): Promise<void>;
  /** Échec définitif de cet essai : code pour la bulle (« Réessayer » reste possible). */
  echec(code: string): void;
};

/** Voie d'une pièce : petite jusqu'à 16 Mio (images affichées d'office, vocaux), grosse sinon. */
export const voieDe = (taille: number): Voie => (taille <= AFFICHE_MAX ? "petite" : "grosse");

/** Codes d'échec qu'un nouvel essai ne changerait pas (« Réessayer » n'est pas proposé). */
export const SANS_NOUVEL_ESSAI: ReadonlySet<string> = new Set(["trop_gros", "vocal_trop_long"]);

export class FileEnvois {
  /** État de chaque pièce encore dans la file (en attente, en cours, en échec), par clé de bulle. */
  readonly etats = new SvelteMap<string, EtatFile>();
  #attente: Record<Voie, Travail[]> = { petite: [], grosse: [] };
  #enCours: Record<Voie, { t: Travail; ctrl: AbortController } | null> = { petite: null, grosse: null };
  /** Travaux en échec, gardés pour « Réessayer ». */
  #echecs = new Map<string, Travail>();
  /** Fin de chaque travail lancé (tests : attendre que la file soit vide). */
  #fin: Promise<void> = Promise.resolve();

  constructor(private readonly codeDe: (e: unknown) => string) {}

  ajouter(t: Travail): void {
    this.etats.set(t.cle, { k: "attente" });
    this.#attente[t.voie].push(t);
    this.#pomper(t.voie);
  }

  /** Remet en file une pièce en échec ; false si elle n'y est pas (ou sans nouvel essai utile). */
  reessayer(cle: string): boolean {
    const t = this.#echecs.get(cle);
    const e = this.etats.get(cle);
    if (!t || e?.k !== "echec" || SANS_NOUVEL_ESSAI.has(e.code)) return false;
    this.#echecs.delete(cle);
    this.ajouter(t);
    return true;
  }

  /** « Tout réessayer » : rend le nombre de pièces remises en file. */
  toutReessayer(): number {
    let n = 0;
    for (const cle of [...this.#echecs.keys()]) if (this.reessayer(cle)) n++;
    return n;
  }

  /** Pièces en échec qu'un nouvel essai peut faire passer. */
  reessayables(): number {
    let n = 0;
    for (const [cle, e] of this.etats) if (e.k === "echec" && this.#echecs.has(cle) && !SANS_NOUVEL_ESSAI.has(e.code)) n++;
    return n;
  }

  /**
   * « Annuler » (en attente ou en cours) ou « Retirer » (en échec) : la pièce quitte la file.
   * Rend true si elle y était (l'appelant retire alors la bulle).
   */
  annuler(cle: string): boolean {
    let ok = this.#echecs.delete(cle);
    for (const v of ["petite", "grosse"] as const) {
      const i = this.#attente[v].findIndex((t) => t.cle === cle);
      if (i >= 0) {
        this.#attente[v].splice(i, 1);
        ok = true;
      }
      const c = this.#enCours[v];
      if (c?.t.cle === cle) {
        c.ctrl.abort();
        ok = true;
      }
    }
    this.etats.delete(cle);
    return ok;
  }

  /** Fin du salon : tout est abandonné, rien n'est plus envoyé. */
  vider(): void {
    for (const v of ["petite", "grosse"] as const) {
      this.#attente[v] = [];
      this.#enCours[v]?.ctrl.abort();
    }
    this.#echecs.clear();
    this.etats.clear();
  }

  /** Promesse tenue quand plus rien n'est en cours ni en attente (tests). */
  async calme(): Promise<void> {
    for (;;) {
      const f = this.#fin;
      await f;
      if (f === this.#fin && !this.#enCours.petite && !this.#enCours.grosse) return;
    }
  }

  #pomper(v: Voie): void {
    if (this.#enCours[v]) return;
    const t = this.#attente[v].shift();
    if (!t) return;
    const ctrl = new AbortController();
    this.#enCours[v] = { t, ctrl };
    const fin = (async () => {
      try {
        await t.executer(ctrl.signal, (p) => {
          if (!ctrl.signal.aborted) this.etats.set(t.cle, p);
        });
        if (!ctrl.signal.aborted) this.etats.delete(t.cle);
      } catch (e) {
        // Annulée : la bulle part (annuler) ; sinon, échec gardé pour « Réessayer ».
        if (!ctrl.signal.aborted) {
          const code = this.codeDe(e);
          this.etats.set(t.cle, { k: "echec", code });
          this.#echecs.set(t.cle, t);
          t.echec(code);
        }
      } finally {
        this.#enCours[v] = null;
        this.#pomper(v);
      }
    })();
    this.#fin = this.#fin.then(() => fin);
  }
}
