// Ce que la page Compte dit après un geste : posé en haut, au milieu, rien ne bouge (Compte.svelte).
import { announce } from "../../ui/announce";

const DUREE_MS = 8000;
class Message {
  texte = $state("");
  echec = $state(false);
}
export const message = new Message();
let minuteur: ReturnType<typeof setTimeout> | undefined;

/** Un échec reste affiché jusqu'au geste suivant. */
export function dire(texte: string, echec = false): void {
  clearTimeout(minuteur);
  message.texte = texte;
  message.echec = echec;
  if (texte) announce(texte);
  if (texte && !echec) minuteur = setTimeout(() => (message.texte = ""), DUREE_MS);
}
