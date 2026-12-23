// Pièce reçue qui peut exécuter du code : la vraie règle, avec le vrai moteur (nom nettoyé).
import { expect, it } from "vitest";
import type { Bulle } from "./conversation";
import { loadSalonEngine } from "./engine";
import { risquee } from "./salon.svelte";

const piece = (nom: string, moi = false) => ({ moi, piece: { nom } }) as unknown as Bulle;

it.each([
  ["outil.exe", true],
  ["logo.svg", true],
  ["photo\u202egpj.exe", true],
  ["outil.e\u200bxe", true],
  ["notes.pdf", false],
  ["photo.jpg", false],
])("%j : %s", async (nom, risque) => {
  const eng = await loadSalonEngine();
  expect(risquee(eng, piece(nom))).toBe(risque);
  expect(risquee(eng, piece(nom, true))).toBe(false); // notre propre fichier
});
