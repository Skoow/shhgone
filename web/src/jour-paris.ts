// Jour du service : le jour civil de Paris (Europe/Paris, heure d'été comprise ; point 14 des
// demandes du propriétaire du 4 décembre). Les compteurs du jour du serveur (server/internal/paris)
// repartent à minuit à Paris ; le site calcule le même jour, quel que soit le fuseau de
// l'appareil. Fuseau lu par Intl (base des fuseaux du navigateur, sans requête ni bibliothèque).
// Apps futures (D42-20) : même calcul avec la base des fuseaux du système ou une bibliothèque
// reconnue, prouvé par les mêmes cas (jour-paris.test.ts, server/internal/paris/paris_test.go).

const PARIS = "Europe/Paris";
const JOUR_MS = 86_400_000;

const parties = new Intl.DateTimeFormat("en-US", {
  timeZone: PARIS,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Date et heure de Paris de l'instant ms (secondes entières). */
function aParis(ms: number): { a: number; m: number; j: number; h: number; mi: number; s: number } {
  const p: Record<string, number> = {};
  for (const x of parties.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { a: p.year, m: p.month, j: p.day, h: p.hour, mi: p.minute, s: p.second };
}

/** Décalage de Paris sur UTC à l'instant ms (3 600 000 en hiver, 7 200 000 en été). */
function decalage(ms: number): number {
  const d = aParis(ms);
  const sec = Math.floor(ms / 1000) * 1000;
  return Date.UTC(d.a, d.m - 1, d.j, d.h, d.mi, d.s) - sec;
}

/** « 2026-12-05 » : la date de Paris de l'instant ms (même étiquette que les dates du serveur). */
export function dateParis(ms: number = Date.now()): string {
  const d = aParis(ms);
  return `${String(d.a).padStart(4, "0")}-${String(d.m).padStart(2, "0")}-${String(d.j).padStart(2, "0")}`;
}

/** La date de Paris de la veille (le jour qui précède dateParis(ms)). */
export function veilleParis(ms: number = Date.now()): string {
  const [a, m, j] = dateParis(ms).split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j) - JOUR_MS).toISOString().slice(0, 10);
}

/**
 * Instant (ms) du prochain minuit à Paris, strictement après ms. Minuit à Paris ne tombe jamais
 * dans un changement d'heure (2 h et 3 h) : le décalage pris juste avant minuit est le bon.
 */
export function prochainMinuitParis(ms: number = Date.now()): number {
  const d = aParis(ms);
  const minuitUtc = Date.UTC(d.a, d.m - 1, d.j + 1); // minuit du lendemain, lu comme UTC
  return minuitUtc - decalage(minuitUtc - JOUR_MS / 24); // décalage une heure avant minuit à Paris
}
