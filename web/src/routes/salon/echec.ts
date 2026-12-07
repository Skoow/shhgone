// Raison d'un envoi refusé, dite sous la bulle (Conversation.svelte). « plein » (`0x0C`) : le
// serveur n'a plus de place (disque, ou trames en mémoire de tous les salons ; plus de plafond
// de trames par salon depuis le 7 décembre) ; le texte dit les issues (attendre, renouveler le
// salon). « debit » : limite générale des requêtes de la connexion (429 « rate »).
import { t } from "../../i18n/i18n.svelte";
import { formatBytes, formatDuration, type Lang } from "../../i18n/format";

/** Budget des fichiers d'un salon (salon/pieces.ts, BUDGET_SALON), repris ici sans charger le module. */
export function texteEchec(code: string, lang: Lang, budgetSalon: number): string {
  if (code === "trop_grand") return t("salon.room.toolong.json");
  if (code.startsWith("limite:")) return t("salon.piece.err.limite", { duree: formatDuration(Number(code.slice(7)), lang) });
  if (code.startsWith("debit:")) return t("err.rate", { duration: formatDuration(Number(code.slice(6)), lang) });
  // Volume du jour de la connexion (SM-5), place restante du salon pour les fichiers (SM-12 ;
  // messages et vocaux sans limite, décision du propriétaire du 6 décembre), serveur plein.
  if (code === "quota") return t("salon.piece.err.quota");
  if (code.startsWith("budget:")) return t("salon.piece.err.budget.reste", { reste: formatBytes(Number(code.slice(7)), lang), total: formatBytes(budgetSalon, lang) });
  if (code === "budget") return t("salon.piece.err.budget", { total: formatBytes(budgetSalon, lang) });
  // Budget de fichiers du compte créateur, pour tous ses salons (décision du
  // propriétaire du 6 décembre) : le serveur ne donne aucun chiffre.
  if (code === "budget_compte") return t("salon.piece.err.budget_compte");
  if (code === "full") return t("salon.piece.err.full");
  if (code === "vocal_trop_long" || code === "trop_gros" || code === "chiffrement_echec") return t(`salon.piece.err.${code}`);
  if (code === "plein") return t("salon.room.full");
  return t("salon.room.tick.echec");
}
