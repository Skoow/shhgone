// Langue choisie (décision du propriétaire du 6 décembre, campagne d'essais, n° 16) : le lien
// « English / Français » (ui/LangueLien.svelte), visible sur toutes les pages, et toute adresse
// « /en… » gardent le seul mot « fr » ou « en » sur l'appareil (app/preferences.ts) ; il vaut pour
// toute la visite, application comprise. Sans choix gardé : la langue du navigateur.
// « /en/send », « /en/s », « /en/account/… » (ENVOI-8, OUV-13, TRANS-10) : la même page que sans
// « /en », en anglais ; « /en » est retiré de l'adresse au chargement (enAppli).
//
// Pages bilingues (référencement et stabilité de l'affichage) : l'accueil et les pages
// d'information ont une version anglaise écrite au build sous « /en » (« /en », « /en/security »…),
// la version française gardant son adresse. Sur ces pages, l'adresse décide de la langue ; le
// serveur ne lit jamais Accept-Language (spécification §36 S2) : un navigateur anglophone voit un
// lien « English version » (ui/EnglishLink.svelte) vers la version anglaise. Ailleurs (envoi, partage,
// compte, salon), la langue suit le navigateur, sans adresse propre. Démo (GitHub Pages) : aucune
// version écrite, la langue suit le navigateur partout. Aucune donnée dans l'adresse.
import type { Lang } from "../i18n/format";

/** Vrai au build de production et en développement (vite.config.ts) ; faux dans la démo et sous vitest. */
export const BILINGUE: boolean = typeof __BILINGUE__ === "boolean" && __BILINGUE__;

/** Chemins français des pages bilingues (sans la base). */
export const PAGES_BILINGUES: readonly string[] = ["/", "/security", "/privacy", "/pricing", "/terms", "/legal", "/report", "/verify", "/contact", "/status"];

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
 * « /en/send » → « /send », « /en/s » → « /s » : chemin (sans la base) d'une page de
 * l'application ou du lien demandée en anglais ; null pour une page bilingue (« /en/security »,
 * qui a sa propre version) et pour toute autre adresse.
 */
export function enAppli(p: string): string | null {
  if (!p.startsWith("/en/")) return null;
  const c = p.slice(3);
  if (c === "/" || PAGES_BILINGUES.includes(c) || c === "/en" || c.startsWith("/en/")) return null;
  return c;
}
