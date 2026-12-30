// Chargement vérifié du moteur (spec moteur §7) : source du .wasm du build (source.verified.ts).
// Le chemin réel (navigateur, CSP, Trusted Types, empreinte refusée) : ui-e2e/hygiene.spec.ts.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WASM = readFileSync(new URL("./pkg/shhdrop_wasm_bg.wasm", import.meta.url));

vi.mock("virtual:shh-engine", () => ({
  src: "/assets/engine-AbCd1234.wasm",
  integrity: "sha384-moteur",
}));

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const errorOf = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

describe("production (source.verified.ts)", () => {
  it("le .wasm est lu avec son empreinte, même origine, sans redirection", async () => {
    const f = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", f);
    const { wasmBytes } = await import("./source.verified");
    expect(new Uint8Array(await wasmBytes())).toEqual(new Uint8Array([1, 2, 3]));
    expect(f.mock.calls).toEqual([["/assets/engine-AbCd1234.wasm", { integrity: "sha384-moteur", credentials: "same-origin", redirect: "error" }]]);
  });

  it("octets refusés par le navigateur (empreinte), coupure, statut d'erreur, corps interrompu : Error(\"reseau\")", async () => {
    const { wasmBytes } = await import("./source.verified");
    for (const f of [
      async () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response("", { status: 404 }),
      async () => ({ ok: true, arrayBuffer: () => Promise.reject(new TypeError("coupé")) }),
    ]) {
      vi.stubGlobal("fetch", f);
      expect(await errorOf(wasmBytes)).toBe("reseau");
    }
  });
});

describe("loadEngine", () => {
  it("échec de lecture : Error(\"reseau\"), aucun moteur rendu ; l'appel suivant relit le fichier et réussit", async () => {
    let fail = true;
    const read = vi.fn(async () => {
      if (fail) throw new Error("reseau");
      return WASM.buffer.slice(WASM.byteOffset, WASM.byteOffset + WASM.byteLength);
    });
    vi.doMock("./source", () => ({ wasmBytes: read }));
    const { loadEngine } = await import("./load");
    expect(await errorOf(loadEngine)).toBe("reseau");
    fail = false;
    const e = await loadEngine();
    expect(read).toHaveBeenCalledTimes(2);
    expect(e.module).toBeInstanceOf(WebAssembly.Module);
    expect(typeof e.wasm.clePrive).toBe("function");
    expect(await loadEngine()).toBe(e);
  });
});
