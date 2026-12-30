import { describe, expect, it } from "vitest";
import v from "../../../engine/vectors/telephone-v1.json";
import { nomTelephone, telephoneDeclare } from "./telephone";

describe("téléphone déclaré par l'app (vecteurs communs)", () => {
  const maintenant = Date.parse(v.maintenant);
  for (const c of v.cas)
    it(c.nom, () => {
      const t = telephoneDeclare(c.telephone, maintenant);
      expect(t).toEqual(c.attendu);
      expect(nomTelephone(t)).toBe(c.affiche);
    });
  it("champ absent", () => expect(telephoneDeclare(undefined, maintenant)).toBeNull());
});
