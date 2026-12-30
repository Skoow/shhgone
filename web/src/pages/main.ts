// Point d'entrée des pages d'information (pages séparées) : ni moteur, ni compte.
import { demarrer } from "./demarrer";
import PagesApp from "./PagesApp.svelte";

export default await demarrer(PagesApp, "pages");
