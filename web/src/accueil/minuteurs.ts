/**
 * Minuteurs que la messagerie propose à l'envoi (messagerie/etat.ts, MINUTEURS_ENVOI ; comparés
 * par Accueil.test.ts) : Dès lu, 1 h, 1 jour, 7 jours. Recopiés ici : etat.ts tire le compte, que
 * l'accueil ne charge pas.
 */
export const MINUTEURS = [1, 3, 4, 5] as const;
export type Minuteur = (typeof MINUTEURS)[number];
