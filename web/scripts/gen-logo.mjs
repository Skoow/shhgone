// Marque Shhgone : le S clair, trait rond et point, sur bleu nuit. Un seul dessin (repère 100 × 100),
// repris par ui/Logo.svelte (un test le compare), écrit ici dans public/logo.svg et
// public/favicon.svg ; les PNG et l'ICO viennent de scripts/gen-icons.mjs.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const COLORS = { bg: "#0A1430", trait: "#FFFFFF" };
export const S = {
  place: "translate(24 24) scale(.52)",
  trait: "M77 22H37.5a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47",
  largeur: 13,
  point: { cx: 23.5, cy: 78, r: 6 },
};

/** Marque en SVG : ronde (site, onglet) ou plein cadre (icônes d'app, découpées par le système). */
export function iconSvg(size, { rond = true } = {}) {
  const fond = rond ? `<circle cx="50" cy="50" r="50" fill="${COLORS.bg}"/>` : `<rect width="100" height="100" fill="${COLORS.bg}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Shhgone">${fond}` +
    `<g transform="${S.place}"><path d="${S.trait}" fill="none" stroke="${COLORS.trait}" stroke-width="${S.largeur}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${S.point.cx}" cy="${S.point.cy}" r="${S.point.r}" fill="${COLORS.trait}"/></g></svg>\n`
  );
}

export const OUTPUTS = {
  "public/logo.svg": () => iconSvg(100),
  "public/favicon.svg": () => iconSvg(32),
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const web = join(dirname(fileURLToPath(import.meta.url)), "..");
  for (const [rel, gen] of Object.entries(OUTPUTS)) writeFileSync(join(web, rel), gen());
  console.log("gen-logo :", Object.keys(OUTPUTS).join(", "));
}
