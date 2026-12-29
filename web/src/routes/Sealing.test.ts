// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import Sealing from "./Sealing.svelte";

let c: Record<string, unknown> | null = null;
afterEach(() => {
  if (c) void unmount(c);
  c = null;
});

function monter(etat: object, onsealed = () => {}): string[] {
  setLang("fr");
  const sender = { phase: "offline", steps: [], done: 1, total: 1, canPause: false, pausing: false, retryWaitS: 0, limiteH: 1, ...etat };
  c = mount(Sealing as never, { target: document.body, props: { sender, items: [], bytes: 1, onsealed, onexit() {} } as never }) as Record<string, unknown>;
  flushSync();
  return [...document.querySelectorAll("button")].map((b) => b.textContent!.trim());
}
const FINALISATION = "l'envoi ne peut plus être annulé";

it("coupure pendant la finalisation : l'explication reste, sans « Pause » grisée", () => {
  const boutons = monter({ cancellable: false });
  expect(document.body.textContent).toContain(FINALISATION);
  expect(boutons).not.toContain("Pause");
});

it("coupure pendant l'envoi : « Pause » et « Annuler » restent", () => {
  const boutons = monter({ cancellable: true });
  expect(document.body.textContent).not.toContain(FINALISATION);
  expect(boutons.join()).toContain("Pause");
});

describe("« Lien prêt » suit toujours la fermeture du sceau, une seule fois", () => {
  const animation = Element.prototype.animate;
  afterEach(() => {
    Element.prototype.animate = animation;
    vi.useRealTimers();
  });
  const sceller = (animate: () => unknown) => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    Element.prototype.animate = animate as never;
    const onsealed = vi.fn();
    monter({ phase: "sealed" }, onsealed);
    return onsealed;
  };

  it("animation refusée par le navigateur", async () => {
    const onsealed = sceller(() => {
      throw new Error("refusée");
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onsealed).toHaveBeenCalledOnce();
  });

  it("onglet caché : animation qui ne finit pas, puis finit", async () => {
    let finir!: () => void;
    const finished = new Promise<void>((r) => (finir = r));
    const onsealed = sceller(() => ({ finished, cancel() {} }));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(onsealed).toHaveBeenCalledOnce();
    finir();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onsealed).toHaveBeenCalledOnce();
  });
});
