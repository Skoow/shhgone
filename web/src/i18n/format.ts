// Formats d'affichage (UI §10). Arrondis toujours vers le haut pour les durées : jamais « 0 »
// avant l'échéance. Tailles en base 1024 (Ko, Mo, Go) : un « Mo » vaut 1 048 576 octets ici.
export type Lang = "fr" | "en";

// Espaces insécables produites par les formateurs eux-mêmes : les écrans n'ont pas à poser de CSS.
// FR : espace fine insécable U+202F ; EN : espace insécable U+00A0.
const sp = (lang: Lang) => (lang === "fr" ? "\u202f" : "\u00a0");

export function plural(lang: Lang, n: number): "one" | "other" {
  return new Intl.PluralRules(lang).select(n) === "one" ? "one" : "other";
}

export type DurationOpts = {
  /** Sous une minute : « moins d'une minute » au lieu des secondes (annonces, textes longs). */
  coarse?: boolean;
  /** Sous 5 min, à la seconde (« 4 min 05 s »), UI §11 ; à partir de 5 min, format inchangé. */
  precise?: boolean;
  /** À partir de 48 h, en jours et heures (« 6 j 23 h », « 6d 23h ») : salons de 3 ou 7 jours
   *  (décision du propriétaire du 6 décembre) ; en dessous, format inchangé. */
  jours?: boolean;
};

/**
 * Durée d'un partage en heures : en jours au-delà de 24 h quand elle tombe juste (« 2 jours »,
 * « 7 jours »), comme la page Offres ; sinon formatDuration (« 24 h »). OFFRES-7 (campagne
 * d'essais du 6 décembre).
 */
export function formatTtlHours(h: number, lang: Lang): string {
  if (h > 24 && h % 24 === 0) {
    const n = h / 24;
    return lang === "fr" ? `${n}\u202f${n === 1 ? "jour" : "jours"}` : `${n}\u00a0${n === 1 ? "day" : "days"}`;
  }
  return formatDuration(h * 3600, lang);
}

