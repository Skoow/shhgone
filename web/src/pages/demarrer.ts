// Démarrage commun des pages à contenu écrit au build : pages d'information (src/pages/main.ts)
// et accueil (src/accueil/main.ts). Le HTML arrive déjà rempli (en français) ; le script le
// remplace par la page vivante (même texte, ou la langue du navigateur). Les liens vers le compte
// chargent sa page (router.svelte.ts, setEntry).
import { mount, type Component } from "svelte";
import { idbDuNavigateur, sessionGardee } from "../account/persist";
import { accountFlag } from "../app/account-flag.svelte";
import { retirerDiese } from "../app/link";
import { setEntry } from "../app/router.svelte";
import { langReady } from "../i18n/i18n.svelte";
import { effacerAnciennesBases } from "../storage/anciennes-bases";
import { viderSaufAmbiance } from "../ui/ambiance";

export async function demarrer(page: Component, entree: "pages" | "accueil") {
  setEntry(entree);
  retirerDiese();
  effacerAnciennesBases();
  // Barre du haut : une session est-elle gardée sur cet appareil ? Lue LOCALEMENT (rien de
  // déchiffré, aucune requête, aucune base créée).
  const idb = idbDuNavigateur();
  if (idb) void sessionGardee(idb).then((v) => void (accountFlag.connected = v));
  await langReady;

  const target = document.getElementById("app");
  if (!target) throw new Error("#app introuvable");
  viderSaufAmbiance(target); // lumière d'ambiance gardée (ui/ambiance.ts)
  return mount(page, { target });
}
