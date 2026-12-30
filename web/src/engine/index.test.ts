// Couche du moteur pour le site (index.ts) : panique et effacement de la mémoire. Une vraie panique
// n'est pas provoquable (aucun export ne panique) : elle est simulée par une RuntimeError et par
// l'appel du gestionnaire que le moteur appelle sur une panique.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as F from "./index";
import { engineMemory, loadEngine } from "./load";

afterEach(() => vi.restoreAllMocks());

const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);
const K = () => new Uint8Array(32).fill(9);

async function panique(): Promise<void> {
  const e = await loadEngine();
  vi.spyOn(e.wasm, "clePrive").mockImplementationOnce(() => {
    throw new WebAssembly.RuntimeError("unreachable");
  });
  expect(await errorOf(F.clePrive(K()))).toBe("paquet_corrompu");
}

describe("panique du moteur (spec moteur §7)", () => {
  it("RuntimeError : paquet_corrompu ; au prochain appel, instance neuve (une fois) et gestionnaire réarmé", async () => {
    await F.clePrive(K());
    await panique();
    const e = await loadEngine();
    const reset = vi.spyOn(e.wasm, "__wbg_reset_state");
    const arm = vi.spyOn(e.wasm, "setPanicHandler");
    expect((await F.clePrive(K())).length).toBe(32);
    await F.clePrive(K());
    expect(reset).toHaveBeenCalledTimes(1);
    expect(arm).toHaveBeenCalledTimes(1);
  });

  it("panique dite par le moteur : la règle du nom de compte de l'instance arrêtée est refusée, puis une instance neuve marche", async () => {
    await panique();
    const e = await loadEngine();
    let onPanic: (() => void) | undefined;
    vi.spyOn(e.wasm, "setPanicHandler").mockImplementation((f: Function) => void (onPanic = f as () => void));
    const m = await F.moteurPseudo();
    expect(m.pseudoNouveau("Lea")).toBe("Lea");
    onPanic!();
    expect(() => m.pseudoNouveau("Lea")).toThrow("paquet_corrompu");
    vi.restoreAllMocks();
    expect((await F.moteurPseudo()).pseudoNouveau("Lea")).toBe("Lea");
  });

  it("erreur ordinaire du moteur : rendue telle quelle, l'instance reste", async () => {
    const e = await loadEngine();
    const reset = vi.spyOn(e.wasm, "__wbg_reset_state");
    expect(await errorOf(F.cleRecupLire("AB"))).toBe("cle_recup_longueur");
    expect((await F.clePrive(K())).length).toBe(32);
    expect(reset).not.toHaveBeenCalled();
  });
});

describe("mémoire après une panique", () => {
  it("la mémoire de l'instance arrêtée est mise à zéro avant l'instance neuve", async () => {
    const e = await loadEngine();
    await F.clePrive(K());
    const old = engineMemory(e);
    const bytes = new Uint8Array(old.buffer);
    bytes.fill(0xa5, bytes.length - 64); // témoin
    await panique();
    expect((await F.clePrive(K())).length).toBe(32);
    expect(engineMemory(e)).not.toBe(old);
    expect(new Uint8Array(old.buffer).every((b) => b === 0)).toBe(true);
  });
});
