// Formats d'affichage (UI §10). Durées arrondies vers le haut : jamais « 0 » avant l'échéance.
export type Lang = "fr" | "en";

// Espaces insécables produites par les formateurs eux-mêmes : les écrans n'ont pas à poser de CSS.
// FR : espace fine insécable U+202F ; EN : espace insécable U+00A0.
const sp = (lang: Lang) => (lang === "fr" ? "\u202f" : "\u00a0");

export function plural(lang: Lang, n: number): "one" | "other" {
  return new Intl.PluralRules(lang).select(n) === "one" ? "one" : "other";
}

export function formatDuration(seconds: number, lang: Lang): string {
  const less = lang === "fr" ? "moins d'une minute" : "less than a minute";
  if (!Number.isFinite(seconds) || seconds <= 0) return less;
  const sec = Math.ceil(seconds);
  if (sec < 60) return `${sec}${sp(lang)}s`;
  const totalMin = Math.ceil(sec / 60);
  if (totalMin < 60) return `${totalMin}${sp(lang)}min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (lang === "fr") {
    const x = sp(lang);
    return m === 0 ? `${h}${x}h` : `${h}${x}h${x}${String(m).padStart(2, "0")}`;
  }
  return m === 0 ? `${h}h` : `${h}h${sp(lang)}${m}m`;
}

/** Heure seule (dernière lecture d'un état) : « 9 h 41 » ; « 9:41 AM ». */
export function formatClock(epochMs: number, lang: Lang): string {
  const d = new Date(epochMs);
  if (lang === "fr") return `${d.getHours()}${sp(lang)}h${sp(lang)}${String(d.getMinutes()).padStart(2, "0")}`;
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(d);
}

/**
 * Date et heure, format unique du site : « 5 nov. à 21 h 14 » ; « Nov 5 at 9:14 PM ». Insécable entre le jour et le mois.
 */
export function formatDayTime(epochMs: number, lang: Lang): string {
  return `${formatDay(epochMs, lang)} ${lang === "fr" ? "à" : "at"} ${formatClock(epochMs, lang)}`;
}

/** Jour seul : « 5 nov. » ; « Nov 5 ». */
function formatDay(epochMs: number, lang: Lang): string {
  const d = new Date(epochMs);
  if (lang === "fr") return `${d.getDate() === 1 ? "1er" : d.getDate()} ${new Intl.DateTimeFormat("fr", { month: "short" }).format(d)}`;
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(d);
}
