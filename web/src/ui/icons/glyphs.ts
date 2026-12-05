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
  "paperclip": [{ d: "M15.5 7.5l-6.3 6.3a1.8 1.8 0 0 0 2.5 2.5l6.6-6.6a3.8 3.8 0 0 0-5.4-5.4l-6.5 6.5a5.8 5.8 0 0 0 8.2 8.2l4.4-4.4" }],
  "camera": [{ d: "M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.6-2.2h5.8L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" }, { c: [12, 13, 3.25] }],
  "mic": [{ r: [9, 3.5, 6, 11, 3] }, { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" }],
  // Appels du salon : combiné, caméra vidéo, et leurs versions barrées.
  "phone": [{ d: "M6.6 4.5h2.7l1.4 3.6-1.9 1.3a10.5 10.5 0 0 0 5.3 5.3l1.3-1.9 3.6 1.4v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 6.7a2 2 0 0 1 2-2.2z" }],
  "phone-off": [{ d: "M6.6 4.5h2.7l1.4 3.6-1.9 1.3a10.5 10.5 0 0 0 5.3 5.3l1.3-1.9 3.6 1.4v2.7a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.6 6.7a2 2 0 0 1 2-2.2z" }, { d: "M19.5 4.5l-15 15" }],
  "video": [{ r: [3.5, 7, 12, 10, 2.5] }, { d: "M15.5 10.5l5-3v9l-5-3z" }],
  "switch-camera": [
    { d: "M3.5 9a2 2 0 0 1 2-2h2l1.5-2h6l1.5 2h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" },
    { d: "M9.2 12.3a2.9 2.9 0 0 1 5-1.6M14.8 13.7a2.9 2.9 0 0 1-5 1.6M14.2 8.9v1.8h-1.8M9.8 17.1v-1.8h1.8" },
  ],
  "video-off": [{ r: [3.5, 7, 12, 10, 2.5] }, { d: "M15.5 10.5l5-3v9l-5-3zM4 4l16 16" }],
  "mic-off": [{ r: [9, 3.5, 6, 11, 3] }, { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M4 4l16 16" }],
  "square": [{ r: [5.5, 5.5, 13, 13, 2.5] }],
  "type": [{ d: "M5 7.5v-2h14v2M12 5.5v13M9.5 18.5h5" }],
  "x": [{ d: "M6.5 6.5l11 11M17.5 6.5l-11 11" }],
  "pencil": [{ d: "M4.5 19.5l1-4.2L15.8 5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.7 18.5zM14 6.8l3.2 3.2" }],
  "grip-vertical": [{ c: [9, 6, 1.25], dot: true }, { c: [15, 6, 1.25], dot: true }, { c: [9, 12, 1.25], dot: true }, { c: [15, 12, 1.25], dot: true }, { c: [9, 18, 1.25], dot: true }, { c: [15, 18, 1.25], dot: true }],
  "arrow-up": [{ d: "M12 19V5M6 11l6-6 6 6" }],
  "arrow-down": [{ d: "M12 5v14M6 13l6 6 6-6" }],
  "arrow-right": [{ d: "M5 12h14M13 6l6 6-6 6" }],
  "chevron-left": [{ d: "M14.5 6l-6 6 6 6" }],
  "chevron-down": [{ d: "M6 9.5l6 6 6-6" }],
  "lock": [LOCK_BODY, { d: "M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3M12 14.5v2" }],
  "lock-open": [LOCK_BODY, { d: "M8.5 10.5v-3a3.5 3.5 0 0 1 6.7-1.4M12 14.5v2" }],
  "shield-check": [{ d: SHIELD }, { d: "M9 12l2.2 2.2 3.8-4" }],
  "shield-alert": [{ d: SHIELD }, { d: "M12 8.5v4M12 15.8h.01" }],
  "triangle-alert": [{ d: "M10.3 4.6a2 2 0 0 1 3.4 0l7 12.2a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3zM12 9.5v4M12 16.8h.01" }],
  "copy": [{ r: [8.5, 8.5, 11, 11, 2.25] }, { d: "M15.5 8.5V6.3a1.8 1.8 0 0 0-1.8-1.8H6.3a1.8 1.8 0 0 0-1.8 1.8v7.4a1.8 1.8 0 0 0 1.8 1.8h2.2" }],
  "check": [{ d: "M5 12.5l4.5 4.5L19 7.5" }],
  // Thème clair ou sombre (barre du haut, 5 décembre).
  "sun": [{ c: [12, 12, 4] }, { d: "M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" }],
  "moon": [{ d: "M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" }],
  "share-2": [{ c: [17.5, 5.5, 2.5] }, { c: [6.5, 12, 2.5] }, { c: [17.5, 18.5, 2.5] }, { d: "M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9" }],
  "qr-code": [{ r: [4, 4, 6, 6, 1.2] }, { r: [14, 4, 6, 6, 1.2] }, { r: [4, 14, 6, 6, 1.2] }, { d: "M14 14h2.5v2.5M20 14h.01M14 20h.01M17 20h3v-3" }],
  "refresh-cw": [{ d: "M19.5 12a7.5 7.5 0 0 1-13.1 5M4.5 12a7.5 7.5 0 0 1 13.1-5M17.6 3.5V7h-3.5M6.4 20.5V17h3.5" }],
  "eye": [{ d: "M2.8 12.3a1 1 0 0 1 0-.6C4.4 7.8 7.9 5.5 12 5.5s7.6 2.3 9.2 6.2a1 1 0 0 1 0 .6c-1.6 3.9-5.1 6.2-9.2 6.2s-7.6-2.3-9.2-6.2z" }, { c: [12, 12, 3] }],
  "eye-off": [{ d: "M10 5.7a9.6 9.6 0 0 1 2-.2c4.1 0 7.6 2.3 9.2 6.2a1 1 0 0 1 0 .6 10.6 10.6 0 0 1-1.9 3M14.1 14.2a3 3 0 0 1-4.3-4.3M17 17a9.5 9.5 0 0 1-5 1.5c-4.1 0-7.6-2.3-9.2-6.2a1 1 0 0 1 0-.6A10.5 10.5 0 0 1 6.9 7M3.5 3.5l17 17" }],
  "clock": [RING, { d: "M12 7.5V12l3 2" }],
  "timer": [{ c: [12, 13.5, 7] }, { d: "M10 2.8h4M12 13.5l3-3M18.2 6.8l1.3-1.3" }],
  "pause": [{ r: [6.5, 5, 3.5, 14, 1.2] }, { r: [14, 5, 3.5, 14, 1.2] }],
  "play": [{ d: "M7.5 5.6a1 1 0 0 1 1.5-.9l9.6 6.4a1 1 0 0 1 0 1.7L9 19.2a1 1 0 0 1-1.5-.8z" }],
  // Haut-parleur (« Écouter » chez le destinataire) : caisse et deux ondes.
  "volume": [{ d: "M4.5 9.5h3l4.5-4v13l-4.5-4h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" }, { d: "M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8" }],
  "download": [{ d: "M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15" }],
  "upload": [{ d: "M12 15.5v-11M7 9l5-5 5 5M4.5 19.5h15" }],
  "file": [{ d: FILE }],
  "file-text": [{ d: FILE }, { d: "M9 12.5h6M9 16h4" }],
  "file-archive": [{ d: FILE }, { d: "M10.5 3.5V5M10.5 7v1.5M10.5 10.5V12" }, { r: [9.25, 14, 2.5, 3, 0.8] }],
  "image": [{ r: [3.5, 4.5, 17, 15, 2.5] }, { c: [9, 9.5, 1.75] }, { d: "M20.5 15.5l-4.3-4.3a1.5 1.5 0 0 0-2.1 0L5 19.5" }],
  "music": [{ d: "M9 18V5.5l11-2V16" }, { c: [6.5, 18, 2.5] }, { c: [17.5, 16, 2.5] }],
  "film": [{ r: [3.5, 4, 17, 16, 2.5] }, { d: "M7.5 4v16M16.5 4v16M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4M7.5 12h9" }],
  // Balai (nettoyage des informations cachées) : manche, ligature, brosse.
  "broom": [{ d: "M19.5 4.5l-7 7" }, { d: "M9.4 9.9l4.7 4.7" }, { d: "M9.4 9.9L4 13l7 7 3.1-5.4z" }, { d: "M7 15.6l2.4 2.4M9 13.4l2.6 2.6" }],
  "trash-2": [{ d: "M4.5 6.5h15M9.5 6.5V5A1.5 1.5 0 0 1 11 3.5h2A1.5 1.5 0 0 1 14.5 5v1.5M6.5 6.5l.8 12.1a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12.1M10 10.5v6M14 10.5v6" }],
  "flag": [{ d: "M5.5 21V4.5M5.5 15s1.2-1 4-1 4.2 1.8 7 1.8c1.6 0 3-.8 3-.8V4.5s-1.4.8-3 .8c-2.8 0-4.2-1.8-7-1.8s-4 1-4 1" }],
  "wifi-off": [{ d: "M12 19h.01M8.6 15.6a5 5 0 0 1 6.2-.5M5.2 12.2a10 10 0 0 1 4-2.2M14.8 10a10 10 0 0 1 4 2.2M2 8.8a14.6 14.6 0 0 1 3.4-2.3M11 5.1a14.7 14.7 0 0 1 11 3.7M3.5 3.5l17 17" }],
  "circle-help": [RING, { d: "M9.6 9.6a2.5 2.5 0 0 1 4.8.9c0 1.6-2.4 2.2-2.4 3.5M12 17h.01" }],
  "info": [RING, { d: "M12 11v5.5M12 7.8h.01" }],
  "minus": [{ d: "M5.5 12h13" }],
  "plus": [{ d: "M12 5.5v13M5.5 12h13" }],
  "link-2": [{ d: "M9 7.5H7.5a4.5 4.5 0 0 0 0 9H9M15 7.5h1.5a4.5 4.5 0 0 1 0 9H15M8.5 12h7" }],
  "key-round": [{ c: [8.5, 15.5, 4.5] }, { d: "M11.7 12.3l7.8-7.8M16.5 7.5L19 10M14.4 9.6l1.8 1.8" }],
  "server": [{ r: [4, 4, 16, 7, 2] }, { r: [4, 13, 16, 7, 2] }, { d: "M8 7.5h.01M8 16.5h.01" }],
  "server-crash": [{ r: [4, 4, 16, 7, 2] }, { d: "M9 20H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3M15 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3M12.8 12l-2.3 4h3l-2.3 4M8 7.5h.01" }],
  "user-x": [{ c: [9.5, 8, 3.75] }, { d: "M3.5 20a6 6 0 0 1 12 0M16.5 8.5l4 4M20.5 8.5l-4 4" }],
  "ellipsis": [{ c: [6, 12, 1.4], dot: true }, { c: [12, 12, 1.4], dot: true }, { c: [18, 12, 1.4], dot: true }],
  "sliders-horizontal": [{ d: "M4 7h9M17 7h3M4 17h3M11 17h9" }, { c: [15, 7, 2] }, { c: [9, 17, 2] }],
  "compass": [RING, { d: "M15.5 8.5l-2 5-5 2 2-5z" }],
  "hourglass": [{ d: "M6.5 3.5h11M6.5 20.5h11M7.5 3.5v2.3a4 4 0 0 0 1.5 3.1L12 12l3-3.1a4 4 0 0 0 1.5-3.1V3.5M7.5 20.5v-2.3a4 4 0 0 1 1.5-3.1L12 12l3 3.1a4 4 0 0 1 1.5 3.1v2.3" }],
  "wrench": [{ d: "M17.6 4.5l-1.8 1.8 1.9 1.9 1.8-1.7a4.5 4.5 0 0 1-5.9 6.1L7.2 19a1.55 1.55 0 0 1-2.2-2.2l6.4-6.4a4.5 4.5 0 0 1 6.2-5.9z" }],
  "monitor-x": [{ r: [3, 4, 18, 12.5, 2] }, { d: "M8.5 20.5h7M12 16.5v4M10 8.3l4 4M14 8.3l-4 4" }],
  "search": [{ c: [11, 11, 6.5] }, { d: "M20 20l-4.4-4.4" }],
  "user": [{ c: [12, 8.5, 3.75] }, { d: "M5 20a7 7 0 0 1 14 0" }],
  // Menu du téléphone : se déconnecter (porte et flèche), offres (étiquette).
  "log-out": [{ d: "M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M15 8l4 4-4 4M19 12H9.5" }],
  "tag": [{ d: "M3.5 12.2V5.5a2 2 0 0 1 2-2h6.7l8.3 8.3a2 2 0 0 1 0 2.8l-5.9 5.9a2 2 0 0 1-2.8 0z" }, { c: [8.5, 8.5, 1.4], dot: true }],
  "messages-square": [{ d: "M14.5 9.5a2 2 0 0 1-2 2h-6L3.5 14.5v-9a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2z" }, { d: "M17.5 8.5h1a2 2 0 0 1 2 2v10l-3-3h-6a2 2 0 0 1-2-2v-1" }],
  "chevron-right": [{ d: "M9.5 6l6 6-6 6" }],
  "send": [{ d: "M20.5 3.5l-10 10M20.5 3.5l-6 17-4-7-7-4z" }],
  // En-tête du salon sur téléphone : fichiers, participants.
  "folder": [{ d: "M3.5 7a2 2 0 0 1 2-2h3.6a1.5 1.5 0 0 1 1.2.6L11.5 7.5h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" }],
  // Sélecteur d'émojis de la saisie du salon.
  "smile": [RING, { d: "M8.6 14.2a4.2 4.2 0 0 0 6.8 0" }, { c: [9.2, 10, 1.15], dot: true }, { c: [14.8, 10, 1.15], dot: true }],
  // Appel réduit : agrandir l'écran d'appel.
  "maximize": [{ d: "M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6" }],
  // Appel : ajouter un participant (D42-67).
  "user-plus": [{ c: [9.5, 8.5, 3.5] }, { d: "M3 20a6.5 6.5 0 0 1 13 0" }, { d: "M19 8v6M16 11h6" }],
  "users": [{ c: [9, 8.5, 3.25] }, { d: "M3 19.5a6 6 0 0 1 12 0" }, { d: "M15.5 5.6a3.25 3.25 0 0 1 0 5.8M17.5 13.9a6 6 0 0 1 3.5 5.6" }],
  // Menu « ⋮ » du salon (5 décembre) : notifications du salon, coupées ou non.
  "bell": [{ d: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" }, { d: "M10 20.5a2.2 2.2 0 0 0 4 0" }],
  "bell-off": [{ d: "M8.4 5.6A6 6 0 0 1 18 11v4M6 11v5.5l-1.5 2h13" }, { d: "M10 20.5a2.2 2.2 0 0 0 4 0" }, { d: "M3.5 3.5l17 17" }],
  // Menu d'un message du salon : bouton « ⋮ » et « Répondre ».
  "ellipsis-vertical": [{ c: [12, 6, 1.4], dot: true }, { c: [12, 12, 1.4], dot: true }, { c: [12, 18, 1.4], dot: true }],
  "reply": [{ d: "M9.5 6.5L4.5 11.5l5 5" }, { d: "M4.5 11.5h9.5a5.5 5.5 0 0 1 5.5 5.5v1.5" }],
  // Mes salons (D42-69) : salon dont on est l'admin (créateur).
  "crown": [{ d: "M4.5 8.5l3.8 3.6L12 6l3.7 6.1 3.8-3.6-1.6 9H6.1z" }, { d: "M6.5 20.5h11" }],
  // Verrou de Mes salons (D42-70) : déverrouiller par Face ID ou empreinte.
  "scan-face": [{ d: "M4 8.5V6.5a2.5 2.5 0 0 1 2.5-2.5h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" }, { d: "M9 10v.5M15 10v.5M12 10v3h-.8M9.5 15.5a3.5 3.5 0 0 0 5 0" }],
} as const satisfies Record<string, readonly GlyphEl[]>;

export type GlyphName = keyof typeof GLYPHS;
