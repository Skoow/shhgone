// Règles du pseudo affichées pendant la saisie : mêmes bornes que le moteur (texte.rs) et même
// verdict que les vecteurs communs (compte-v3.json, section `pseudo`).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { PSEUDO_MAX, PSEUDO_MIN, raisonPseudo, reglesPseudo } from "./regles-pseudo";

const racine = new URL("../../../", import.meta.url);
const vecteurs = JSON.parse(readFileSync(new URL("engine/vectors/compte-v3.json", racine), "utf8")) as { pseudo: { label: string; entree_hex: string; error?: string; nouveau?: boolean }[] };

it("message d'erreur de longueur : les bornes du moteur", () => {
  for (const d of [fr, en]) expect(d["account.err.pseudoLongueur"].match(/\d+/g)!.map(Number)).toEqual([PSEUDO_MIN, PSEUDO_MAX]);
});

describe("règles du nom de compte", () => {
  it("bornes : celles du moteur (PSEUDO_NOUVEAU_MIN, PSEUDO_MAX de texte.rs)", () => {
    const rs = readFileSync(new URL("engine/core/src/texte.rs", racine), "utf8");
    expect(rs).toContain(`pub const PSEUDO_NOUVEAU_MIN: usize = ${PSEUDO_MIN};`);
    expect(rs).toContain(`pub const PSEUDO_MAX: usize = ${PSEUDO_MAX};`);
  });

  it("vecteurs communs : une erreur du moteur est une règle non tenue ; un pseudo à choisir les tient toutes", () => {
    expect(vecteurs.pseudo.length).toBeGreaterThan(20);
    for (const c of vecteurs.pseudo) {
      const v = new TextDecoder().decode(Uint8Array.from(c.entree_hex.match(/../g) ?? [], (h) => parseInt(h, 16)));
      const r = reglesPseudo(v);
      if (c.error === "pseudo_longueur") expect(r.longueur, c.label).toBe(false);
      else if (c.error === "pseudo_caracteres") expect(r.caracteres, c.label).toBe(false);
      else if (!c.nouveau) expect(r.caracteres && r.longueur, c.label).toBe(false); // « - » ou 2 caractères : seulement un pseudo déjà pris
      else expect(r, c.label).toEqual({ lettres: true, speciaux: true, debut: true, caracteres: true, longueur: true });
      // Caractères : les deux lignes de la liste et la place de _ à la fois.
      expect(r.caracteres, c.label).toBe(r.lettres && r.speciaux && r.debut);
    }
  });

  it("saisie en cours : vide, trop court, accent, trop long, valide", () => {
    expect(reglesPseudo("")).toEqual({ lettres: false, speciaux: false, debut: false, caracteres: false, longueur: false });
    expect(reglesPseudo("a")).toEqual({ lettres: true, speciaux: true, debut: true, caracteres: true, longueur: false });
    expect(reglesPseudo("Léa")).toEqual({ lettres: false, speciaux: true, debut: true, caracteres: false, longueur: true });
    expect(reglesPseudo("a".repeat(25))).toEqual({ lettres: true, speciaux: true, debut: true, caracteres: true, longueur: false });
    expect(reglesPseudo("  Lea42 ")).toEqual({ lettres: true, speciaux: true, debut: true, caracteres: true, longueur: true });
    // 8 décembre : une lettre ou un chiffre hors de A-Z a-z 0-9 fait passer la ligne 1 au rouge ;
    // tout autre caractère que _ (espace, tiret, ponctuation, émoji), la ligne 2.
    expect(reglesPseudo("Le__a1_")).toMatchObject({ lettres: true, speciaux: true, debut: true, caracteres: true, longueur: true });
    expect(reglesPseudo("Le-a")).toMatchObject({ lettres: true, speciaux: false, caracteres: false });
    expect(reglesPseudo("a_")).toMatchObject({ caracteres: true, longueur: false });
    expect(reglesPseudo("Le a")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("Lea!")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("abc.def")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("<script>")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("ab😀")).toMatchObject({ lettres: true, speciaux: false });
    expect(reglesPseudo("_Lea")).toMatchObject({ lettres: true, speciaux: true, debut: false, caracteres: false });
    expect(reglesPseudo("Léa_")).toMatchObject({ lettres: false, speciaux: true, debut: true });
    expect(reglesPseudo("Lea٣")).toMatchObject({ lettres: false });
  });

  it("motif précis (2 décembre) : caractères, début, longueur ; rien si vide ou valide ; d'accord avec les règles et les vecteurs", () => {
    expect(["", "  ", "Lea42", "Le_a_1_"].map(raisonPseudo)).toEqual([null, null, null, null]);
    expect(raisonPseudo("Léa")).toBe("caracteres");
    expect(raisonPseudo("Lea!")).toBe("caracteres");
    expect(raisonPseudo("_Lea")).toBe("debut");
    expect(raisonPseudo("Le-a")).toBe("caracteres");
    expect(raisonPseudo("a__")).toBe("court");
    expect(raisonPseudo("al")).toBe("court");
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
