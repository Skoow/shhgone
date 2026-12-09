// Fichiers téléchargés sur CET appareil, pour la coche de « Fichiers » (demande du 9 décembre, M) :
// en mémoire de la page seulement (jamais écrit, jamais envoyé), un ensemble par conversation
// (une nouvelle conversation, après une sortie ou un renouvellement, repart de zéro).
import { SvelteSet } from "svelte/reactivity";

const parConversation = new WeakMap<object, SvelteSet<string>>();

/** L'ensemble des pièces (clé de bulle) téléchargées ici pour cette conversation. */
export function telechargesIci(conversation: object): SvelteSet<string> {
  let e = parConversation.get(conversation);
  if (!e) {
    e = new SvelteSet<string>();
    parConversation.set(conversation, e);
  }
  return e;
}
