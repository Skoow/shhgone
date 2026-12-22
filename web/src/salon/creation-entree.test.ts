// Création d'un salon : entrée du créateur ratée (réseau) après la création au serveur.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./engine", () => ({ loadSalonEngine: async () => ({ jetonGestion: () => new Uint8Array(32).fill(4) }) }));
vi.mock("./creation", () => ({
  preparer: async () => ({
    kLien: new Uint8Array(32).fill(1),
    sGestion: new Uint8Array(32).fill(2),
    kMaitre: new Uint8Array(32),
    cles: { free: vi.fn() },
    entetes: {},
    corps: {},
  }),
  oublier: vi.fn(),
}));
vi.mock("../captcha/pow", () => ({ solvePow: async () => ({ kind: "pow", payload: "x" }) }));
vi.mock("../transfer/api", async (orig) => ({
  ...(await orig<typeof import("../transfer/api")>()),
  captcha: async () => ({ challenge: {}, receivedAt: -10_000, expiresAt: Infinity, shownAt: "t" }),
}));
vi.mock("../account/session.svelte", async (orig) => ({ ...(await orig<typeof import("../account/session.svelte")>()), creerSalon: vi.fn(async () => ({})) }));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), detruire: vi.fn(async () => undefined) }));

import { detruire } from "./api";
import { ClientSalon } from "./client";
import { creer, oublier, vue } from "./salon.svelte";

/** `creer` jusqu'au bout, l'horloge avancée au fur et à mesure. */
async function creerJusquAuBout() {
  let fini = false;
  const p = creer(O).finally(() => (fini = true));
  while (!fini) {
    await vi.advanceTimersByTimeAsync(500);
    await new Promise((r) => setImmediate(r));
  }
  return p;
}

const O = { ttlHours: 24, maxMembers: 4 } as const;

beforeEach(() => {
  vi.stubGlobal("location", { origin: "https://shhgone.test", hash: "", pathname: "/" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  oublier();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(detruire).mockClear();
  vi.unstubAllGlobals();
});

describe("entrée du créateur ratée", () => {
  it("deux fois : salon détruit, rien gardé", async () => {
    const entrer = vi.spyOn(ClientSalon, "rejoindre").mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await creerJusquAuBout()).toEqual({ code: "reseau" });
    expect(entrer).toHaveBeenCalledTimes(2);
    expect(detruire).toHaveBeenCalledTimes(1);
    expect(vue.etape).toBe("vide");
  });

  it("une fois : réessayée, salon gardé", async () => {
    const entree = { jeton: "A".repeat(43), siege: 0, seq: 0, nonce: new Uint8Array(16), expiresInS: 3600, maxMembers: 4, budgetLeft: 0, appels: false };
    const entrer = vi.spyOn(ClientSalon, "rejoindre").mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(entree);
    const ouvrir = vi.spyOn(ClientSalon, "ouvrir").mockImplementation(() => {
      throw new Error("arrêt du test");
    });
    await creerJusquAuBout();
    expect(entrer).toHaveBeenCalledTimes(2);
    expect(ouvrir).toHaveBeenCalledTimes(1);
    expect(detruire).not.toHaveBeenCalled();
  });
});
