// Point d'entrée de la page « /s » (s.html) : ouverture
// et gestion d'un partage, seules. Ni accueil, ni composeur, ni nettoyage, ni enregistreur : le
// destinataire ne charge que ce qui sert à ouvrir. Les liens vers le reste du site chargent leur
// page (router.svelte.ts, setEntry).
import { mount } from "svelte";
import { idbDuNavigateur, sessionGardee } from "../account/persist";
import { getDemo } from "../app/demo-hooks";
import { setEntry } from "../app/router.svelte";
import { modePageDuLien } from "../storage/partages.svelte";
import { effacerAncienHistorique } from "../storage/ancien-historique";
import { pageReturns } from "../storage/returns";
import { langReady } from "../i18n/i18n.svelte";
import OpenApp from "./OpenApp.svelte";

setEntry("s");
// Démo GitHub Pages (UI §14.3) : même installation que l'application (bandeau ; titres du site, sans « Démo · »).
if (import.meta.env.MODE === "demo") await (await import("../demo/install")).installDemo(window);

// Retours gardés (D42-22) : entrées échues retirées au démarrage, sans rien créer.
void pageReturns().sweep();
// Bases retirées (historique des liens, spec §33 ; historique des téléchargements, D42-33) :
// supprimées, sans erreur.
void effacerAncienHistorique();

// « Partages », onglet « Reçus » (D42-75) : un partage ouvert ici n'est gardé qu'avec un compte
// connecté sur cet appareil, lu LOCALEMENT (aucune requête du compte depuis cette page).
// Fonction choisie à la construction : sans __COMPTES__, la branche du compte disparaît du build
// avec le module du compte (scripts/check-dist.mjs).
void modePageDuLien(
  __COMPTES__
    ? async () => {
        if (getDemo()) return false;
        const idb = idbDuNavigateur();
        return idb ? sessionGardee(idb) : false;
      }
    : async () => false,
);

await langReady;

const target = document.getElementById("app");
if (!target) throw new Error("#app introuvable");

export default mount(OpenApp, { target });
