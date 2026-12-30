// Pages du compte vues par App.svelte : seul point d'entrée du compte dans l'application.
import { account } from "../../account/session.svelte";
export { default as Compte } from "./Compte.svelte";
export { default as Connexion } from "./Connexion.svelte";
export { default as Recuperation } from "./Recuperation.svelte";
export { ecouterAutresOnglets, ecrireTheme, lireDemande, rappelCle, restaurer, seDeconnecter, themeDuCompte, verifierAuRetour } from "../../account/session.svelte";
/** Session ouverte sur cet appareil (page Compte, menu) ; lu dans un effet ou le gabarit. */
export const connecte = (): boolean => account.etat === "ouvert";
/** Pseudo du profil ouvert (menu du compte de la barre du haut), ou null. */
export const pseudoCompte = (): string | null => (account.etat === "ouvert" ? (account.profil?.pseudo ?? null) : null);
/** Photo du profil (menu du compte de la barre du haut, retour du 10 décembre). */
export const photoCompte = (): Uint8Array | null => (account.etat === "ouvert" ? (account.profil?.photo ?? null) : null);
/** Compte supprimé depuis cette page : l'écran de fin de la page Compte reste affiché sans session. */
export const supprime = (): boolean => account.supprime;
/** Coffre plus ancien que celui déjà vu ici (décision du propriétaire du 6 décembre, n° 12) : bloqué. */
export const coffreRecule = (): boolean => account.erreur === "coffre_recule";
/** Un nouvel appareil attend l'accord de celui-ci (D42-119) : dit sur toutes les pages. */
export const demandeAppareil = (): boolean => account.etat === "ouvert" && account.demande !== null && !account.demande.acceptee;
/** Session fermée par le serveur pendant la visite (COMPTE-7, 22) : dit sur toutes les pages. */
export const sessionFermee = (): boolean => account.sessionFermee && account.etat !== "ouvert";
