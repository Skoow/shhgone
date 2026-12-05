// Thème clair ou sombre (UI §3.4, demande du propriétaire du 4 décembre). Module de la coque : il
// n'importe rien du compte (source-rules.test.ts), comme account-flag.svelte.ts.
//
// - Par défaut : le réglage de l'appareil (prefers-color-scheme), appliqué par la CSS seule
//   (ui/tokens.css) dès le premier affichage, sans script : aucun éclair au chargement.
// - Choix explicite (bouton soleil et lune) : posé sur <html data-theme>.
//   - Compte ouvert : gardé dans les réglages du coffre de profil, chiffré (account/vaults.ts,
//     `reglages.theme`) ; la session le lit par `theme.lireCompte` et l'écrit par `theme.ecrire`,
//     posés par App.svelte avec __COMPTES__.
//   - Sans compte : en mémoire de l'onglet seulement (rien dans localStorage ni sessionStorage :
//     ready.spec.ts) ; perdu au rechargement, l'appareil reprend la main.
// - Un choix égal au réglage de l'appareil n'est pas gardé (null) : deux appuis ramènent à
//   « suivre l'appareil », sans troisième état à expliquer.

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
  /** Choix de l'onglet sans compte (mémoire seulement). */
  onglet = $state<Theme | null>(null);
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
  const ecrire = theme.ecrire;
  if (!theme.compteOuvert || !ecrire) {
    theme.onglet = v;
    return;
  }
  theme.attente = v;
  try {
    await ecrire(v);
  } catch {
    // Écriture refusée (réseau, session échue) : le thème du compte reste celui d'avant.
  } finally {
    if (theme.attente === v) theme.attente = undefined;
  }
}

/** Pose le choix sur <html> et la couleur de la barre du navigateur. */
export function appliquerTheme(choix: Theme | null, doc: Document = document): void {
  const html = doc.documentElement;
  if (choix) html.dataset.theme = choix;
  else delete html.dataset.theme;
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const propre: Theme = m.media.includes("light") ? "light" : "dark";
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
