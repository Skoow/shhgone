// Image PNG du QR (point F) : dessinée sur un canvas dans la page, jamais envoyée au serveur.
// Toujours sombre sur clair, quel que soit le thème, pour rester lisible par un appareil photo.
// Elle contient le lien avec sa clé : partagée seulement par un geste de la personne.
import { qrPath } from "./qr";
import { MARQUE_COTE, MARQUE_FOND, MARQUE_MENTHE, MARQUE_POINTS, MARQUE_S } from "./marque";

export const PAPIER = "#FFFFFF";
export const ENCRE = "#0B0D12";
const PX = 16; // pixels par module

export function qrCanvas(text: string, doc: Document = document): HTMLCanvasElement {
  const { size, d, logo } = qrPath(text);
  const c = doc.createElement("canvas");
  c.width = c.height = size * PX;
  const g = c.getContext("2d");
  if (!g) throw new Error("canvas indisponible");
  g.fillStyle = PAPIER;
  g.fillRect(0, 0, c.width, c.height);
  g.save();
  g.scale(PX, PX);
  g.fillStyle = ENCRE;
  g.fill(new Path2D(d));
  g.restore();
  if (logo) {
    g.save();
    g.translate(logo.x * PX, logo.y * PX);
    g.scale((logo.side * PX) / MARQUE_COTE, (logo.side * PX) / MARQUE_COTE);
    g.fillStyle = MARQUE_FOND.fill;
    g.fill(new Path2D(MARQUE_FOND.d));
    g.strokeStyle = MARQUE_S.stroke;
    g.lineWidth = MARQUE_S.width;
    g.lineCap = "round";
    g.stroke(new Path2D(MARQUE_S.d));
    g.fillStyle = MARQUE_MENTHE;
    for (const p of MARQUE_POINTS) {
      g.globalAlpha = p.opacity;
      g.fill(new Path2D(p.d));
    }
    g.restore();
  }
  return c;
}

export function qrPng(text: string): Promise<Blob> {
  const c = qrCanvas(text);
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("PNG impossible"))), "image/png"));
}

type NavPartage = { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files: File[] }) => Promise<void> };

/**
 * Feuille de partage du système avec l'image si elle accepte les fichiers ; sinon,
 * téléchargement du PNG. Appelé dans le geste (le fichier est préparé à l'avance : Safari
 * refuse un partage qui suit une attente).
 */
export async function partagerImage(fichier: File, nav: NavPartage = navigator as unknown as NavPartage, telecharger: (f: File) => void = telechargerFichier): Promise<"partage" | "annule" | "telecharge"> {
  if (typeof nav.share === "function" && nav.canShare?.({ files: [fichier] })) {
    try {
      await nav.share({ files: [fichier] });
      return "partage";
    } catch {
      return "annule";
    }
  }
  telecharger(fichier);
  return "telecharge";
}

function telechargerFichier(f: File): void {
  const url = URL.createObjectURL(f);
  const a = document.createElement("a");
  a.href = url;
  a.download = f.name;
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
