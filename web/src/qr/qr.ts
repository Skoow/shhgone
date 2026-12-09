// QR du lien de partage (UI §9.5, §20.2 S7, point F du 9 décembre) : matrice uqr 0.1.3 recopié dans
// vendor/ (empreintes vérifiées par qr.test.ts), correction H, dessinée en un seul chemin SVG
// (M h v z) avec une zone de silence de 4 modules. Au centre, une zone carrée sans module porte
// notre marque, entourée d'un module de marge claire. Les modules qu'elle cache sont des
// erreurs que la correction H répare : la zone est choisie pour toucher, dans chaque bloc
// Reed-Solomon, au plus le quart des octets de correction du bloc, soit la moitié de ce que le
// bloc peut réparer (l'autre moitié reste pour les défauts de l'image : reflet, flou, angle).
// Les apps natives devront produire le même QR (même matrice, même zone) : vecteurs dans
// qr.test.ts. Le QR contient la clé du lien : il n'est montré qu'à la demande, jamais avec le
// mot de passe.
import { encode } from "./vendor/uqr.mjs";

export const QUIET = 4;

// ISO/IEC 18004:2015, tableau 9, niveau H (index = version) : octets de correction par bloc et
// nombre de blocs. Mêmes valeurs que dans vendor/uqr.mjs (contrôlé par qr.test.ts).
const ECC_H = [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCS_H = [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81];

/** Part de la largeur du QR visée pour la zone du logo (marge claire comprise). */
const PART_LOGO = 0.24;

export type Zone = { x: number; y: number; side: number };
export type Qr = { version: number; size: number; matrix: boolean[][]; zone: Zone | null };

/** Pour chaque bloc, nombre d'octets dont au moins un bit tombe dans la zone. */
export function octetsTouches(types: number[][], version: number, zone: Zone): number[] {
  const n = types.length;
  const dataModules = types.flat().filter((t) => t === 0).length;
  const raw = Math.floor(dataModules / 8);
  const blocs = BLOCS_H[version]!;
  const ecc = ECC_H[version]!;
  const courts = blocs - (raw % blocs);
  const longCourt = Math.floor(raw / blocs);
  const ordre: number[] = [];
  for (let i = 0; i <= longCourt; i++)
    for (let j = 0; j < blocs; j++) if (i !== longCourt - ecc || j >= courts) ordre.push(j);
  const touches = new Set<number>();
  let bit = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
        if (types[y]![x] !== 0 || bit >= raw * 8) continue;
        if (x >= zone.x && x < zone.x + zone.side && y >= zone.y && y < zone.y + zone.side) touches.add(bit >>> 3);
        bit++;
      }
  }
  const parBloc = new Array<number>(blocs).fill(0);
  for (const o of touches) parBloc[ordre[o]!]!++;
  return parBloc;
}

/** Octets abîmés tolérés par bloc : le quart des octets de correction (moitié de la capacité). */
export function budgetParBloc(version: number): number {
  return Math.floor(ECC_H[version]! / 4);
}

/** Plus grande zone centrée (côté impair, ≥ 5 modules) qui tient dans le budget ; null sinon. */
export function zoneLogo(types: number[][], version: number): Zone | null {
  const n = types.length;
  let side = Math.round(n * PART_LOGO);
  if (side % 2 === 0) side--;
  for (; side >= 5; side -= 2) {
    const zone = { x: (n - side) / 2, y: (n - side) / 2, side };
    if (octetsTouches(types, version, zone).every((c) => c <= budgetParBloc(version))) return zone;
  }
  return null;
}

export function qrCode(text: string): Qr {
  const r = encode(text, { ecc: "H", border: 0 });
  return { version: r.version, size: r.size, matrix: r.data, zone: zoneLogo(r.types as number[][], r.version) };
}

const dansZone = (z: Zone | null, x: number, y: number): boolean => !!z && x >= z.x && x < z.x + z.side && y >= z.y && y < z.y + z.side;

/**
 * `size` : côté en modules, zone de silence comprise ; `d` : un carré par module sombre hors de
 * la zone du logo ; `logo` : carré où poser la marque (zone moins un module de marge claire).
 */
export function qrPath(text: string): { size: number; d: string; logo: Zone | null } {
  const { matrix: m, zone } = qrCode(text);
  let d = "";
  for (let y = 0; y < m.length; y++)
    for (let x = 0; x < m[y]!.length; x++) if (m[y]![x] && !dansZone(zone, x, y)) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
  const logo = zone ? { x: zone.x + QUIET + 1, y: zone.y + QUIET + 1, side: zone.side - 2 } : null;
  return { size: m.length + 2 * QUIET, d, logo };
}
