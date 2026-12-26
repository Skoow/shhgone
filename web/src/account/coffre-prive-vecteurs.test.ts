// Vecteurs communs du contenu du coffre privé (engine/vectors/coffre-prive-v1.json, écrits par le
// moteur des apps, engine/messagerie/tests/coffres.rs) : le site lit et réécrit chaque coffre octet
// pour octet comme le moteur, et refuse les mêmes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { priveDeJson, priveEnJson } from "./vaults";

type Cas = { label: string; json: string; relu: string; erreur?: string };
const V: { prive: Cas[]; refus: Cas[] } = JSON.parse(readFileSync(new URL("../../../engine/vectors/coffre-prive-v1.json", import.meta.url), "utf8"));
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("coffre privé : vecteurs communs avec le moteur des apps", () => {
  it("chaque coffre est lu puis réécrit octet pour octet", () => {
    expect(V.prive.length).toBe(10);
    for (const c of V.prive) expect(dec(priveEnJson(priveDeJson(enc(c.json)))), c.label).toBe(c.relu);
  });

  it("« bloque_par » (apps) : lu, gardé et réécrit après « demandes »", () => {
    const c = V.prive.find((x) => x.label === "messagerie")!;
    const p = priveDeJson(enc(c.json));
    expect(p.bloquePar).toEqual(["06".repeat(32), "07".repeat(32)]);
    expect(Object.keys(JSON.parse(dec(priveEnJson(p)))).slice(-3)).toEqual(["demandes", "bloque_par", "bloques_infos"]);
  });

  it("« bloques_infos » (apps) : lu, gardé et réécrit après « bloque_par »", () => {
    const c = V.prive.find((x) => x.label === "messagerie")!;
    expect(priveDeJson(enc(c.json)).bloquesInfos).toEqual([
      { ik: "04".repeat(32), pseudo: "max", nom: 'Max "M" é', depuis: 20812 },
      { ik: "08".repeat(32), pseudo: "", nom: "", depuis: 0 },
    ]);
  });

  it("chaque refus est refusé", () => {
    expect(V.refus.length).toBe(25);
    for (const c of V.refus) expect(() => priveDeJson(enc(c.json)), c.label).toThrow(c.erreur ?? "coffre_illisible");
  });
});
