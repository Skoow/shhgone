import { describe, expect, it } from "vitest";
import { isSupported } from "./env";

// Environnement complet (le Node de vitest a tout), puis une capacité retirée à la fois.
function full(): Record<string, unknown> {
  return {
    crypto: { subtle: {}, getRandomValues: () => {} },
    WebAssembly: {},
    Blob: { prototype: { stream: () => {} } },
    TextDecoder: function TextDecoder() {},
    AbortController: function AbortController() {},
  };
}
const asGlobal = (g: Record<string, unknown>) => g as unknown as typeof globalThis;

describe("isSupported (UI §9)", () => {
  it("vrai avec toutes les capacités, et sans Worker", () => {
    expect(isSupported(globalThis)).toBe(true);
    const g = full();
    expect("Worker" in g).toBe(false);
    expect(isSupported(asGlobal(g))).toBe(true);
  });

  const without: [string, (g: Record<string, unknown>) => void][] = [
    ["crypto", (g) => delete g.crypto],
    ["crypto.subtle", (g) => ((g.crypto as Record<string, unknown>).subtle = undefined)],
    ["crypto.getRandomValues", (g) => delete (g.crypto as Record<string, unknown>).getRandomValues],
    ["WebAssembly", (g) => delete g.WebAssembly],
    ["Blob", (g) => delete g.Blob],
    ["Blob.prototype.stream", (g) => delete (g.Blob as { prototype: Record<string, unknown> }).prototype.stream],
    ["TextDecoder", (g) => delete g.TextDecoder],
    ["AbortController", (g) => delete g.AbortController],
  ];
  it.each(without)("faux sans %s", (_, drop) => {
    const g = full();
    drop(g);
    expect(isSupported(asGlobal(g))).toBe(false);
  });
});
