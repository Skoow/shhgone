/**
 * Minuteurs que l'app propose à l'envoi (engine/messagerie/src/conversations.rs, MINUTEURS_ENVOI ;
 * comparés par Accueil.test.ts) : Dès lu, 1 h, 1 jour, 7 jours.
 */
export const MINUTEURS = [1, 3, 4, 5] as const;
export type Minuteur = (typeof MINUTEURS)[number];
