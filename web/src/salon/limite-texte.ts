// Compteur de la saisie du salon (CONV-4, campagne d'essais du 6 décembre) : la limite d'un
// message est double, 2 000 graphèmes ET 3 500 octets UTF-8 (moteur : engine/salon/src/texte.rs,
// TEXTE_GRAPHEMES et TEXTE_OCTETS ; spec salon v3 §4.2). Ce compteur n'est qu'une aide à
// l'écran : le moteur tranche à l'envoi (nettoyage, puis comptage). Pur, sans moteur.

export const TEXTE_GRAPHEMES = 2000;
export const TEXTE_OCTETS = 3500;
/** Le compteur apparaît à 80 % de l'une des deux limites. */
const SEUIL = 0.8;

const encodeur = new TextEncoder();
const segmenteur = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/** Graphèmes de `t`, comptés jusqu'à `max + 1` au plus (au-delà : trop long de toute façon). */
function graphemes(t: string, max: number): number {
  let n = 0;
  // Sans Intl.Segmenter : points de code (compte plus haut, le compteur apparaît plus tôt).
  const it: Iterator<unknown> = segmenteur ? segmenteur.segment(t)[Symbol.iterator]() : t[Symbol.iterator]();
  while (!it.next().done) if (++n > max) break;
  return n;
}

/**
 * Ce que dit le compteur : rien (null) sous 80 % des deux limites ; sinon le nombre de
 * caractères qu'on peut encore taper, estimé au poids moyen (octets par graphème) du texte déjà
 * là : un texte cyrillique ou chinois « coûte » plus qu'un texte latin. `trop` : déjà au-delà.
 */
export function resteTexte(t: string): { reste: number; trop: boolean } | null {
  const octets = encodeur.encode(t).length;
  // Un graphème fait au moins un octet : sous le seuil des graphèmes en octets, rien à compter.
  if (octets < TEXTE_GRAPHEMES * SEUIL) return null;
  const g = graphemes(t, TEXTE_GRAPHEMES);
  if (g < TEXTE_GRAPHEMES * SEUIL && octets < TEXTE_OCTETS * SEUIL) return null;
  if (g > TEXTE_GRAPHEMES || octets > TEXTE_OCTETS) return { reste: 0, trop: true };
  const parGrapheme = g > 0 ? octets / g : 1;
  const reste = Math.max(0, Math.min(TEXTE_GRAPHEMES - g, Math.floor((TEXTE_OCTETS - octets) / parGrapheme)));
  return { reste, trop: false };
}
