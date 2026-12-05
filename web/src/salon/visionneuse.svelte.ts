// Visionneuse des photos du salon (décision du propriétaire du 6 décembre, campagne d'essais,
// n° 26, constat SM-14) : quelle photo est ouverte, en mémoire seulement. L'accusé « Ouvert »
// n'est envoyé qu'à l'ouverture de la visionneuse (Visionneuse.svelte), plus à l'affichage de la
// vignette dans le fil. Rien d'autre n'est gardé ni envoyé.
import type { Bulle, Element } from "./conversation";

export const visionneuse = $state({ cle: null as string | null });

export function ouvrirVisionneuse(cle: string): void {
  visionneuse.cle = cle;
}

export function fermerVisionneuse(): void {
  visionneuse.cle = null;
}

/**
 * Photos que la visionneuse fait défiler, dans l'ordre du fil : messages-photos non retirés que
 * la page peut montrer (`montrable` : déjà affichée, ou à afficher sur demande).
 */
export function photosDu(elements: readonly Element[], montrable: (b: Bulle) => boolean): Bulle[] {
  return elements.filter((e): e is Bulle => e.k === "bulle" && !e.retire && e.piece?.sorte === "image" && montrable(e));
}
