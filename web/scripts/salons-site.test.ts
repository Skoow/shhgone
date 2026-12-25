// Réglages de construction du compte et des salons (vite.config.ts) : les salons suivent le compte,
// et SHH_SITE_SALONS=0 les retire seuls (avant de couper SHH_SALONS sur le serveur).
import { afterEach, describe, expect, it, vi } from "vitest";
import { comptesActifs, salonsActifs } from "../vite.config";

afterEach(() => vi.unstubAllEnvs());

describe("salonsActifs", () => {
  it.each([
    // SHH_SITE_COMPTES, SHH_SITE_SALONS, démo → compte, salons
    ["1", undefined, false, true, true],
    ["1", "", false, true, true],
    ["1", "1", false, true, true],
    ["1", "0", false, true, false],
    [undefined, undefined, false, false, false],
    [undefined, "1", false, false, false],
    ["1", "1", true, true, false],
  ])("comptes=%s salons=%s démo=%s : compte %s, salons %s", (comptes, salons, demo, c, s) => {
    vi.stubEnv("SHH_SITE_COMPTES", comptes);
    vi.stubEnv("SHH_SITE_SALONS", salons);
    expect(comptesActifs(demo)).toBe(c);
    expect(salonsActifs(demo)).toBe(s);
  });

  it("autre valeur : le build échoue, jamais un site avec des salons qu'on croyait coupés", () => {
    vi.stubEnv("SHH_SITE_COMPTES", "1");
    vi.stubEnv("SHH_SITE_SALONS", "non");
    expect(() => salonsActifs(false)).toThrow(/SHH_SITE_SALONS/);
  });
});
