import { DUREES } from "../../salon/creation";

const HEURE_MS = 3_600_000;

/**
 * Part du temps de vie d'un salon qui reste (anneau autour de sa pastille, 13 décembre), entre 0 et 1.
 * La durée totale est la plus petite durée de création qui couvre « échéance − entrée sur cet
 * appareil » : exacte pour le créateur, au plus près pour un invité (seul l'appareil la calcule).
 */
export function partRestante(creeLe: number, echeance: number, maintenant: number): number {
  const vecu = echeance - creeLe;
  if (!(vecu > 0)) return 0;
  const total = DUREES.map((h) => h * HEURE_MS).find((d) => d >= vecu) ?? vecu;
  return Math.min(1, Math.max(0, (echeance - maintenant) / total));
}

/** Couleur de l'anneau, comme le fil de temps des bulles : vert, puis orange, puis rouge. */
export const teinteTemps = (part: number): "ok" | "bientot" | "fin" => (part > 0.4 ? "ok" : part > 0.15 ? "bientot" : "fin");
