// Jeu d'icônes maison : dessin propre à Shhdrop, grille 24, trait 1,75 par défaut,
// extrémités et angles arrondis, aucun fichier ni service extérieur. Chaque glyphe est une liste
// d'éléments SVG simples (chemin, cercle, rectangle) rendus par Glyph.svelte. Un point plein
// (`dot`) remplace un tracé quand il doit rester lisible à petite taille.
import type { SVGAttributes } from "svelte/elements";

/** Propriétés d'une icône (mêmes noms qu'avant : size, strokeWidth, attributs SVG). */
export type IconProps = Omit<SVGAttributes<SVGSVGElement>, "name"> & { size?: number | string; strokeWidth?: number | string };

export type GlyphEl =
  | { d: string }
  | { c: readonly [cx: number, cy: number, r: number]; dot?: true }
  | { r: readonly [x: number, y: number, w: number, h: number, rx: number] };

const SHIELD = "M12 3.5l7 2.6v5.4c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.1z";
const FILE = "M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8zM14 3.5V8h4.5";
const LOCK_BODY = { r: [5, 10.5, 14, 10, 2.5] } as const;
const RING = { c: [12, 12, 8.5] } as const;

export const GLYPHS = {
  "camera": [{ d: "M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.6-2.2h5.8L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" }, { c: [12, 13, 3.25] }],
  "mic": [{ r: [9, 3.5, 6, 11, 3] }, { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" }],
  // Appels : combiné et caméra vidéo.
  "phone": [{ d: "M6.6 4.5h2.7l1.4 3.6-1.9 1.3a10.5 10.5 0 0 0 5.3 5.3l1.3-1.9 3.6 1.4v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 6.7a2 2 0 0 1 2-2.2z" }],
  "video": [{ r: [3.5, 7, 12, 10, 2.5] }, { d: "M15.5 10.5l5-3v9l-5-3z" }],
  "x": [{ d: "M6.5 6.5l11 11M17.5 6.5l-11 11" }],
  "pencil": [{ d: "M4.5 19.5l1-4.2L15.8 5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.7 18.5zM14 6.8l3.2 3.2" }],
  "chevron-left": [{ d: "M14.5 6l-6 6 6 6" }],
  "chevron-down": [{ d: "M6 9.5l6 6 6-6" }],
  "lock": [LOCK_BODY, { d: "M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3M12 14.5v2" }],
  "shield-check": [{ d: SHIELD }, { d: "M9 12l2.2 2.2 3.8-4" }],
  "triangle-alert": [{ d: "M10.3 4.6a2 2 0 0 1 3.4 0l7 12.2a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3zM12 9.5v4M12 16.8h.01" }],
  "copy": [{ r: [8.5, 8.5, 11, 11, 2.25] }, { d: "M15.5 8.5V6.3a1.8 1.8 0 0 0-1.8-1.8H6.3a1.8 1.8 0 0 0-1.8 1.8v7.4a1.8 1.8 0 0 0 1.8 1.8h2.2" }],
  "check": [{ d: "M5 12.5l4.5 4.5L19 7.5" }],
  // Thème clair ou sombre (barre du haut, 5 décembre).
  "sun": [{ c: [12, 12, 4] }, { d: "M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" }],
  "moon": [{ d: "M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" }],
  "eye-off": [{ d: "M10 5.7a9.6 9.6 0 0 1 2-.2c4.1 0 7.6 2.3 9.2 6.2a1 1 0 0 1 0 .6 10.6 10.6 0 0 1-1.9 3M14.1 14.2a3 3 0 0 1-4.3-4.3M17 17a9.5 9.5 0 0 1-5 1.5c-4.1 0-7.6-2.3-9.2-6.2a1 1 0 0 1 0-.6A10.5 10.5 0 0 1 6.9 7M3.5 3.5l17 17" }],
  "download": [{ d: "M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15" }],
  "file": [{ d: FILE }],
  "trash-2": [{ d: "M4.5 6.5h15M9.5 6.5V5A1.5 1.5 0 0 1 11 3.5h2A1.5 1.5 0 0 1 14.5 5v1.5M6.5 6.5l.8 12.1a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12.1M10 10.5v6M14 10.5v6" }],
  "flag": [{ d: "M5.5 21V4.5M5.5 15s1.2-1 4-1 4.2 1.8 7 1.8c1.6 0 3-.8 3-.8V4.5s-1.4.8-3 .8c-2.8 0-4.2-1.8-7-1.8s-4 1-4 1" }],
  "info": [RING, { d: "M12 11v5.5M12 7.8h.01" }],
  "plus": [{ d: "M12 5.5v13M5.5 12h13" }],
  "key-round": [{ c: [8.5, 15.5, 4.5] }, { d: "M11.7 12.3l7.8-7.8M16.5 7.5L19 10M14.4 9.6l1.8 1.8" }],
  "server": [{ r: [4, 4, 16, 7, 2] }, { r: [4, 13, 16, 7, 2] }, { d: "M8 7.5h.01M8 16.5h.01" }],
  "user-x": [{ c: [9.5, 8, 3.75] }, { d: "M3.5 20a6 6 0 0 1 12 0M16.5 8.5l4 4M20.5 8.5l-4 4" }],
  "sliders-horizontal": [{ d: "M4 7h9M17 7h3M4 17h3M11 17h9" }, { c: [15, 7, 2] }, { c: [9, 17, 2] }],
  "compass": [RING, { d: "M15.5 8.5l-2 5-5 2 2-5z" }],
  "monitor-x": [{ r: [3, 4, 18, 12.5, 2] }, { d: "M8.5 20.5h7M12 16.5v4M10 8.3l4 4M14 8.3l-4 4" }],
  "user": [{ c: [12, 8.5, 3.75] }, { d: "M5 20a7 7 0 0 1 14 0" }],
  // Menu du téléphone : se déconnecter (porte et flèche).
  "log-out": [{ d: "M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M15 8l4 4-4 4M19 12H9.5" }],
  "chevron-right": [{ d: "M9.5 6l6 6-6 6" }],
  "smartphone": [{ r: [7, 3, 10, 18, 2.5] }, { d: "M11 17.8h2" }],
} as const satisfies Record<string, readonly GlyphEl[]>;

export type GlyphName = keyof typeof GLYPHS;
