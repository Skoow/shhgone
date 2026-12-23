// @vitest-environment happy-dom
// Écran d'envoi : la mise en avant des actions (« /send?ajout=media ») s'éteint d'elle-même ;
// « day-left » lu une seule fois à l'arrivée.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chrome } from "../app/chrome.svelte";
import { setLang } from "../i18n/i18n.svelte";

const jour = vi.hoisted(() => vi.fn(async () => null));
vi.mock("../index", async (orig) => ({ ...(await orig<object>()), freeDayToday: jour }));
const { default: Compose } = await import("./Compose.svelte");

let c: Record<string, unknown>;
beforeEach(() => {
  setLang("fr");
  vi.useFakeTimers();
  jour.mockClear();
});
afterEach(() => {
  void unmount(c);
  document.body.innerHTML = "";
  vi.useRealTimers();
});
const montrer = () => {
  c = mount(Compose as never, { target: document.body, props: {} }) as Record<string, unknown>;
  flushSync();
};

it("actions mises en avant : 2,4 s, puis plus rien", () => {
  chrome.spot = "make";
  montrer();
  const lit = () => document.querySelector(".make")!.classList.contains("spot");
  expect(lit()).toBe(true);
  vi.advanceTimersByTime(2400);
  flushSync();
  expect(lit()).toBe(false);
  expect(chrome.spot).toBeNull();
});

it("arrivée : une seule lecture de la limite du jour", () => {
  montrer();
  vi.advanceTimersByTime(4000);
  flushSync();
  expect(jour).toHaveBeenCalledTimes(1);
});
