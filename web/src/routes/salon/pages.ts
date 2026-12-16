// Écrans du salon vus par App.svelte : seul point d'entrée du salon dans le site. Avec
// __SALONS__ seulement (production avec le compte) ; sans lui (démo, site sans compte), le greffon
// shh-salons (vite.config.ts) remplace ce module par pages.off.ts, et rien du salon n'est construit.
export { default as Salon } from "./Salon.svelte";
export { default as SalonNouveau } from "./Nouveau.svelte";
// Écran de messagerie (conception du 9 décembre, §1) : liste des salons et salon ouvert, avec un compte.
export { default as Messagerie } from "./Messagerie.svelte";
import { salonOuvert } from "./ouvert.svelte";
/** Le salon affiché a été ouvert depuis la liste (verrou d'ouverture : couvert, à la différence d'un lien). */
export const salonDeLaListe = (): boolean => salonOuvert.id !== null;
