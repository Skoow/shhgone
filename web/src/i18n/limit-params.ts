// Paramètres des textes qui citent les limites (gratuites par défaut, `max` : celle de la formule choisie) : jamais écrits en dur dans fr.ts / en.ts
// (spec §41.2, benchmark M5). Changer MAX_ITEMS ou CONTENT_MAX change tous les écrans.
import { CONTENT_MAX, MAX_ITEMS } from "../limits";
import { formatBytes, type Lang } from "./format";

export function limitParams(lang: Lang, max = CONTENT_MAX): { n: number; size: string } {
  return { n: MAX_ITEMS, size: formatBytes(max, lang) };
}
