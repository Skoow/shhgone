import { describe, expect, it } from "vitest";
import { decider, type EtatRegles } from "./regles";

const A = "a".repeat(64);
const B = "b".repeat(64);
const E = "e".repeat(64);
const vide: EtatRegles = { vues: new Set() };

describe("decider : chaque branche", () => {
  it("1re demande d'une IK : nouvelle", () => {
    expect(decider({ ik: A, empreinte: E }, vide)).toBe("nouvelle");
    expect(decider({ ik: A, empreinte: E }, { vues: new Set(), refuses: [B], bloques: [B], contacts: [{ ik: B, pseudo: "b", verifie: false, depuis: 1 }] })).toBe("nouvelle");
  });

  it("IK refusée : seconde", () => {
    expect(decider({ ik: A, empreinte: E }, { vues: new Set(), refuses: [A] })).toBe("seconde");
  });

  it("IK bloquée : ignorée, même refusée, même déjà vue", () => {
    expect(decider({ ik: A, empreinte: E }, { vues: new Set([E]), refuses: [A], bloques: [A] })).toBe("ignoree");
  });

  it("empreinte déjà ouverte (dépôt copié) : déjà vue, même d'une IK refusée", () => {
    expect(decider({ ik: A, empreinte: E }, { vues: new Set([E]), refuses: [A] })).toBe("deja_vue");
  });

  it("IK déjà contact : déjà vue (jamais deux contacts)", () => {
    expect(decider({ ik: A, empreinte: E }, { vues: new Set(), contacts: [{ ik: A, pseudo: "a", verifie: true, depuis: 1 }] })).toBe("deja_vue");
  });
});
