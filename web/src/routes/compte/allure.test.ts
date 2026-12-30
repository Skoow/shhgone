import { describe, expect, it } from "vitest";
import { allure } from "./allure";

describe("allure du dessin", () => {
  for (const [marque, modele, attendu] of [
    ["Apple", "iPhone 17 Pro Max", "ilot ronds"],
    ["Apple", "iPhone Air", "ilot ronds"],
    ["Apple", "iPhone 14 Pro", "ilot ronds"],
    ["Apple", "iPhone 14 Plus", "encoche ronds"],
    ["Apple", "iPhone 16e", "encoche ronds"],
    ["Apple", "iPhone XR", "encoche ronds"],
    ["Apple", "iPhone SE (3rd generation)", "bouton ronds"],
    ["Google", "Pixel 9 Pro", "point ronds"],
    ["Google", "Pixel 9 Pro Fold", "point ronds pliant"],
    ["Samsung", "Galaxy S25", "point moyens"],
    ["Samsung", "Galaxy S24 Ultra", "point carres"],
    ["Samsung", "Galaxy Z Fold7", "point moyens pliant"],
    [null, null, "point moyens"],
  ] as const)
    it(`${marque} ${modele}`, () => {
      const a = allure(marque, modele);
      expect(`${a.decoupe} ${a.coins}${a.pliant ? " pliant" : ""}`).toBe(attendu);
    });
});
