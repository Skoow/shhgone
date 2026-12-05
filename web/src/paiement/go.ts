// D42-97 : Go affichés à partir des jetons (1 jeton = 10 Mio envoyés, 10 240 jetons = 100 Go),
// au centième, dans la langue de la page (goDeJetons).
import { goDeJetons } from "../engine/pure";
import { getLang } from "../i18n/i18n.svelte";

export function texteGo(jetons: number): string {
  return new Intl.NumberFormat(getLang(), { maximumFractionDigits: 2 }).format(goDeJetons(jetons));
}
