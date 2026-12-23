// Ce qu'on peut ajouter (composeur et accueil). Téléphone : une seule action « Ajouter » ouvre
// une feuille : Photo ou vidéo, Fichiers (plus de Vocal ni de Note dans les partages : décision du
// propriétaire du 13 décembre ; un lien déjà envoyé qui en contient s'ouvre toujours). Ordinateur : la zone de dépôt (fichiers)
// et une rangée sobre. « Photo ou vidéo » ouvre la caméra intégrée (media/capture.ts), qui donne
// aussi accès à la galerie ; sans caméra dans la page (`live` faux), directement la galerie.
import type { CaptureMode } from "../media/capture";

export type AddId = "media" | "files";
export type AddAction = { id: AddId; live: boolean };

const media = (support: Record<CaptureMode, boolean>): AddAction => ({ id: "media", live: support.photo });

/** Feuille « Ajouter » (téléphone). */
export function addActions(support: Record<CaptureMode, boolean>): AddAction[] {
  return [media(support), { id: "files", live: false }];
}

/** Rangée de l'ordinateur : la zone de dépôt tient lieu de « Fichiers ». */
export function desktopActions(support: Record<CaptureMode, boolean>): AddAction[] {
  return [media(support)];
}
