// Version du site, injectée au build (vite.config.ts) ; aucune donnée secrète.
// - BUILD_ID : hash court du commit (buildId) ; « dev » hors build.
// - VERSION : numéro publié « x.y.z » (buildVersion : SHH_VERSION, donné par la Release) ; null
//   pour un build sans numéro (CI ordinaire, préproduction, démo, vite dev, tests).
// - SHOWN : ce que montre le pied de page : le numéro s'il est connu, sinon le commit court.

/** Forme d'un numéro publié : celle des étiquettes web-v<x.y.z> (vite.config.ts, VERSION_RE). */
const VERSION_FORM = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;

/** Hash court du commit (7 chiffres hexadécimaux) ou « dev » ; tout autre valeur donne « dev ». */
export function readBuildId(raw: unknown): string {
  return typeof raw === "string" && /^([0-9a-f]{7}|dev)$/.test(raw) ? raw : "dev";
}

/** Numéro publié x.y.z, ou null (absent ou hors format). */
export function readVersion(raw: unknown): string | null {
  return typeof raw === "string" && VERSION_FORM.test(raw) ? raw : null;
}

/** Ce que montre le pied de page : le numéro publié s'il est connu, sinon le commit court. */
export function shownVersion(version: string | null, buildId: string): string {
  return version ?? buildId;
}

export const BUILD_ID: string = readBuildId(typeof __SHH_BUILD__ === "string" ? __SHH_BUILD__ : undefined);
export const VERSION: string | null = readVersion(typeof __SHH_VERSION__ === "string" ? __SHH_VERSION__ : undefined);
export const SHOWN: string = shownVersion(VERSION, BUILD_ID);
