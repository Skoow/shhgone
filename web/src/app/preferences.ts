// Préférences d'affichage gardées sur l'appareil (décision du propriétaire du 6 décembre,
// campagne d'essais, n° 17) : exception écrite à la règle « aucun stockage navigateur »
// (source-rules.test.ts). Seul module du site qui lit ou écrit localStorage pour elles ; une clé
// fixe, deux valeurs possibles, rien d'autre :
//   - « shh-theme » : « light » ou « dark » (choix du bouton soleil et lune, avec ou sans compte ;
//     avec compte, en plus du coffre chiffré). Absente : le réglage de l'appareil.
// Plus de langue gardée (D42-108, 8 décembre, revient sur la décision n° 16) : la langue suit le
// navigateur ; l'ancienne clé « shh-lang » est effacée au chargement (oublierLangue), pour
// qu'aucun appareil ne reste bloqué dans l'autre langue sans moyen d'en sortir.
// Aucune donnée personnelle, aucun identifiant, rien n'est envoyé au serveur. Le script
// public/prefs.js lit les mêmes clés avant le premier affichage (pas d'éclair de thème) : garder les
// deux fichiers d'accord (preferences.test.ts).
import type { Theme } from "./theme.svelte";

export const CLE_THEME = "shh-theme";
/** Ancienne clé de la langue choisie (décision n° 16, retirée le 8 décembre) : seulement effacée. */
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

/** Efface la langue gardée avant le 8 décembre (D42-108) : plus jamais lue ni écrite. */
export function oublierLangue(): void {
  if (lire(CLE_LANGUE) !== null) ecrire(CLE_LANGUE, null);
}
