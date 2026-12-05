// Textes qui parlent de la taille des partages, liés au réglage CREATION_SANS_BOURRAGE (décision
// du propriétaire du 6 décembre, campagne d'essais, n° 32 ; TEXTES-2) : tant que la création
// bourre jusqu'au palier (temps 1), ils disent « taille arrondie » ; au temps 2 (sans bourrage),
// leur variante « .sans » dit « à 64 Ko près ». Les deux versions ne sont jamais publiées
// ensemble : changer le réglage change les textes.
import { CREATION_SANS_BOURRAGE } from "../engine/pure";

/** Clés qui ont une variante « .sans » (fr.ts et en.ts ; test : bourrage.test.ts). */
export const CLES_TAILLE = ["seal.padding", "demo.s4.d", "home.sees.keep.2"] as const;

/** La clé à afficher pour l'état du réglage (`sans` : pour les essais). */
export function cleTaille<K extends string>(k: K, sans: boolean = CREATION_SANS_BOURRAGE): K {
  return (sans && (CLES_TAILLE as readonly string[]).includes(k) ? `${k}.sans` : k) as K;
}
