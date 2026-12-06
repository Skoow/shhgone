// Raison d'un envoi refusé, dite sous la bulle (Conversation.svelte). « plein » (`0x0C`) : le
// salon a atteint son plafond de trames vivantes (100 000, décision du propriétaire du
// 6 décembre : une trame effacée rend sa place), ou le serveur n'a plus de place ; le serveur ne
// dit pas lequel, le texte couvre les deux et dit les issues (attendre, renouveler le salon).
import { t } from "../../i18n/i18n.svelte";
import { formatBytes, formatDuration, type Lang } from "../../i18n/format";

/** Budget des pièces d'un salon (salon/pieces.ts, BUDGET_SALON), repris ici sans charger le module. */
export function texteEchec(code: string, lang: Lang, budgetSalon: number): string {
  if (code === "trop_grand") return t("salon.room.toolong.json");
  if (code.startsWith("limite:")) return t("salon.piece.err.limite", { duree: formatDuration(Number(code.slice(7)), lang) });
  // Volume du jour de la connexion (SM-5), place restante du salon (SM-12 ; fichiers et vocaux,
  // décision du propriétaire du 6 décembre : le même texte vaut pour un vocal), serveur plein.
  if (code === "quota") return t("salon.piece.err.quota");
  if (code.startsWith("budget:")) return t("salon.piece.err.budget.reste", { reste: formatBytes(Number(code.slice(7)), lang), total: formatBytes(budgetSalon, lang) });
  if (code === "budget") return t("salon.piece.err.budget", { total: formatBytes(budgetSalon, lang) });
  // Budget de pièces et de vocaux du compte créateur, pour tous ses salons (décision du
  // propriétaire du 6 décembre) : le serveur ne donne aucun chiffre.
  if (code === "budget_compte") return t("salon.piece.err.budget_compte");
  if (code === "full") return t("salon.piece.err.full");
  if (code === "vocal_trop_long" || code === "trop_gros" || code === "chiffrement_echec") return t(`salon.piece.err.${code}`);
  if (code === "plein") return t("salon.room.full");
  return t("salon.room.tick.echec");
}
