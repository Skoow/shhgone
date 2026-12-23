// Calcul d'avance de K_mdp (brouillon) quand le moteur le refuse : un seul essai, pas une boucle.
import { expect, it, vi } from "vitest";

const calcul = vi.hoisted(() => vi.fn(async () => Promise.reject(new Error("argon2_echec"))));
vi.mock("../engine", async (orig) => ({ ...(await orig<typeof import("../engine")>()), passwordKeyForCreate: calcul }));
const { createDraft } = await import("./draft");

it("calcul refusé : pas relancé tant que le mot de passe ne change pas", async () => {
  const d = createDraft("https://demo.test", { fetch: (async () => new Response("", { status: 503 })) as typeof fetch, retryDelayMs: 1, solveCaptcha: async () => ({ kind: "pow", payload: "x" }) });
  d.password("Kq7!mP2#x?a");
  d.sync([{ id: "a", data: new Blob(["x"]) }]);
  await new Promise((r) => setTimeout(r, 50));
  d.sync([{ id: "a", data: new Blob(["x"]) }, { id: "b", data: new Blob(["y"]) }]);
  await new Promise((r) => setTimeout(r, 50));
  expect(calcul).toHaveBeenCalledTimes(1);
  d.password("Kq7!mP2#x?b");
  await vi.waitFor(() => expect(calcul).toHaveBeenCalledTimes(2));
  await d.abandon();
});
