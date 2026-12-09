import { describe, expect, it } from "vitest";
import { SuiviAppel, type Instant } from "./suivi-appel";

const rien: Instant = { etat: "aucun", sonnerie: null, manque: null, camera: false };
const sonne = (de: number, video = false): Instant => ({ etat: "sonne", sonnerie: { de, video }, manque: null, camera: false });

describe("lignes système des appels (§3 du 9 décembre)", () => {
  it("appel reçu, décroché, puis terminé avec sa durée", () => {
    const t = { v: 0 };
    const s = new SuiviAppel(0, () => t.v);
    expect(s.suivre(sonne(2, true))).toEqual([{ sorte: "lance", siege: 2, video: true }]);
    expect(s.suivre({ etat: "entree", sonnerie: null, manque: null, camera: true })).toEqual([{ sorte: "rejoint", siege: 0, video: true }]);
    expect(s.suivre({ etat: "dans", sonnerie: null, manque: null, camera: true })).toEqual([]);
    t.v = 125_400;
    expect(s.suivre(rien)).toEqual([{ sorte: "fin", siege: 0, video: true, dureeS: 125 }]);
  });
  it("sonnerie arrêtée sans nous : manqué ; après « Refuser » : refusé", () => {
    const s = new SuiviAppel(0, () => 0);
    s.suivre(sonne(1));
    expect(s.suivre(rien)).toEqual([{ sorte: "manque", siege: 1, video: false }]);
    s.suivre(sonne(1));
    s.refuse();
    expect(s.suivre({ ...sonne(1), sonnerie: null })).toEqual([{ sorte: "refuse", siege: 1, video: false }]);
    // Le refus ne vaut que pour cette sonnerie.
    s.suivre(sonne(2));
    expect(s.suivre(rien)).toEqual([{ sorte: "manque", siege: 2, video: false }]);
  });
  it("nous appelons : « lancé » par nous ; entrée ratée : ni rejoint ni terminé en double", () => {
    const s = new SuiviAppel(3, () => 0);
    expect(s.suivre({ etat: "entree", sonnerie: null, manque: null, camera: false })).toEqual([{ sorte: "lance", siege: 3, video: false }]);
    expect(s.suivre(rien)).toEqual([]);
  });
  it("appel reçu pendant l'attente des appels gratuits : manqué, une fois", () => {
    const s = new SuiviAppel(0, () => 0);
    const m: Instant = { ...rien, manque: { de: 4, video: false } };
    expect(s.suivre(m)).toEqual([{ sorte: "manque", siege: 4, video: false }]);
    expect(s.suivre(m)).toEqual([]);
  });
  it("rejoindre un appel déjà en cours (bandeau) : rejoint", () => {
    const s = new SuiviAppel(0, () => 0);
    s.suivre({ ...rien, etat: "sonne" });
    expect(s.suivre({ ...rien, etat: "entree" })).toEqual([{ sorte: "rejoint", siege: 0, video: false }]);
  });
});
