// audit.mjs : un audit qui n'a pas pu se faire (registre injoignable) fait échouer la CI.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

/** Lance audit.mjs avec un faux `npm` qui rend cette sortie, en échec comme le vrai. */
function audit(sortie: string): number | null {
  const dir = mkdtempSync(join(tmpdir(), "audit-"));
  try {
    writeFileSync(join(dir, "sortie"), sortie);
    writeFileSync(join(dir, "npm"), `#!/bin/sh\ncat '${dir}/sortie'\nexit 1\n`);
    chmodSync(join(dir, "npm"), 0o755);
    return spawnSync(process.execPath, [new URL("./audit.mjs", import.meta.url).pathname], { env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` } }).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const avis = (severity: string) => JSON.stringify({ vulnerabilities: { x: { via: [{ severity, url: "https://github.com/advisories/GHSA-essai" }] } } });

describe("scripts/audit.mjs", () => {
  it("rien, ou moins que « high » : réussi ; « high » : échec", () => {
    expect(audit('{"vulnerabilities":{}}')).toBe(0);
    expect(audit(avis("moderate"))).toBe(0);
    expect(audit(avis("high"))).toBe(1);
  });
  it("audit impossible (erreur du registre, rapport sans « vulnerabilities ») : échec", () => {
    expect(audit('{"message":"request failed","error":{"summary":"","detail":""}}')).toBe(1);
    expect(audit("{}")).toBe(1);
  });
});
