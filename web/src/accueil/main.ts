// Point d'entrée de l'accueil (« / », « /en ») : la coque et l'accueil seulement, ni composeur,
// ni moteur, ni texte des pages d'information.
import { demarrer } from "../pages/demarrer";
import AccueilApp from "./AccueilApp.svelte";

export default await demarrer(AccueilApp, "accueil");
