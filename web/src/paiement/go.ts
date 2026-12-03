// D42-85 : Go affichés à partir des jetons (1 jeton = 100 Mio envoyés, 1 024 jetons = 100 Go),
// au dixième, dans la langue de la page (goDeJetons).
import { goDeJetons } from "../engine/pure";
import { getLang } from "../i18n/i18n.svelte";

export function texteGo(jetons: number): string {
  return new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 }).format(goDeJetons(jetons));
}
