import { mount } from "svelte";
import App from "./App.svelte";
import { retirerDiese } from "./app/link";
import { langReady } from "./i18n/i18n.svelte";
import { effacerAnciennesBases } from "./storage/anciennes-bases";
import { viderSaufAmbiance } from "./ui/ambiance";

// Avant tout le reste : un ancien lien de partage porte sa clé après « # ».
retirerDiese();
effacerAnciennesBases();

// Langue du navigateur : le dictionnaire anglais est lu avant l'affichage (production).
await langReady;

const target = document.getElementById("app");
if (!target) throw new Error("#app introuvable");
// Squelette (app.html, U13) écrit au build : remplacé par l'application vivante.
viderSaufAmbiance(target); // lumière d'ambiance gardée (ui/ambiance.ts)
target.removeAttribute("data-squelette");

export default mount(App, { target });
