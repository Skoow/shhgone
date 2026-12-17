// @vitest-environment happy-dom
// Page d'envoi (« /send ») : titre pour les lecteurs d'écran, composeur dans son réceptacle, dépôt
// de fichiers sur toute la page. L'accueil (« / ») est sa propre page (src/accueil/).
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import Home from "./Home.svelte";

let c: Record<string, unknown> | null = null;
function show(props: Record<string, unknown> = {}) {
  c = mount(Home as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
}

beforeEach(() => setLang("fr"));
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

describe("Home (page d'envoi, UI §9.2)", () => {
  it("un h1 « Nouveau partage » pour les lecteurs d'écran (« Votre envoi » est le titre visible) ; rien de l'ancien accueil", () => {
    show();
    const h1 = document.querySelector("h1")!;
    expect(h1.textContent).toBe("Nouveau partage");
    expect(h1.classList.contains("sr-only")).toBe(true);
    expect(h1.id).toBe("hero-title");
    expect(document.querySelector("[data-pick], [data-ctas], [data-meta], a")).toBeNull();
  });

  it("le composeur fourni est posé dans le réceptacle", () => {
    const children = createRawSnippet(() => ({ render: () => `<div id="composeur">c</div>` }));
    show({ children });
    expect(document.querySelector('[data-slot="compose"] #composeur')).not.toBeNull();
  });

  it("dépôt : les fichiers vont à onfiles, les dossiers sont remis à part (refusés, pas aplatis)", async () => {
    const onfiles = vi.fn();
    show({ onfiles });
    const a = new File(["a"], "a.txt");
    const dir = new File([], "Vacances");
    const items = [
      { kind: "file", getAsFile: () => a, webkitGetAsEntry: () => ({ isDirectory: false, name: "a.txt" }) },
      { kind: "file", getAsFile: () => null, webkitGetAsEntry: () => ({ isDirectory: true, name: dir.name }) },
    ];
    const e = new Event("drop", { bubbles: true, cancelable: true }) as unknown as DragEvent;
    Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], items, files: [] } });
    window.dispatchEvent(e as unknown as Event);
    await Promise.resolve();
    expect(e.defaultPrevented).toBe(true);
    expect(onfiles).toHaveBeenCalledWith([a], "depot", ["Vacances"]);
  });

  it("dépôt ignoré pendant un envoi (active = faux)", () => {
    const onfiles = vi.fn();
    show({ onfiles, active: false });
    const e = new Event("drop", { bubbles: true, cancelable: true }) as unknown as DragEvent;
    Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], items: [], files: [] } });
    window.dispatchEvent(e as unknown as Event);
    expect(e.defaultPrevented).toBe(false);
    expect(onfiles).not.toHaveBeenCalled();
  });
});