export function formatDuration(seconds: number, lang: Lang, opts: DurationOpts = {}): string {
  const less = lang === "fr" ? "moins d'une minute" : "less than a minute";
  if (!Number.isFinite(seconds) || seconds <= 0) return less;
  const sec = Math.ceil(seconds);
  if (sec < 60) return opts.coarse ? less : `${sec}${sp(lang)}s`;
  if (opts.precise && sec < 300) {
    const m = Math.floor(sec / 60);
    const r = sec % 60;
    const x = sp(lang);
    return r === 0 ? `${m}${x}min` : `${m}${x}min${x}${String(r).padStart(2, "0")}${x}s`;
  }
  const totalMin = Math.ceil(sec / 60);
  if (totalMin < 60) return `${totalMin}${sp(lang)}min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (opts.jours && h >= 48) {
    const j = Math.floor(h / 24);
    const r = h % 24;
    const x = sp(lang);
    if (lang === "fr") return r === 0 ? `${j}${x}j` : `${j}${x}j${x}${r}${x}h`;
    return r === 0 ? `${j}d` : `${j}d${x}${r}h`;
  }
  if (lang === "fr") {
    const x = sp(lang);
    return m === 0 ? `${h}${x}h` : `${h}${x}h${x}${String(m).padStart(2, "0")}`;
  }
  return m === 0 ? `${h}h` : `${h}h${sp(lang)}${m}m`;
}

const UNITS: Record<Lang, readonly string[]> = {
  fr: ["Ko", "Mo", "Go"],
  en: ["KB", "MB", "GB"],
};

export function formatBytes(n: number, lang: Lang): string {
  if (!Number.isFinite(n) || n <= 0) return `0${sp(lang)}${lang === "fr" ? "octet" : "bytes"}`;
  if (n < 1024) {
    const k = Math.round(n);
    const word = lang === "fr" ? (k > 1 ? "octets" : "octet") : k === 1 ? "byte" : "bytes";
    return `${k}${sp(lang)}${word}`;
  }
  let i = 0;
  let v = n / 1024;
  while (v >= 1024 && i < 2) {
    v /= 1024;
    i++;
  }
  const digits = (x: number) => (x < 10 ? 1 : 0);
  const round = (x: number) => Number(x.toFixed(digits(x)));
  if (round(v) >= 1024 && i < 2) {
    v /= 1024;
    i++;
  }
  const num = new Intl.NumberFormat(lang, { maximumFractionDigits: digits(v), minimumFractionDigits: 0 });
  return `${num.format(round(v))}${sp(lang)}${UNITS[lang][i]}`;
}

export function formatRate(bytesPerS: number, lang: Lang): string {
  return `${formatBytes(bytesPerS, lang)}/s`;
}

/**
 * Décompte vivant : « 23 h 50 min » à partir d'une heure (minutes arrondies vers le BAS, comme
 * le temps restant de « Partages » et du suivi du partage, formatEcart : l'expéditeur et le
 * destinataire lisent le même chiffre au même moment, PG-20 du 6 décembre), « 12 min 05 s » en
 * dessous (à la seconde). Jamais négatif ; jamais « 0 » avant l'échéance (à la seconde sous 1 h).
 */
export function formatCountdown(seconds: number, lang: Lang): string {
  const x = sp(lang);
  const sec = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  const two = (v: number) => String(v).padStart(2, "0");
  if (sec >= 3600) {
    const totalMin = Math.floor(sec / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m === 0 ? `${h}${x}h` : `${h}${x}h${x}${two(m)}${x}min`;
  }
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m === 0 ? `${s}${x}s` : `${m}${x}min${x}${two(s)}${x}s`;
}

/** Date et heure exactes de fin : « Se termine le 9 nov. à 14 h 32 » ; « Ends Nov 9 at 2:32 PM ». */
export function formatEndsAt(epochMs: number, lang: Lang): string {
  return lang === "fr" ? `Se termine le ${formatDayTime(epochMs, lang)}` : `Ends ${formatDayTime(epochMs, lang)}`;
}

/** Heure seule (dernière lecture d'un état) : « 9 h 41 » ; « 9:41 AM ». */
export function formatClock(epochMs: number, lang: Lang): string {
  const d = new Date(epochMs);
  if (lang === "fr") return `${d.getHours()}${sp(lang)}h${sp(lang)}${String(d.getMinutes()).padStart(2, "0")}`;
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(d);
}

/**
 * Date et heure, format unique du site (fin d'un lien, historique,
 * état lu) : « 5 nov. à 21 h 14 » ; « Nov 5 at 9:14 PM ». Insécable entre le jour et le mois.
 */
export function formatDayTime(epochMs: number, lang: Lang): string {
  return `${formatDay(epochMs, lang)} ${lang === "fr" ? "à" : "at"} ${formatClock(epochMs, lang)}`;
}

/** Jour seul : « 5 nov. » ; « Nov 5 ». */
export function formatDay(epochMs: number, lang: Lang): string {
  const d = new Date(epochMs);
  if (lang === "fr") return `${d.getDate()} ${new Intl.DateTimeFormat("fr", { month: "short" }).format(d)}`;
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(d);
}

/**
 * Écart d'horloge (Mes partages, Mes salons ; 3 décembre), arrondi vers le bas à la minute :
 * « 8 h 26 min », « 45 min », « 2 j 3 h » ; « 8 h 06 min », « 45 min », « 2 d 3 h ». Sous une minute :
 * « moins d'une minute ». Les écrans l'entourent de « dans … » ou « il y a … ».
 */
export function formatEcart(ms: number, lang: Lang): string {
  const x = sp(lang);
  const totalMin = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMin < 1) return lang === "fr" ? "moins d'une minute" : "less than a minute";
  if (totalMin < 60) return `${totalMin}${x}min`;
  const totalH = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (totalH < 24) {
    if (m === 0) return `${totalH}${x}h`;
    // Même forme que le décompte du destinataire (formatCountdown, PG-20) : « 12 h 06 min ».
    return `${totalH}${x}h${x}${String(m).padStart(2, "0")}${x}min`;
  }
  const j = Math.floor(totalH / 24);
  const h = totalH % 24;
  const u = lang === "fr" ? "j" : "d";
  return h === 0 ? `${j}${x}${u}` : `${j}${x}${u}${x}${h}${x}h`;
}
