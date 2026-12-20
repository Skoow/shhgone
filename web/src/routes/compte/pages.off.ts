// Remplaçant de pages.ts sans __COMPTES__ (greffon shh-comptes de vite.config.ts) : aucune page,
// aucun import. App.svelte ne les montre jamais sans le drapeau (match() ne rend pas ces routes).
import type { Component } from "svelte";

const absente = (() => {
  throw new Error("compte_absent");
}) as unknown as Component;
export const Connexion = absente;
export const Inscription = absente;
export const Recuperation = absente;
export const restaurer = async (): Promise<void> => undefined;
export const ecouterAutresOnglets = (): (() => void) => () => undefined;
export const verifierAuRetour = async (): Promise<void> => undefined;
export const lireDemande = async (): Promise<void> => undefined;
export const demandeAppareil = (): boolean => false;
export const seDeconnecter = async (): Promise<void> => undefined;
export const Compte = absente;
export const etatCompte = async (): Promise<never> => {
  throw new Error("compte_absent");
};
export const connecte = (): boolean => false;
export const pseudoCompte = (): string | null => null;
export const photoCompte = (): Uint8Array | null => null;
export const offreCompte = async (): Promise<"free" | "plus" | "pro"> => "free";
export const ouvertureEnCours = (): boolean => false;
export const rangerPassDansCompte = async (): Promise<boolean> => false;
export const commanderOffre = async (): Promise<{ erreur: "compte" }> => ({ erreur: "compte" });
export const connecteApresRestauration = async (): Promise<boolean> => false;
export const supprime = (): boolean => false;
export const rappelCle = (): boolean => false;
export const coffreRecule = (): boolean => false;
export const sessionFermee = (): boolean => false;
export const themeDuCompte = (): undefined => undefined;
export const ecrireTheme = async (): Promise<void> => undefined;
export const Verrou = absente;
export const veillerVerrou = (): (() => void) => () => undefined;
export const verrouVisible = (): boolean => false;
