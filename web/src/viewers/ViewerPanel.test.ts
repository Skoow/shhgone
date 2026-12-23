// @vitest-environment happy-dom
// Visionneuse : budget de lecture épuisé dit comme dans la liste, fichier illisible après coup,
// raccourcis du navigateur (Alt + ←) laissés au navigateur.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import ViewerPanel from "./ViewerPanel.svelte";

const items = [
  { i: 0, name: "a.txt", kind: "plain", size: 3 },
  { i: 1, name: "b.txt", kind: "plain", size: 3 },
];
let app: Record<string, unknown>;
const montrer = async (load: () => Promise<Blob>, at = 0) => {
  app = mount(ViewerPanel as never, { target: document.body, props: { items, at, viewOnly: false, load, held: false, onclose: () => undefined } }) as Record<string, unknown>;
  await settle();
};
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
beforeEach(() => setLang("fr"));
afterEach(() => {
  void unmount(app);
  document.body.innerHTML = "";
});
const alerte = () => document.querySelector("[role=alert]")?.textContent ?? "";

it("budget de lecture épuisé : dit de rouvrir, pas « interrompu »", async () => {
  await montrer(() => Promise.reject(Object.assign(new Error("budget"), { name: "ReadBudgetError" })));
  expect(alerte()).toContain("Rouvrir");
});

it("contenu illisible une fois reçu : erreur dite, l'écran n'attend pas", async () => {
  await montrer(async () => ({ arrayBuffer: () => Promise.reject(new Error("illisible")) }) as unknown as Blob);
  expect(alerte()).toBe("Téléchargement interrompu.");
});

it("Alt + ← : laissé au navigateur ; ← seul : élément précédent", async () => {
  await montrer(vi.fn(async () => new Blob(["abc"])), 1);
  const touche = (o: KeyboardEventInit) => {
    const e = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true, ...o });
    document.querySelector("dialog")!.dispatchEvent(e);
    flushSync();
    return e.defaultPrevented;
  };
  expect(touche({ altKey: true })).toBe(false);
  expect(document.querySelector("h2")!.textContent).toBe("b.txt");
  expect(touche({})).toBe(true);
  expect(document.querySelector("h2")!.textContent).toBe("a.txt");
});
