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

it("serveur tombé après une première lecture, puis réponse invalide : « ne répond pas », sans liste de services « Fonctionne »", async () => {
  const services = { appels: "ok", compte: "ok" };
  lire.mockImplementationOnce(async () => Response.json({ maintenance: null, services }));
  app = mount(Etat as never, { target: document.body }) as Record<string, unknown>;
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
  expect(document.querySelectorAll("[data-service]")).toHaveLength(2);
  for (const reponse of [() => Promise.reject(new TypeError("réseau")), async () => new Response("{}")]) {
    lire.mockImplementationOnce(reponse);
    await vi.advanceTimersByTimeAsync(60_000);
    flushSync();
    expect(document.querySelectorAll("[data-service]")).toHaveLength(0);
    expect(document.querySelector("[data-etat-statut]")!.textContent).toContain("ne répond pas");
  }
});

it("redémarrage imminent : « Nouveaux comptes fermés » sous « Compte » seulement, jamais sous les appels", async () => {
  lire.mockImplementation(async () => Response.json({ maintenance: null, services: { appels: "maintenance", compte: "maintenance" } }));
  app = mount(Etat as never, { target: document.body }) as Record<string, unknown>;
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
  const ligne = (s: string) => document.querySelector(`[data-service=${s}]`)!.textContent;
  expect(ligne("compte")).toContain("Nouveaux comptes fermés");
  expect(ligne("appels")).toContain("En maintenance");
  expect(ligne("appels")).not.toContain("Nouveaux comptes");
});
