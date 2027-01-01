// Préférences d'affichage gardées sur l'appareil : exception écrite à « aucun stockage navigateur »
// (source-rules.test.ts). Seul module qui les lit ou les écrit dans localStorage :
//   - « shh-theme » : « light » ou « dark » ; absente : le réglage de l'appareil.
// La langue n'est pas gardée (D42-108) : l'ancienne clé « shh-lang » est effacée au chargement
// (oublierLangue), pour qu'aucun appareil ne reste bloqué dans l'autre langue.
// Aucune donnée personnelle, rien n'est envoyé au serveur. public/prefs.js lit la même clé avant
// le premier affichage : garder les deux fichiers d'accord (preferences.test.ts).
import type { Theme } from "./theme.svelte";

export const CLE_THEME = "shh-theme";
/** Ancienne clé de la langue choisie : seulement effacée. */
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

/** Efface la langue gardée autrefois (D42-108) : jamais lue ni écrite. */
export function oublierLangue(): void {
  if (lire(CLE_LANGUE) !== null) ecrire(CLE_LANGUE, null);
}
