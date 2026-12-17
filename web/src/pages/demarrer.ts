// Démarrage commun des pages à contenu écrit au build : pages d'information (src/pages/main.ts)
// et accueil (src/accueil/main.ts). Le HTML arrive déjà rempli (en français) ; le script le
// remplace par la page vivante (même texte, ou la langue du navigateur). Les liens vers
// l'application (envoi, partages) chargent sa page (router.svelte.ts, setEntry).
import { mount, type Component } from "svelte";
import { idbDuNavigateur, sessionGardee } from "../account/persist";
import { accountFlag } from "../app/account-flag.svelte";
import { getDemo } from "../app/demo-hooks";
import { moveToLinkPage, setEntry } from "../app/router.svelte";
import { effacerAncienHistorique } from "../storage/ancien-historique";
import { langReady } from "../i18n/i18n.svelte";
import { viderSaufAmbiance } from "../ui/ambiance";
import { oublierLienConfie, watchOpenGrant } from "../session/open-grant";

export async function demarrer(page: Component, entree: "pages" | "accueil") {
  setEntry(entree);
  // Lien confié à l'onglet pour « /s » (PG-21) et resté là (page « /s » jamais chargée) : effacé.
  oublierLienConfie();
  // Ouverture déverrouillée rechargée sous « / » (adresse montrée) : la page « /s » la rouvre.
  if (entree === "accueil" && moveToLinkPage(location)) return;
  // Entrée de l'onglet (shh.og, avec K_lien) : effacée après 30 min sans activité, ici aussi.
  watchOpenGrant(window);
  // Bases retirées (historique des liens, spec §33 ; historique des téléchargements, D42-33) :
  // supprimées, sans erreur.
  void effacerAncienHistorique();
  // Démo GitHub Pages (UI §14.3) : même installation que l'application (bandeau ; titres du site, sans « Démo · »).
  if (import.meta.env.MODE === "demo") await (await import("../demo/install")).installDemo(window);
  // Barre du haut : une session est-elle gardée sur cet appareil ? Lue LOCALEMENT comme la page
  // « /s » (rien de déchiffré, aucune requête, aucune base créée). Sans __COMPTES__, la branche
  // disparaît du build.
  if (__COMPTES__) {
    const idb = getDemo() ? null : idbDuNavigateur();
    if (idb) void sessionGardee(idb).then((v) => void (accountFlag.connected = v));
  }
  await langReady;

  const target = document.getElementById("app");
  if (!target) throw new Error("#app introuvable");
  viderSaufAmbiance(target); // lumière d'ambiance gardée (ui/ambiance.ts)
  return mount(page, { target });
}
