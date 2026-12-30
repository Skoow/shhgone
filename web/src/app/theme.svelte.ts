// Thème clair ou sombre (UI §3.4, demande du propriétaire du 4 décembre). Module de la coque : il
// n'importe rien du compte (source-rules.test.ts), comme account-flag.svelte.ts.
//
// - Par défaut : le réglage de l'appareil (prefers-color-scheme), appliqué par la CSS seule
//   (ui/tokens.css) dès le premier affichage, sans script : aucun éclair au chargement.
// - Choix explicite (bouton soleil et lune) : posé sur <html data-theme>.
//   Le seul mot « light » ou « dark » est gardé sur l'appareil (app/preferences.ts, décision du propriétaire
//   du 6 décembre, campagne d'essais, n° 17), lu avant le premier affichage par public/prefs.js sur toutes les
//   pages : le choix tient d'une page à l'autre, sans éclair au rechargement. Il ne va pas dans le compte :
//   l'app seule écrit le coffre de profil (D42-225).
// - Un choix égal au réglage de l'appareil n'est pas gardé (null) : deux appuis ramènent à
//   « suivre l'appareil », sans troisième état à expliquer.

import { garderTheme, themeGarde } from "./preferences";

export type Theme = "light" | "dark";

/** Couleur de la barre du navigateur (meta theme-color), égale à --bg de chaque thème. */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { dark: "#0B0F1C", light: "#F2F4F8" };

const REQUETE = "(prefers-color-scheme: light)";

function lireAppareil(): Theme {
  try {
    return globalThis.matchMedia?.(REQUETE).matches ? "light" : "dark";
  } catch {
    return "dark";
  }
}

class EtatTheme {
  /** Réglage de l'appareil, suivi en direct. */
  appareil = $state<Theme>(lireAppareil());
  /** Choix explicite, gardé sur l'appareil (app/preferences.ts), ou null (suivre l'appareil). */
  choix = $state<Theme | null>(themeGarde());
  get effectif(): Theme {
    return this.choix ?? this.appareil;
  }
}

export const theme = new EtatTheme();

/** Prochain choix au bouton : l'autre thème ; null s'il est celui de l'appareil. */
export function prochainChoix(effectif: Theme, appareil: Theme): Theme | null {
  const autre: Theme = effectif === "dark" ? "light" : "dark";
  return autre === appareil ? null : autre;
}

/** Bouton soleil et lune : bascule le thème affiché. */
export function basculerTheme(): void {
  theme.choix = prochainChoix(theme.effectif, theme.appareil);
  garderTheme(theme.choix);
}

/** Pose le choix sur <html> et la couleur de la barre du navigateur. */
export function appliquerTheme(choix: Theme | null, doc: Document = document): void {
  const html = doc.documentElement;
  if (choix) html.dataset.theme = choix;
  else delete html.dataset.theme;
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    // Attribut lu directement : la propriété `media` de HTMLMetaElement manque à des navigateurs
    // encore utilisés (et à happy-dom) ; sans elle, `m.media.includes` levait une erreur.
    const propre: Theme = (m.getAttribute("media") ?? "").includes("light") ? "light" : "dark";
    m.content = THEME_COLOR[choix ?? propre];
  }
}

let suivis = 0;
let arreter: (() => void) | null = null;

/**
 * Suit le réglage de l'appareil et applique le choix. Appelé par chaque coque montée (AppShell) :
 * une seule écoute, gardée tant qu'une coque est montée.
 */
export function suivreTheme(): () => void {
  if (suivis++ === 0) {
    const mq = globalThis.matchMedia?.(REQUETE);
    const change = () => (theme.appareil = mq?.matches ? "light" : "dark");
    change();
    mq?.addEventListener?.("change", change);
    const fin = $effect.root(() => {
      $effect(() => appliquerTheme(theme.choix));
    });
    arreter = () => {
      mq?.removeEventListener?.("change", change);
      fin();
    };
  }
  return () => {
    if (--suivis === 0) {
      arreter?.();
      arreter = null;
    }
  };
}
