// Thème clair ou sombre (UI §3.4, demande du propriétaire du 4 décembre). Module de la coque : il
// n'importe rien du compte (source-rules.test.ts), comme account-flag.svelte.ts.
//
// - Par défaut : le réglage de l'appareil (prefers-color-scheme), appliqué par la CSS seule
//   (ui/tokens.css) dès le premier affichage, sans script : aucun éclair au chargement.
// - Choix explicite (bouton soleil et lune) : posé sur <html data-theme>.
//   - Compte ouvert : gardé dans les réglages du coffre de profil, chiffré (account/vaults.ts,
//     `reglages.theme`) ; la session le lit par `theme.lireCompte` et l'écrit par `theme.ecrire`,
//     posés par App.svelte avec __COMPTES__.
//   - Avec ou sans compte : le seul mot « light » ou « dark » est aussi gardé sur l'appareil
//     (app/preferences.ts, décision du propriétaire du 6 décembre, campagne d'essais, n° 17), lu
//     avant le premier affichage par public/prefs.js sur toutes les pages (application, pages
//     d'information, « /s ») : le choix tient d'une page à l'autre, sans éclair au rechargement.
//   - Hors ligne (compte ouvert) : le choix s'applique tout de suite et l'écriture dans le coffre
//     est refaite au retour du réseau (TRANS-9).
// - Un choix égal au réglage de l'appareil n'est pas gardé (null) : deux appuis ramènent à
//   « suivre l'appareil », sans troisième état à expliquer.

import { garderTheme, themeGarde } from "./preferences";

export type Theme = "light" | "dark";

/** Couleur de la barre du navigateur (meta theme-color), égale à --bg de chaque thème. */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { dark: "#0B0D12", light: "#F5F6F8" };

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
  /** Choix gardé sur l'appareil (app/preferences.ts), en vigueur sans compte ouvert. */
  onglet = $state<Theme | null>(themeGarde());
  /** Choix en cours d'écriture dans le coffre (affiché tout de suite, annulé si l'écriture échoue). */
  attente = $state<Theme | null | undefined>(undefined);
  /**
   * Lecture du choix du compte : `undefined` sans compte ouvert, `null` (suivre l'appareil) ou un
   * thème. Fonction réactive posée par App.svelte (elle lit l'état du compte).
   */
  lireCompte = $state.raw<null | (() => Theme | null | undefined)>(null);
  /** Écriture dans les réglages chiffrés du compte, posée par App.svelte. */
  ecrire = $state.raw<null | ((t: Theme | null) => Promise<void>)>(null);

  /** Choix explicite en vigueur, ou null (suivre l'appareil). */
  get choix(): Theme | null {
    if (this.attente !== undefined) return this.attente;
    const c = this.lireCompte?.();
    return c !== undefined ? c : this.onglet;
  }
  get effectif(): Theme {
    return this.choix ?? this.appareil;
  }
  get compteOuvert(): boolean {
    return this.lireCompte?.() !== undefined;
  }
}

export const theme = new EtatTheme();

/** Prochain choix au bouton : l'autre thème ; null s'il est celui de l'appareil. */
export function prochainChoix(effectif: Theme, appareil: Theme): Theme | null {
  const autre: Theme = effectif === "dark" ? "light" : "dark";
  return autre === appareil ? null : autre;
}

/** Bouton soleil et lune : bascule le thème affiché. */
export async function basculerTheme(): Promise<void> {
  const v = prochainChoix(theme.effectif, theme.appareil);
  // Gardé sur l'appareil dans tous les cas (n° 17) : il vaut sur toutes les pages, et au
  // rechargement avant que le coffre soit relu.
  theme.onglet = v;
  garderTheme(v);
  const ecrire = theme.ecrire;
  if (!theme.compteOuvert || !ecrire) return;
  theme.attente = v;
  await ecrireCompte(ecrire, v);
}

/**
 * Écriture du choix dans le coffre du compte. Échec (hors ligne, TRANS-9) : le choix reste affiché
 * (attente) et l'écriture est refaite au retour du réseau, une fois ; un nouveau choix la remplace.
 */
async function ecrireCompte(ecrire: (t: Theme | null) => Promise<void>, v: Theme | null): Promise<void> {
  try {
    await ecrire(v);
    if (theme.attente === v) theme.attente = undefined;
  } catch {
    if (theme.attente !== v || typeof window === "undefined") {
      if (theme.attente === v) theme.attente = undefined;
      return;
    }
    window.addEventListener(
      "online",
      () => {
        if (theme.attente === v && theme.ecrire) void ecrireCompte(theme.ecrire, v);
      },
      { once: true },
    );
  }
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
      $effect(() => {
        appliquerTheme(theme.choix);
        // Compte ouvert : la copie sur l'appareil suit le choix du coffre (autre appareil).
        if (theme.compteOuvert && theme.attente === undefined) garderTheme(theme.choix);
      });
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
