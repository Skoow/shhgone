// @vitest-environment happy-dom
// « Qui appeler ? » (D42-67) : la liste des présents se redessine pendant qu'on choisit (chaque
// présence en donne une nouvelle). Une case décochée le reste : sinon l'appel ferait sonner
// quelqu'un qu'on venait d'écarter.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import ChoixAppel from "./ChoixAppel.svelte";

vi.mock("../../salon/salon.svelte", () => ({
  conversation: () => ({ nom: (s: number) => ({ pseudo: `P${s}`, numero: s }), couleur: () => 1 }),
  vue: { rev: 0 },
  avatarUrl: () => null,
  avatarDe: async () => {},
}));

let app: Record<string, unknown> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
});

const cases = () => [...document.querySelectorAll<HTMLInputElement>("[data-choix-appel] input[type=checkbox]")];
const appeler = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Appeler")!;

it("une case décochée le reste quand la liste des présents se redessine ; un départ est retiré du choix", () => {
  setLang("fr");
  const onchoix = vi.fn();
  const p = $state({ open: true, sieges: [2, 3, 4], onchoix });
  app = mount(ChoixAppel, { target: document.body, props: p }) as Record<string, unknown>;
  flushSync();
  expect(cases().map((c) => c.checked)).toEqual([true, true, true, true]);
  cases()[2]!.click();
  flushSync();
  expect(cases().map((c) => c.checked)).toEqual([false, true, false, true]);

  p.sieges = [2, 3, 4];
  flushSync();
  expect(cases().map((c) => c.checked)).toEqual([false, true, false, true]);

  p.sieges = [2, 3];
  flushSync();
  expect(cases().map((c) => c.checked)).toEqual([false, true, false]);
  appeler().click();
  flushSync();
  expect(onchoix).toHaveBeenCalledWith([2]);
});

it("à chaque ouverture, tout le monde est coché", () => {
  setLang("fr");
  const p = $state({ open: true, sieges: [2, 3], onchoix: () => {} });
  app = mount(ChoixAppel, { target: document.body, props: p }) as Record<string, unknown>;
  flushSync();
  cases()[1]!.click();
  flushSync();
  p.open = false;
  flushSync();
  p.open = true;
  flushSync();
  expect(cases().map((c) => c.checked)).toEqual([true, true, true]);
});
