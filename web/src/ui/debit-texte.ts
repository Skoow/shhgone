// Texte du refus de la limite générale des requêtes (429 « rate », décision du propriétaire du
// 7 décembre 2026), le même partout où il peut arriver : ce qui bloque (trop de requêtes depuis
// la connexion) et quand ça repart.
import { attenteDebitS } from "../debit";
import { formatDuration } from "../i18n/format";
import { getLang, t } from "../i18n/i18n.svelte";

/** « Trop de requêtes depuis votre connexion. Réessayez dans {duration}. » ; sans délai : l'échéance notée (debit.ts). */
export function texteDebit(retryS?: number): string {
  return t("err.rate", { duration: formatDuration(retryS !== undefined && retryS > 0 ? retryS : attenteDebitS(), getLang()) });
}
