import { afterEach, describe, expect, it, vi } from "vitest";
import { reducedMotion } from "./motion";

function stubMedia(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduced-motion"), media: q }));
}
afterEach(() => vi.unstubAllGlobals());

describe("reducedMotion", () => {
  it("suit la préférence à chaud", () => {
    stubMedia(false);
    expect(reducedMotion()).toBe(false);
    stubMedia(true);
    expect(reducedMotion()).toBe(true);
  });
  it("sans matchMedia : faux", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(reducedMotion()).toBe(false);
  });
});
