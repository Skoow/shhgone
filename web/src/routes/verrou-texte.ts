// Message d'un essai de code refusé (D42-88) : écran de déverrouillage et réglage du verrou.
import { formatDuration } from "../i18n/format";
import { getLang, t } from "../i18n/i18n.svelte";
import { verrou, type Ouverture } from "../salon/verrou.svelte";
import { ESSAIS_LIBRES } from "../storage/verrou";

/** Décompte de l'attente en cours (TRANS-1) : recalculé chaque seconde par l'écran. */
export function texteAttente(ms: number): string {
  return t("verrou.attente", { d: formatDuration(Math.ceil(ms / 1000), getLang()) });
}

export function texteEchec(r: Ouverture, now = Date.now()): string {
  if (r === "stockage") return t("verrou.stockage");
  // L'attente elle-même est dite par l'écran à partir de `verrou.attenteJusqua` (texteAttente).
  if (r === "attente" || verrou.attenteJusqua > now) return "";
  const reste = ESSAIS_LIBRES - verrou.echecs;
  return reste > 0 ? t("verrou.mauvais.reste", { n: reste }) : t("verrou.mauvais");
}

/**
 * Saisie d'un code (D42-105) : seulement les chiffres ASCII, `n` au plus. Appliqué à chaque
 * frappe plutôt qu'un `maxlength`, qui couperait un code collé avec des espaces (« 123 456 »).
 */
export const garderChiffres = (s: string, n: number): string => s.replace(/\D/g, "").slice(0, n);
