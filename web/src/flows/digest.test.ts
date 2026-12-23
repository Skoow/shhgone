// Empreinte SHA-256 d'un fichier du composeur : gardée une fois calculée ; un échec passager
// (moteur pas encore chargé) n'est pas définitif.
import { expect, it, vi } from "vitest";

const fileSha256 = vi.hoisted(() => vi.fn<(b: Blob) => Promise<string>>());
vi.mock("../index", () => ({ fileSha256 }));
const { digestAsync, digestOf } = await import("./digest.svelte");

it("échec affiché, puis refait à l'envoi et affiché juste ; un seul calcul une fois réussi", async () => {
  const b = new Blob(["a"]);
  fileSha256.mockRejectedValueOnce(new Error("reseau")).mockResolvedValue("ab".repeat(32));
  expect(digestOf(b)).toBeNull();
  await vi.waitFor(() => expect(digestOf(b)).toBe("erreur"));
  expect(fileSha256).toHaveBeenCalledTimes(1); // l'affichage seul ne relance pas en boucle
  await expect(digestAsync(b)).resolves.toBe("ab".repeat(32));
  expect(digestOf(b)).toBe("ab".repeat(32));
  await digestAsync(b);
  expect(fileSha256).toHaveBeenCalledTimes(2);
});
