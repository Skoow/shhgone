import { describe, expect, it } from "vitest";
import { dateParis, prochainMinuitParis, veilleParis } from "./jour-paris";

const utc = (s: string) => Date.parse(s);

// Mêmes cas que server/internal/paris/paris_test.go (point 14 : minuit à Paris, heure d'été comprise).
describe("jour de Paris", () => {
  it("la date change à minuit à Paris, pas à minuit UTC", () => {
    for (const [instant, date] of [
      ["2026-12-05T22:59:59Z", "2026-12-05"],
      ["2026-12-05T23:00:00Z", "2026-12-06"],
      ["2026-12-06T00:30:00Z", "2026-12-06"],
      ["2026-07-14T21:59:59Z", "2026-07-14"],
      ["2026-07-14T22:00:00Z", "2026-07-15"],
      ["2026-12-31T23:00:00Z", "2027-01-01"],
      ["2028-02-28T23:00:00Z", "2028-02-29"],
    ] as const) {
      expect(dateParis(utc(instant)), instant).toBe(date);
    }
    expect(veilleParis(utc("2027-01-01T00:30:00Z"))).toBe("2026-12-31");
    expect(veilleParis(utc("2026-03-01T12:00:00Z"))).toBe("2026-02-28");
  });

  it("prochain minuit autour des changements d'heure (dernier dimanche de mars et d'octobre)", () => {
    for (const [avant, minuit] of [
      ["2026-03-28T12:00:00Z", "2026-03-28T23:00:00Z"], // minuit du 29, heure d'hiver
      ["2026-03-29T01:30:00Z", "2026-03-29T22:00:00Z"], // jour de 23 h → minuit du 30, heure d'été
      ["2026-10-24T12:00:00Z", "2026-10-24T22:00:00Z"],
      ["2026-10-25T00:30:00Z", "2026-10-25T23:00:00Z"], // jour de 25 h
      ["2027-03-28T05:00:00Z", "2027-03-28T22:00:00Z"],
      ["2027-10-31T05:00:00Z", "2027-10-31T23:00:00Z"],
      ["2026-12-05T23:00:00Z", "2026-12-06T23:00:00Z"], // à minuit pile : le suivant
    ] as const) {
      expect(new Date(prochainMinuitParis(utc(avant))).toISOString(), avant).toBe(new Date(utc(minuit)).toISOString());
    }
  });
});
