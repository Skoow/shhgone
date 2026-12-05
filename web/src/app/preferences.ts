// Préférences d'affichage gardées sur l'appareil (décisions du propriétaire du 6 décembre,
// campagne d'essais, n° 16 et n° 17) : exception écrite à la règle « aucun stockage navigateur »
// (source-rules.test.ts). Seul module du site qui lit ou écrit localStorage pour elles ; deux clés
// fixes, deux valeurs possibles chacune, rien d'autre :
//   - « shh-theme » : « light » ou « dark » (choix du bouton soleil et lune, avec ou sans compte ;
//     avec compte, en plus du coffre chiffré). Absente : le réglage de l'appareil.
//   - « shh-lang » : « fr » ou « en » (lien « English / Français », ou adresse « /en… »). Absente :
//     la langue du navigateur.
// Aucune donnée personnelle, aucun identifiant, rien n'est envoyé au serveur. Le script
// public/prefs.js lit les mêmes clés avant le premier affichage (pas d'éclair de thème) : garder les
// deux fichiers d'accord (prefs.test.ts).
import type { Lang } from "../i18n/format";
import type { Theme } from "./theme.svelte";

export const CLE_THEME = "shh-theme";
export const CLE_LANGUE = "shh-lang";

function stockage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // stockage bloqué (navigation privée stricte, réglage du navigateur)
  }
}

function lire(cle: string): string | null {
  try {
    return stockage()?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}

function ecrire(cle: string, v: string | null): void {
  try {
    const s = stockage();
    if (!s) return;
    if (v === null) s.removeItem(cle);
    else s.setItem(cle, v);
  } catch {
    // Quota, stockage bloqué : le choix vaut pour la page seulement.
  }
}

/** Thème choisi gardé sur l'appareil, ou null (suivre l'appareil). Toute autre valeur est ignorée. */
export function themeGarde(): Theme | null {
  const v = lire(CLE_THEME);
  return v === "light" || v === "dark" ? v : null;
}

/** Garde (ou retire, null) le thème choisi. */
export function garderTheme(t: Theme | null): void {
  ecrire(CLE_THEME, t === "light" || t === "dark" ? t : null);
}

/** Langue choisie gardée sur l'appareil, ou null (langue du navigateur). */
export function langueGardee(): Lang | null {
  const v = lire(CLE_LANGUE);
  return v === "fr" || v === "en" ? v : null;
}

/** Garde la langue choisie. */
export function garderLangue(l: Lang): void {
  ecrire(CLE_LANGUE, l === "en" ? "en" : "fr");
}
