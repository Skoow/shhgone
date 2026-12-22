// Pages du compte vues par App.svelte : seul point d'entrée du compte
// dans le site. Avec __COMPTES__ seulement ; sans lui (défaut, démo), le greffon shh-comptes
// (vite.config.ts) remplace ce module par pages.off.ts, et rien du compte n'est construit.
export { default as Connexion } from "./Connexion.svelte";
export { default as Inscription } from "./Inscription.svelte";
export { default as Recuperation } from "./Recuperation.svelte";
export { commanderOffre, connecteApresRestauration, ecouterAutresOnglets, lireDemande, rangerPassDansCompte, restaurer, seDeconnecter, verifierAuRetour } from "../../account/session.svelte";
export { default as Compte } from "./Compte.svelte";
/** État du compte (GET /api/account) : cadran des salons ouverts de la page Salons (D42-89). */
export { etatCompte } from "../../account/session.svelte";
import { account, offresDuCompte } from "../../account/session.svelte";
/** Session en cours d'ouverture (session gardée relue au démarrage) : attendre avant de conclure. */
export const ouvertureEnCours = (): boolean => account.etat === "verrouille";
/** Rappel des 6 mois de la clé de récupération dû (compte ouvert). */
export { rappelCle } from "../../account/session.svelte";
/** Session ouverte sur cet appareil (page Compte, onglets) ; lu dans un effet ou le gabarit. */
export const connecte = (): boolean => account.etat === "ouvert";
/** Pseudo du profil ouvert (menu du compte de la barre du haut), ou null. */
export const pseudoCompte = (): string | null => (account.etat === "ouvert" ? (account.profil?.pseudo ?? null) : null);
/** Photo du profil (menu du compte de la barre du haut, retour du 10 décembre). */
export const photoCompte = (): Uint8Array | null => (account.etat === "ouvert" ? (account.profil?.photo ?? null) : null);
/** Offre en cours sur cet appareil (lecture locale, aucune requête), pour le badge du menu du compte. */
export const offreCompte = async (): Promise<"free" | "plus" | "pro"> => (await offresDuCompte())[0]?.offre ?? "free";
/** Compte supprimé depuis cette page : l'écran de fin de la page Compte reste affiché sans session. */
export const supprime = (): boolean => account.supprime;
/** Coffre plus ancien que celui déjà vu ici (décision du propriétaire du 6 décembre, n° 12) : bloqué. */
export const coffreRecule = (): boolean => account.erreur === "coffre_recule";
/** Un nouvel appareil attend l'accord de celui-ci (D42-119) : dit sur toutes les pages. */
export const demandeAppareil = (): boolean => account.etat === "ouvert" && account.demande !== null && !account.demande.acceptee;
/** Session fermée par le serveur pendant la visite (COMPTE-7, 22) : dit sur toutes les pages. */
export const sessionFermee = (): boolean => account.sessionFermee && account.etat !== "ouvert";
/** Thème du compte (UI §3.4) : lu et écrit dans les réglages chiffrés du profil. */
export { ecrireTheme, themeDuCompte } from "../../account/session.svelte";
/** Verrou d'ouverture (décision du propriétaire du 16 décembre) : écran verrouillé et sa veille. */
export { default as Verrou } from "../Verrou.svelte";
export { veillerVerrou, verrouVisible } from "../../app/verrou.svelte";
