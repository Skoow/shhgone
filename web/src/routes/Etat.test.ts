// @vitest-environment happy-dom
// Page « État du service » : une seule lecture à la fois, aucune quand l'onglet est caché.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import Etat from "./Etat.svelte";

let app: Record<string, unknown>;
let cache = false;
const lire = vi.fn();
const basculer = (v: boolean) => {
  cache = v;
  document.dispatchEvent(new Event("visibilitychange"));
};
beforeEach(() => {
  setLang("fr");
  vi.useFakeTimers();
  vi.stubGlobal("fetch", lire);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (cache ? "hidden" : "visible"));
});
afterEach(() => {
  void unmount(app);
  cache = false;
  lire.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("retour sur l'onglet pendant une lecture : pas de deuxième ; onglet caché : aucune ; retour : reprise", async () => {
  let repondre!: (r: Response) => void;
  lire.mockImplementationOnce(() => new Promise((r) => (repondre = r))).mockImplementation(async () => new Response("{}"));
  app = mount(Etat as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  basculer(true);
  basculer(false);
  expect(lire).toHaveBeenCalledTimes(1);
  repondre(new Response("{}"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(lire).toHaveBeenCalledTimes(2);
  basculer(true);
  await vi.advanceTimersByTimeAsync(180_000);
  expect(lire).toHaveBeenCalledTimes(2);
  basculer(false);
  expect(lire).toHaveBeenCalledTimes(3);
});
