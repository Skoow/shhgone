// Règles du pseudo affichées pendant la saisie : mêmes bornes que le moteur (texte.rs) et même
// verdict que les vecteurs communs (compte-v3.json, section `pseudo`).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PSEUDO_MAX, PSEUDO_MIN, raisonPseudo, reglesPseudo } from "./regles-pseudo";

const racine = new URL("../../../", import.meta.url);
const vecteurs = JSON.parse(readFileSync(new URL("engine/vectors/compte-v3.json", racine), "utf8")) as { pseudo: { label: string; entree_hex: string; error?: string }[] };

describe("règles du pseudo", () => {
  it("bornes : celles du moteur (PSEUDO_MIN, PSEUDO_MAX de texte.rs)", () => {
    const rs = readFileSync(new URL("engine/core/src/texte.rs", racine), "utf8");
    expect(rs).toContain(`pub const PSEUDO_MIN: usize = ${PSEUDO_MIN};`);
    expect(rs).toContain(`pub const PSEUDO_MAX: usize = ${PSEUDO_MAX};`);
  });

  it("vecteurs communs : une erreur du moteur est une règle non tenue ; un pseudo accepté tient les deux", () => {
    expect(vecteurs.pseudo.length).toBeGreaterThan(20);
    for (const c of vecteurs.pseudo) {
      const v = new TextDecoder().decode(Uint8Array.from(c.entree_hex.match(/../g) ?? [], (h) => parseInt(h, 16)));
      const r = reglesPseudo(v);
      if (c.error === "pseudo_longueur") expect(r.longueur, c.label).toBe(false);
      else if (c.error === "pseudo_caracteres") expect(r.caracteres, c.label).toBe(false);
      else if (c.error === undefined) expect(r, c.label).toEqual({ lettres: true, speciaux: true, caracteres: true, longueur: true });
      // Caractères : les deux lignes de la liste à la fois.
      expect(r.caracteres, c.label).toBe(r.lettres && r.speciaux);
    }
  });

  it("saisie en cours : vide, trop court, accent, trop long, valide", () => {
    expect(reglesPseudo("")).toEqual({ lettres: false, speciaux: false, caracteres: false, longueur: false });
    expect(reglesPseudo("a")).toEqual({ lettres: true, speciaux: true, caracteres: true, longueur: false });
    expect(reglesPseudo("Léa")).toEqual({ lettres: false, speciaux: true, caracteres: false, longueur: true });
    expect(reglesPseudo("a".repeat(25))).toEqual({ lettres: true, speciaux: true, caracteres: true, longueur: false });
    expect(reglesPseudo("  Lea42 ")).toEqual({ lettres: true, speciaux: true, caracteres: true, longueur: true });
    // COMPTE-12 (6 décembre) : un caractère hors de A-Z a-z 0-9 - _ fait passer la règle 1 au
    // rouge ; la règle des séparateurs ne parle que de - et _ (au bord ou doublés).
    expect(reglesPseudo("Le_a-1")).toMatchObject({ lettres: true, speciaux: true });
    expect(reglesPseudo("Le a")).toMatchObject({ lettres: false, speciaux: true });
    expect(reglesPseudo("Lea!")).toMatchObject({ lettres: false, speciaux: true });
    expect(reglesPseudo("abc.def")).toMatchObject({ lettres: false, speciaux: true });
    expect(reglesPseudo("<script>")).toMatchObject({ lettres: false, speciaux: true });
    expect(reglesPseudo("ab😀")).toMatchObject({ lettres: false, speciaux: true });
    expect(reglesPseudo("_Lea")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("Le--a")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("Léa_")).toMatchObject({ lettres: false, speciaux: false });
    expect(reglesPseudo("Lea٣")).toMatchObject({ lettres: false });
  });

  it("motif précis (2 décembre) : caractères, séparateur, longueur ; rien si vide ou valide ; d'accord avec les règles et les vecteurs", () => {
    expect(["", "  ", "Lea42", "Le-a_1"].map(raisonPseudo)).toEqual([null, null, null, null]);
    expect(raisonPseudo("Léa")).toBe("caracteres");
    expect(raisonPseudo("Lea!")).toBe("caracteres");
    expect(raisonPseudo("-Lea")).toBe("separateur");
    expect(raisonPseudo("Lea_")).toBe("separateur");
    expect(raisonPseudo("Le--a")).toBe("separateur");
    expect(raisonPseudo("a")).toBe("court");
    expect(raisonPseudo("a".repeat(25))).toBe("long");
    for (const c of vecteurs.pseudo) {
      const v = new TextDecoder().decode(Uint8Array.from(c.entree_hex.match(/../g) ?? [], (h) => parseInt(h, 16)));
      const r = reglesPseudo(v);
      // Une règle non tenue a son motif ; toutes tenues : aucun.
      if (v.trim() !== "") expect(raisonPseudo(v) === null, c.label).toBe(r.caracteres && r.longueur);
    }
  });
});
