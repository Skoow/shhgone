// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { guardUnload, reloadIfRestored } from "./lifecycle";

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

describe("guardUnload", () => {
  const fire = () => {
    const e = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(e);
    return e;
  };

  it("actif → la sortie demande confirmation ; inactif → rien", () => {
    let active = true;
    cleanups.push(guardUnload(() => active));
    expect(fire().defaultPrevented).toBe(true);
    active = false;
    expect(fire().defaultPrevented).toBe(false);
  });

  it("la fonction rendue retire l'écouteur", () => {
    const off = guardUnload(() => true);
    off();
    expect(fire().defaultPrevented).toBe(false);
  });
});

describe("reloadIfRestored", () => {
  function fakeWindow() {
    const t = new EventTarget();
    const reload = vi.fn();
    return { w: Object.assign(t, { location: { reload } }) as unknown as Window, t, reload };
  }
  const pageshow = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted });

  it("pageshow persisted (cache « page précédente ») → rechargement", () => {
    const { w, t, reload } = fakeWindow();
    reloadIfRestored(w);
    t.dispatchEvent(pageshow(false));
    expect(reload).not.toHaveBeenCalled();
    t.dispatchEvent(pageshow(true));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
