// @vitest-environment happy-dom
// Nettoyage unique de l'ancien service : ses bases et ses entrées d'onglet partent, jamais celle
// du compte.
import { describe, expect, it } from "vitest";
import { COMPTE_DB } from "../account/persist";
import { BASES_RETIREES, effacerAnciennesBases } from "./anciennes-bases";

describe("bases de l'ancien service", () => {
  it("supprime chaque base retirée, jamais le compte", () => {
    const vues: string[] = [];
    effacerAnciennesBases({ deleteDatabase: (n: string) => (vues.push(n), {} as IDBOpenDBRequest) });
    expect(vues).toEqual([...BASES_RETIREES]);
    expect(vues).not.toContain(COMPTE_DB);
  });

  it("retire les entrées d'onglet de l'ancien service, garde les autres", () => {
    for (const k of ["shh.og", "shh.ol", "shhdrop-salon-lien", "shhdrop-partages-onglet:abc", "shh-section", "autre"]) sessionStorage.setItem(k, "x");
    effacerAnciennesBases(undefined);
    expect(Object.keys(sessionStorage)).toEqual(["autre"]);
    sessionStorage.clear();
  });

  it("stockage refusé : aucune erreur", () => {
    expect(() =>
      effacerAnciennesBases({
        deleteDatabase: () => {
          throw new DOMException("refusé", "SecurityError");
        },
      }),
    ).not.toThrow();
  });
});
