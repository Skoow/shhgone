// @vitest-environment happy-dom
// Changer MAX_ITEMS change la jauge et le voile de dépôt
// (UI M5, spec §41.2) : les textes ne portent aucun chiffre en dur.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../limits", async (importOriginal) => ({ ...(await importOriginal<typeof import("../limits")>()), MAX_ITEMS: 7 }));

const { setLang } = await import("../i18n/i18n.svelte");
const { default: CapacityGauge } = await import("./CapacityGauge.svelte");
const { default: DropOverlay } = await import("./DropOverlay.svelte");

let c: Record<string, unknown> | null = null;
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  setLang("fr");
});

describe("MAX_ITEMS à 7", () => {
  it("jauge et voile de dépôt suivent la constante", () => {
    setLang("fr");
    c = mount(CapacityGauge as never, { target: document.body, props: { bytes: 1, count: 6 } }) as Record<string, unknown>;
    flushSync();
    expect(document.body.textContent).toMatch(/6\s\/\s7/);
    expect(document.querySelector("[data-count]")!.getAttribute("aria-valuemax")).toBe("7");
    void unmount(c);
    document.body.innerHTML = "";
    c = mount(DropOverlay as never, { target: document.body, props: { open: true } }) as Record<string, unknown>;
    flushSync();
    expect(document.body.textContent).toMatch(/2\sGo maximum/);
    expect(document.body.textContent).not.toMatch(/7\séléments/);
  });
});
