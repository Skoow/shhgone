// @vitest-environment happy-dom
// retrouverDuree (vocaux et vidéos enregistrés par MediaRecorder, sans durée écrite) : saut
// au-delà de la fin tant que la durée est inconnue, puis retour au début ; rien si elle est connue.
import { describe, expect, it } from "vitest";
import { retrouverDuree } from "./duree";

function faux(duree: number, balise: "audio" | "video" = "video") {
  const m = document.createElement(balise);
  let d = duree;
  let t = 0;
  Object.defineProperty(m, "duration", { get: () => d });
  Object.defineProperty(m, "currentTime", { get: () => t, set: (v: number) => (t = v) });
  return { m, pose: (v: number) => ((d = v), m.dispatchEvent(new Event("durationchange"))), temps: () => t };
}

describe("retrouverDuree", () => {
  for (const balise of ["audio", "video"] as const) {
    it(`${balise} : durée inconnue → saut à la fin, puis retour au début quand elle est connue`, () => {
      const f = faux(Infinity, balise);
      retrouverDuree({ currentTarget: f.m } as unknown as Event);
      expect(f.temps()).toBe(Number.MAX_SAFE_INTEGER);
      f.pose(Infinity); // toujours inconnue : on attend
      expect(f.temps()).toBe(Number.MAX_SAFE_INTEGER);
      f.pose(12.5);
      expect(f.temps()).toBe(0);
      // Une fois retrouvée : plus d'écoute (la lecture n'est pas ramenée au début ensuite).
      (f.m as HTMLMediaElement).currentTime = 7;
      f.pose(12.5);
      expect(f.temps()).toBe(7);
    });
  }
  it("durée connue : rien", () => {
    const f = faux(30);
    retrouverDuree({ currentTarget: f.m } as unknown as Event);
    expect(f.temps()).toBe(0);
  });
});
