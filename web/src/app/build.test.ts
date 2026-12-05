// Version affichée dans le pied de page (demande du 4 décembre) : « 1.0.1 » pour une Release,
// sinon le commit court ; jamais une valeur hors format.
import { describe, expect, it } from "vitest";
import { BUILD_ID, readBuildId, readVersion, SHOWN, shownVersion, VERSION } from "./build";

describe("version du site", () => {
  it("numéro publié : forme exacte des étiquettes web-v<x.y.z>", () => {
    for (const v of ["1.0.1", "0.0.0", "12.345.678901"]) expect(readVersion(v)).toBe(v);
    for (const v of ["", "1.0", "1.0.1.2", "01.0.1", "1.0.1 ", "v1.0.1", "1.0.1-rc", "1234567.0.0", "abcdef0", null, undefined, 101])
      expect(readVersion(v), String(v)).toBeNull();
  });

  it("commit court : 7 chiffres hexadécimaux ou « dev »", () => {
    expect(readBuildId("abcdef0")).toBe("abcdef0");
    expect(readBuildId("dev")).toBe("dev");
    for (const v of ["ABCDEF0", "abcdef01", "1.0.1", "", undefined]) expect(readBuildId(v)).toBe("dev");
  });

  it("pied de page : le numéro s'il est connu, sinon le commit", () => {
    expect(shownVersion("1.0.1", "abcdef0")).toBe("1.0.1");
    expect(shownVersion(null, "abcdef0")).toBe("abcdef0");
  });

  it("sous vitest (aucun build) : pas de numéro, « dev »", () => {
    expect(VERSION).toBeNull();
    expect(BUILD_ID).toBe("dev");
    expect(SHOWN).toBe("dev");
  });
});
