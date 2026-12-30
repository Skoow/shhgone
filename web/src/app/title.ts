// Titre de l'onglet : « écran · Shhgone », dans la langue de la page. Seulement des
// textes fixes de l'interface : jamais une clé, un lien ni un pseudo
// (le titre part dans l'historique, les onglets synchronisés et les captures).
import { t } from "../i18n/i18n.svelte";
import type { Route } from "./router.svelte";

export type TitleScreen = Route["name"] | "unsupported";
const BRAND = "Shhgone";

export function routeTitle(screen: TitleScreen): string {
  // Accueil (titre) : le nom d'abord, puis la promesse.
  if (screen === "home") return `${BRAND} · ${t("title.home")}`;
  return `${t(`title.${screen}`)} · ${BRAND}`;
}

// Une page d'état montrée à l'intérieur d'un écran garde le titre de
// l'onglet tant qu'elle est là, quel que soit l'ordre des effets ; à son départ, le titre de
// l'écran revient.
let screenNow: TitleScreen | null = null;
let claimed: TitleScreen | null = null;

/** Écrit le titre de l'écran. */
export function setScreenTitle(screen: TitleScreen): void {
  screenNow = screen;
  document.title = routeTitle(claimed ?? screen);
}

/** Page d'état : prend le titre jusqu'à l'appel de la fonction rendue. */
export function claimScreenTitle(screen: TitleScreen): () => void {
  claimed = screen;
  document.title = routeTitle(screen);
  return () => {
    if (claimed !== screen) return;
    claimed = null;
    if (screenNow !== null) document.title = routeTitle(screenNow);
  };
}
