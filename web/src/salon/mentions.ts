// Suggestions de pseudonymes à la frappe de « @ » dans la saisie du salon (v3 §9 point 3 ;
// décision du propriétaire du 6 décembre, campagne d'essais, n° 25). Pur : la liste des
// participants vient du fil local (conversation.ts), rien n'est demandé au serveur.

/** « @ » en cours de frappe juste avant le curseur : sa position et ce qui suit, ou null. */
export function mentionEnCours(texte: string, curseur: number): { debut: number; prefixe: string } | null {
  const avant = texte.slice(0, curseur);
  const m = /(?<![\p{L}\p{M}\p{N}@._-])@([\p{L}\p{M}\p{N}_-]{0,32})$/u.exec(avant);
  return m ? { debut: m.index, prefixe: m[1]! } : null;
}

/** Forme de comparaison d'un début de pseudonyme : minuscules, sans accents (« Chlo » trouve « Chloé »). */
function plie(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("und");
}

/** Pseudonymes qui commencent par `prefixe` (sans accents ni casse), dans l'ordre donné, 6 au plus. */
export function suggestions<T extends { pseudo: string }>(prefixe: string, candidats: readonly T[]): T[] {
  const p = plie(prefixe);
  return candidats.filter((c) => plie(c.pseudo).startsWith(p)).slice(0, 6);
}

/** Remplace la mention en cours par « @pseudo » suivi d'une espace ; rend le texte et le curseur. */
export function inserer(texte: string, curseur: number, debut: number, pseudo: string): { texte: string; curseur: number } {
  const apres = texte.slice(curseur).replace(/^[\p{L}\p{M}\p{N}_-]*/u, "");
  const ajout = `@${pseudo} `;
  const suite = apres.startsWith(" ") ? apres.slice(1) : apres;
  return { texte: texte.slice(0, debut) + ajout + suite, curseur: debut + ajout.length };
}
