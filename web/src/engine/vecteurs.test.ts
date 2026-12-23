// Vecteurs communs : une section vidée par erreur ferait passer les tests qui la parcourent.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const DOSSIER = new URL("../../../engine/vectors/", import.meta.url);

function vides(v: unknown, chemin: string): string[] {
  if (Array.isArray(v)) return v.length === 0 ? [chemin] : [];
  return typeof v === "object" && v !== null ? Object.entries(v).flatMap(([k, x]) => vides(x, `${chemin}.${k}`)) : [];
}

it("aucune section vide", () => {
  const fichiers = readdirSync(DOSSIER).filter((f) => f.endsWith(".json"));
  expect(fichiers.length).toBeGreaterThan(0);
  expect(fichiers.flatMap((f) => vides(JSON.parse(readFileSync(new URL(f, DOSSIER), "utf8")), f))).toEqual([]);
});
