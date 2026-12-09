// Marque posée au centre du QR (point F) : celle de favicon.svg (carré sombre, S qui s'efface en
// points menthe), sur une grille de 32 unités. Utilisée par le SVG (ui/QrCode.svelte) et par
// l'image PNG partagée (qr/image.ts), pour que les deux soient identiques.
export const MARQUE_COTE = 32;
export const MARQUE_FOND = { d: "M7 0h18a7 7 0 0 1 7 7v18a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7z", fill: "#0B0D12" };
export const MARQUE_S = { d: "M21.75 7.86A6.64 5.08 0 1 0 16 15.48A7.04 5.6 0 0 1 21.393 17.48", stroke: "#E9ECF2", width: 4 };
export const MARQUE_POINTS: readonly { d: string; opacity: number }[] = [
  { d: "M21.195 21.301a1.84 1.84 0 1 0 3.68 0a1.84 1.84 0 1 0 -3.68 0", opacity: 1 },
  { d: "M19.611 24.894a1.632 1.632 0 1 0 3.264 0a1.632 1.632 0 1 0 -3.264 0", opacity: 0.97 },
  { d: "M16.303 26.744a1.424 1.424 0 1 0 2.848 0a1.424 1.424 0 1 0 -2.848 0", opacity: 0.87 },
  { d: "M12.492 26.911a1.216 1.216 0 1 0 2.432 0a1.216 1.216 0 1 0 -2.432 0", opacity: 0.71 },
  { d: "M8.755 25.14a1.008 1.008 0 1 0 2.016 0a1.008 1.008 0 1 0 -2.016 0", opacity: 0.49 },
  { d: "M6.275 21.414a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0 -1.6 0", opacity: 0.2 },
];
export const MARQUE_MENTHE = "#5FE3B5";
