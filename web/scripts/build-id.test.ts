// buildId (vite.config.ts) : un build sans identifiant valide échoue ;
// « dev » reste possible pour vite dev et les tests.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { buildId, buildVersion, VERSION_RE } from "../vite.config";

const saved = process.env.SHH_BUILD_ID;
afterEach(() => {
  if (saved === undefined) delete process.env.SHH_BUILD_ID;
  else process.env.SHH_BUILD_ID = saved;
});

describe("buildId", () => {
  it("prend SHH_BUILD_ID, ramené à 7 caractères (7 à 40 chiffres hexadécimaux)", () => {
    process.env.SHH_BUILD_ID = "abcdef0";
    expect(buildId("build")).toBe("abcdef0");
    process.env.SHH_BUILD_ID = "0123456789abcdef0123456789abcdef01234567";
    expect(buildId("build")).toBe("0123456");
  });

  it.each(["dev", "abc123", "ABCDEF0", "abcdef0 ", "0123456789abcdef0123456789abcdef012345678", "abcdefg"])(
    "build : SHH_BUILD_ID « %s » refusé, aucun repli « dev »",
    (id) => {
      process.env.SHH_BUILD_ID = id;
      expect(() => buildId("build")).toThrow(/identifiant de build/);
    },
  );

  it("vite dev et tests : « dev » si l'identifiant est invalide", () => {
    process.env.SHH_BUILD_ID = "pas-un-hash";
    expect(buildId("serve")).toBe("dev");
  });

  it("sans SHH_BUILD_ID, dans le dépôt : le commit courant (git)", () => {
    delete process.env.SHH_BUILD_ID;
    expect(buildId("build")).toMatch(/^[0-9a-f]{7}$/);
  });
});

// buildVersion (vite.config.ts) : numéro publié de la Release (SHH_VERSION), affiché à la place
// du commit. Absent : null (le commit s'affiche) ; hors format : le build échoue, jamais un
// numéro faux ni un repli silencieux.
describe("buildVersion", () => {
  const savedV = process.env.SHH_VERSION;
  afterEach(() => {
    if (savedV === undefined) delete process.env.SHH_VERSION;
    else process.env.SHH_VERSION = savedV;
  });

  it("prend SHH_VERSION x.y.z, tel quel", () => {
    for (const v of ["1.0.1", "0.0.0", "10.20.300"]) {
      process.env.SHH_VERSION = v;
      expect(buildVersion()).toBe(v);
    }
  });

  it("absent ou vide : aucun numéro", () => {
    delete process.env.SHH_VERSION;
    expect(buildVersion()).toBeNull();
    process.env.SHH_VERSION = "";
    expect(buildVersion()).toBeNull();
  });

  it.each(["1.0", "v1.0.1", "web-v1.0.1", "01.0.1", "1.0.1 ", "1.0.1-rc1", "1234567.0.0", "abcdef0", "1.0.1\n"])(
    "SHH_VERSION « %s » refusé : le build échoue",
    (v) => {
      process.env.SHH_VERSION = v;
      expect(() => buildVersion()).toThrow(/numéro de version invalide/);
    },
  );

  it("même forme que l'étiquette (version_valide, deploy/provenance.sh)", () => {
    const provenance = readFileSync(fileURLToPath(new URL("../../deploy/provenance.sh", import.meta.url)), "utf8");
    const bash = /^version_valide\(\) \{\n\t\[\[ \$1 =~ (\S+) \]\]$/mu.exec(provenance)?.[1];
    expect(bash).toBeDefined();
    expect(VERSION_RE.source).toBe(bash);
  });
});
