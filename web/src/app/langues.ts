// La langue suit le navigateur (detectLang, D42-108), sauf sur les pages bilingues : l'accueil et
// les pages d'information ont une version anglaise écrite au build sous « /en » ; sur elles,
// l'adresse décide. Le serveur ne lit jamais Accept-Language (spec §36 S2) : un navigateur
// anglophone voit un lien « English version » (ui/EnglishLink.svelte). « /en/account/… »,
// adresses déjà publiées : la même page en anglais, « /en » retiré au chargement (enAppli).
// Aucune donnée dans l'adresse.
import type { Lang } from "../i18n/format";

/** Vrai au build de production et en développement (vite.config.ts) ; faux sous vitest. */
export const BILINGUE: boolean = typeof __BILINGUE__ === "boolean" && __BILINGUE__;

/** Chemins français des pages bilingues (sans la base). */
export const PAGES_BILINGUES: readonly string[] = ["/", "/security", "/privacy", "/terms", "/legal", "/report", "/verify", "/contact", "/status"];

/** Adresse d'une page bilingue dans une langue : « /security » → « /en/security », « / » → « /en ». */
export function cheminEn(lang: Lang, chemin: string): string {
  if (lang === "fr") return chemin;
  return chemin === "/" ? "/en" : "/en" + chemin;
}

/**
 * Langue et chemin français d'une adresse de page bilingue (sans la base) ; null pour toute autre
 * adresse. Le nom de fichier (« /security.html ») vaut l'adresse ; la version anglaise n'a que
 * des adresses sans « .html ».
 */
export function langueDuChemin(p: string): { lang: Lang; chemin: string } | null {
  if (p === "/en") return { lang: "en", chemin: "/" };
  if (p.startsWith("/en/")) {
    const c = p.slice(3);
    return c !== "/" && PAGES_BILINGUES.includes(c) ? { lang: "en", chemin: c } : null;
  }
  const c = p.endsWith(".html") ? p.slice(0, -5) : p;
  return PAGES_BILINGUES.includes(c) ? { lang: "fr", chemin: c } : null;
}

/**
 * « /en/account » → « /account » : chemin (sans la base) d'une page de
 * l'application demandée en anglais ; null pour une page bilingue (« /en/security »,
 * qui a sa propre version) et pour toute autre adresse.
 */
export function enAppli(p: string): string | null {
  if (!p.startsWith("/en/")) return null;
  const c = p.slice(3);
  if (c === "/" || PAGES_BILINGUES.includes(c) || c === "/en" || c.startsWith("/en/")) return null;
  return c;
}
