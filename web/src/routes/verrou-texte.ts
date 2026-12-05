// Message d'un essai de code refusé (D42-88) : écran de déverrouillage et réglage du verrou.
import { formatDuration } from "../i18n/format";
import { getLang, t } from "../i18n/i18n.svelte";
import { verrou, type Ouverture } from "../salon/verrou.svelte";
import { ESSAIS_LIBRES } from "../storage/verrou";

export function texteEchec(r: Ouverture, now = Date.now()): string {
  if (r === "stockage") return t("verrou.stockage");
  if (r === "attente" || verrou.attenteJusqua > now) return t("verrou.attente", { d: formatDuration((verrou.attenteJusqua - now) / 1000, getLang()) });
  const reste = ESSAIS_LIBRES - verrou.echecs;
  return reste > 0 ? t("verrou.mauvais.reste", { n: reste }) : t("verrou.mauvais");
}

/**
 * Saisie d'un code (D42-105) : seulement les chiffres ASCII, `n` au plus. Appliqué à chaque
 * frappe plutôt qu'un `maxlength`, qui couperait un code collé avec des espaces (« 123 456 »).
 */
export const garderChiffres = (s: string, n: number): string => s.replace(/\D/g, "").slice(0, n);
