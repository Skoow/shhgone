// Heure de fin d'un salon pour les phrases « s'efface {heure} » (campagne d'essais du 6 décembre,
// SALON-ACCES-23) : « demain à 9 h 45 » quand la fin tombe le lendemain (lu vite, « à 9 h 45 » dit à
// 9 h 59 semblait déjà passé), la date complète au-delà. Heure de l'appareil, comme « Mes salons ».
// Pur.
import { formatClock, formatDayTime, type Lang } from "../i18n/format";

/** Jour local (minuit) de `ms`. */
function jour(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * « à 9 h 45 », « demain à 9 h 45 » ou « le 6 déc. à 9 h 45 » ; en : « at 9:45 AM »,
 * « tomorrow at 9:45 AM », « on Dec 6 at 9:45 AM ».
 */
export function heureDeFin(finMs: number, maintenantMs: number, lang: Lang): string {
  const ecart = Math.round((jour(finMs) - jour(maintenantMs)) / 86_400_000);
  const fr = lang === "fr";
  if (ecart <= 0) return (fr ? "à " : "at ") + formatClock(finMs, lang);
  if (ecart === 1) return (fr ? "demain à " : "tomorrow at ") + formatClock(finMs, lang);
  return (fr ? "le " : "on ") + formatDayTime(finMs, lang);
}
