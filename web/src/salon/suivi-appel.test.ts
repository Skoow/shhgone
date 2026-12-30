import { describe, expect, it } from "vitest";
import { SuiviAppel, type Instant } from "./suivi-appel";

const rien: Instant = { etat: "aucun", sonnerie: null, manque: null, camera: false, debut: null, refus: false };
const sonne = (de: number, video = false): Instant => ({ etat: "sonne", sonnerie: { de, video }, manque: null, camera: false, debut: null, refus: false });

describe("lignes système des appels (§3 du 9 décembre)", () => {
  it("appel reçu, décroché, puis terminé avec sa durée", () => {
    const t = { v: 0 };
    const s = new SuiviAppel(0, () => t.v);
    expect(s.suivre(sonne(2, true))).toEqual([{ sorte: "lance", siege: 2, video: true }]);
    expect(s.suivre({ ...rien, etat: "entree", camera: true })).toEqual([]);
    expect(s.suivre({ ...rien, etat: "dans", camera: true, debut: 0 })).toEqual([{ sorte: "rejoint", siege: 0, video: true }]);
    t.v = 125_400;
    expect(s.suivre(rien)).toEqual([{ sorte: "fin", siege: 0, video: true, dureeS: 125 }]);
  });
  it("nous appelons : la durée part au décroché ; jamais décroché : sans réponse, aucune durée", () => {
    const t = { v: 0 };
    const s = new SuiviAppel(0, () => t.v);
    const seul: Instant = { ...rien, etat: "dans" };
    s.suivre(seul);
    t.v = 20_000;
    s.suivre({ ...seul, debut: 20_000 });
    t.v = 80_000;
    expect(s.suivre(rien)).toEqual([{ sorte: "fin", siege: 0, video: false, dureeS: 60 }]);
    s.suivre(seul);
    t.v = 110_000;
    expect(s.suivre(rien)).toEqual([{ sorte: "sansreponse", siege: 0, video: false }]);
  });
  it("deux appelants à la suite : le premier manqué, puis le second appelle", () => {
    const s = new SuiviAppel(0, () => 0);
    s.suivre(sonne(1, true));
    expect(s.suivre(sonne(2))).toEqual([
      { sorte: "manque", siege: 1, video: true },
      { sorte: "lance", siege: 2, video: false },
    ]);
    expect(s.suivre(rien)).toEqual([{ sorte: "manque", siege: 2, video: false }]);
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
  it("nous appelons : « lancé » une fois l'appel ouvert ; entrée ratée (serveur, micro) : aucune ligne", () => {
    const s = new SuiviAppel(3, () => 0);
    expect(s.suivre({ ...rien, etat: "entree" })).toEqual([]);
    expect(s.suivre(rien)).toEqual([]);
    s.suivre({ ...rien, etat: "entree" });
    expect(s.suivre({ ...rien, etat: "dans" })).toEqual([{ sorte: "lance", siege: 3, video: false }]);
    expect(s.suivre({ ...rien, refus: true })).toEqual([{ sorte: "refusee", siege: 3, video: false }]);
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
    s.suivre({ ...rien, etat: "entree" });
    expect(s.suivre({ ...rien, etat: "dans", debut: 0 })).toEqual([{ sorte: "rejoint", siege: 0, video: false }]);
  });
});
