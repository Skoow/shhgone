// Bouton micro du salon (demande du propriétaire du 4 décembre, point 21) : règles du geste,
// sans DOM, pour les tests. Maintenir = enregistrer, relâcher = envoyer ; toucher une fois (ou
// clavier) = enregistrement verrouillé, envoyé ou supprimé par ses boutons ; glisser vers la
// gauche en maintenant = annuler. Dans le doute, on verrouille : rien ne part sans un geste
// clair, et rien de ce qui est enregistré n'est perdu sans un geste clair.

/** En dessous, un appui est une touche (verrouille) et non un maintien. */
export const TOUCHE_MS = 300;
/** Maintien relâché avec moins de voix enregistrée : verrouillé plutôt qu'envoyé (micro lent à s'ouvrir). */
export const VOIX_MIN_MS = 600;
/** Glisser vers la gauche d'au moins cette part de la ligne de saisie annule… */
export const GLISSE_PART = 0.35;
/** …et jamais moins de tant de pixels (ligne étroite), ni plus de tant (grand écran). */
export const GLISSE_MIN_PX = 80;
export const GLISSE_MAX_PX = 160;
/** Durée annoncée aux lecteurs d'écran toutes les… */
export const ANNONCE_MS = 30_000;

/** Que faire quand le doigt (ou le bouton de la souris) se relève. */
export function auRelacher(appuiMs: number, voixMs: number | null): "envoyer" | "verrouiller" {
  if (appuiMs < TOUCHE_MS) return "verrouiller";
  if (voixMs === null || voixMs < VOIX_MIN_MS) return "verrouiller";
  return "envoyer";
}

/** Distance de glisser (px, vers la gauche) qui annule, selon la largeur de la ligne. */
export function seuilGlisse(largeur: number): number {
  return Math.min(GLISSE_MAX_PX, Math.max(GLISSE_MIN_PX, Math.round(largeur * GLISSE_PART)));
}

/** Déplacement horizontal (négatif vers la gauche) → part du seuil parcourue (0 à 1) ; la droite ne compte pas. */
export function partGlisse(dx: number, largeur: number): number {
  if (!(dx < 0)) return 0;
  return Math.min(1, -dx / seuilGlisse(largeur));
}

/**
 * Au toucher, le navigateur envoie un « click » après le relâchement, à l'endroit du doigt : le
 * panneau verrouillé vient d'y placer « Envoyer » (ou « Fermer » d'une erreur). Un clic de
 * pointeur (detail > 0) arrivé moins de FANTOME_MS après le relâchement est ce clic-là : ignoré.
 * Le clavier (detail 0) n'est jamais filtré.
 */
export const FANTOME_MS = 500;
export function clicFantome(depuisRelacheMs: number, detail: number): boolean {
  return detail !== 0 && depuisRelacheMs >= 0 && depuisRelacheMs < FANTOME_MS;
}

/** Annonce de la durée due : une fois par palier de ANNONCE_MS franchi (jamais à 0). */
export function palierAnnonce(ms: number): number {
  return Math.floor(Math.max(0, ms) / ANNONCE_MS);
}
