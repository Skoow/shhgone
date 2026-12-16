// Couleur d'un salon (13 décembre) : la même dans la liste et dans l'en-tête de la conversation ;
// six teintes franches de la palette des pseudos, sans les ocres et les olives.
const TEINTES_SALON = [0, 1, 2, 3, 4, 7] as const;

/** Indice de couleur (classe `c<n>`) d'un salon, d'après son identifiant local. */
export function teinteSalon(id: string | null): number {
  if (!id) return 0;
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TEINTES_SALON[h % TEINTES_SALON.length]!;
}

/** Initiale d'un salon (pastille de la liste et de l'en-tête) : première lettre du nom, en capitale. */
export function initiale(nom: string, lang: string): string {
  return [...nom.trim()][0]?.toLocaleUpperCase(lang) ?? "";
}
