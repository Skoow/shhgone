import { describe, expect, it } from "vitest";
import { addActions, desktopActions } from "./add-actions";

const all = { photo: true, video: true, voice: true };
const none = { photo: false, video: false, voice: false };

// Plus de Vocal ni de Note dans les partages (décision du propriétaire du 13 décembre).
describe("feuille « Ajouter » (téléphone)", () => {
  it("Photo ou vidéo puis Fichiers ; ni vocal ni note ; la caméra intégrée d'abord", () => {
    expect(addActions(all)).toEqual([
      { id: "media", live: true },
      { id: "files", live: false },
    ]);
  });
  it("sans caméra dans la page : Photo ou vidéo ouvre la galerie", () => {
    expect(addActions(none)).toEqual([
      { id: "media", live: false },
      { id: "files", live: false },
    ]);
  });
});

describe("rangée sobre (ordinateur) : la zone de dépôt tient lieu de « Fichiers »", () => {
  it("Photo ou vidéo seulement ; ni vocal, ni note, ni salon", () => {
    expect(desktopActions(all)).toEqual([{ id: "media", live: true }]);
    expect(desktopActions(none)).toEqual([{ id: "media", live: false }]);
  });
});
