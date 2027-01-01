// Vecteurs communs du contenu du coffre privé (engine/vectors/coffre-prive-v1.json, écrits par le
// moteur des apps, engine/messagerie/tests/coffres.rs) : le site lit et réécrit chaque coffre octet
// pour octet comme le moteur, et refuse les mêmes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { priveDeJson, profilDeJson } from "./vaults";
import { priveEnJson, profilEnJson } from "./vaults.test-helper";

type Cas = { label: string; json: string; relu: string; erreur?: string };
const V: { prive: Cas[]; profil: Cas[]; refus: Cas[] } = JSON.parse(readFileSync(new URL("../../../engine/vectors/coffre-prive-v1.json", import.meta.url), "utf8"));
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("coffre privé : vecteurs communs avec le moteur des apps", () => {
  it("chaque coffre est lu puis réécrit octet pour octet", () => {
    expect(V.prive.length).toBe(17);
    for (const c of V.prive) expect(dec(priveEnJson(priveDeJson(enc(c.json)))), c.label).toBe(c.relu);
  });

  it("« bloque_par » (apps) : lu, gardé et réécrit après « demandes »", () => {
    const c = V.prive.find((x) => x.label === "messagerie")!;
    const p = priveDeJson(enc(c.json));
    expect(p.bloquePar).toEqual(["06".repeat(32), "07".repeat(32)]);
    expect(Object.keys(JSON.parse(dec(priveEnJson(p)))).slice(-3)).toEqual(["demandes", "bloque_par", "bloques_infos"]);
  });

  it("« scannes » (apps et site) : lu et réécrit", () => {
    expect(priveDeJson(enc(V.prive.find((x) => x.label === "scannes_seul")!.json)).scannes).toEqual(["09".repeat(32)]);
    const o = JSON.parse(V.prive.find((x) => x.label === "messagerie")!.json);
    const p = priveDeJson(enc(JSON.stringify({ ...o, scannes: ["09".repeat(32)] })));
    expect(Object.keys(JSON.parse(dec(priveEnJson(p)))).slice(-3)).toEqual(["bloque_par", "scannes", "bloques_infos"]);
    expect(() => priveDeJson(enc(JSON.stringify({ ...o, scannes: ["x"] })))).toThrow("coffre_illisible");
  });

  it("« bloques_infos » (apps) : lu, gardé et réécrit après « bloque_par »", () => {
    const c = V.prive.find((x) => x.label === "messagerie")!;
    expect(priveDeJson(enc(c.json)).bloquesInfos).toEqual([
      { ik: "04".repeat(32), pseudo: "max", nom: 'Max "M" é', depuis: 20812 },
      { ik: "08".repeat(32), pseudo: "", nom: "", depuis: 0 },
    ]);
  });

  it("identités ajoutées et « interdits » (apps) : le site modifie le coffre sans rien en perdre", () => {
    const json = V.prive.find((x) => x.label === "identites")!.json;
    const p = priveDeJson(enc(json));
    const modifie = JSON.parse(dec(priveEnJson({ ...p, pass: [{ id: "a" }], refuses: ["09".repeat(32)] })));
    const avant = JSON.parse(json);
    expect(avant.identites).toHaveLength(3);
    expect(modifie).toEqual({ ...avant, pass: [{ id: "a" }], refuses: ["09".repeat(32)] });
  });

  it("coffre de profil : lu puis réécrit octet pour octet, photos des identités ajoutées gardées par un changement du site", () => {
    expect(V.profil.length).toBe(2);
    for (const c of V.profil) expect(dec(profilEnJson(profilDeJson(enc(c.json)))), c.label).toBe(c.relu);
    const json = V.profil[0]!.json;
    const modifie = JSON.parse(dec(profilEnJson({ ...profilDeJson(enc(json)), langue: "en", photo: null })));
    expect(modifie).toEqual({ ...JSON.parse(json), langue: "en", photo: null });
  });

  it("chaque refus est refusé", () => {
    expect(V.refus.length).toBe(24);
    for (const c of V.refus) expect(() => priveDeJson(enc(c.json)), c.label).toThrow(c.erreur ?? "coffre_illisible");
  });
});
