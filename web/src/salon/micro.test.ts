import { describe, expect, it } from "vitest";
import { ANNONCE_MS, FANTOME_MS, GLISSE_MAX_PX, GLISSE_MIN_PX, TOUCHE_MS, VOIX_MIN_MS, auRelacher, clicFantome, palierAnnonce, partGlisse, seuilGlisse } from "./micro";

describe("bouton micro du salon : règles du geste", () => {
  it("un appui court est une touche : verrouillé, jamais envoyé", () => {
    expect(auRelacher(0, null)).toBe("verrouiller");
    expect(auRelacher(TOUCHE_MS - 1, 5_000)).toBe("verrouiller");
  });

  it("un maintien relâché envoie, s'il y a assez de voix", () => {
    expect(auRelacher(TOUCHE_MS, VOIX_MIN_MS)).toBe("envoyer");
    expect(auRelacher(4_000, 3_700)).toBe("envoyer");
  });

  it("maintien relâché sans voix (micro encore en ouverture, autorisation demandée) : verrouillé", () => {
    expect(auRelacher(2_000, null)).toBe("verrouiller");
    expect(auRelacher(2_000, VOIX_MIN_MS - 1)).toBe("verrouiller");
  });

  it("seuil du glisser : 35 % de la ligne, borné", () => {
    expect(seuilGlisse(100)).toBe(GLISSE_MIN_PX);
    expect(seuilGlisse(300)).toBe(105);
    expect(seuilGlisse(1_200)).toBe(GLISSE_MAX_PX);
  });

  it("part du glisser : la gauche seulement, jusqu'à 1", () => {
    expect(partGlisse(40, 300)).toBe(0);
    expect(partGlisse(0, 300)).toBe(0);
    expect(partGlisse(Number.NaN, 300)).toBe(0);
    expect(partGlisse(-52.5, 300)).toBeCloseTo(0.5);
    expect(partGlisse(-105, 300)).toBe(1);
    expect(partGlisse(-500, 300)).toBe(1);
  });

  it("clic fantôme après un toucher : filtré peu après le relâchement ; le clavier jamais", () => {
    expect(clicFantome(10, 1)).toBe(true);
    expect(clicFantome(FANTOME_MS - 1, 1)).toBe(true);
    expect(clicFantome(FANTOME_MS, 1)).toBe(false);
    expect(clicFantome(10, 0)).toBe(false);
    expect(clicFantome(Number.POSITIVE_INFINITY, 1)).toBe(false); // jamais relâché
  });

  it("annonce de la durée : un palier toutes les 30 s, jamais à 0", () => {
    expect(palierAnnonce(0)).toBe(0);
    expect(palierAnnonce(ANNONCE_MS - 1)).toBe(0);
    expect(palierAnnonce(ANNONCE_MS)).toBe(1);
    expect(palierAnnonce(-5)).toBe(0);
    expect(palierAnnonce(95_000)).toBe(3);
  });
});
