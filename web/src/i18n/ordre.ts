// Ordre alphabétique des menus et listes de liens (décision du propriétaire du 9 décembre) : dans
// la langue affichée, accents et majuscules ignorés (Intl.Collator, sensibilité « base »). Pas
// pour les étapes, formulaires et tableaux dont l'ordre a un sens. Les apps (D42-20) rangent de
// même avec le classement de la langue du système.

const cache = new Map<string, Intl.Collator>();

/** Copie de `liste` rangée par ordre alphabétique de `libelle`, dans la langue `lang`. */
export function parOrdreAlpha<T>(liste: readonly T[], libelle: (x: T) => string, lang: string): T[] {
  let c = cache.get(lang);
  if (!c) {
    c = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
    cache.set(lang, c);
  }
  const col = c;
  return [...liste].sort((a, b) => col.compare(libelle(a), libelle(b)));
}
