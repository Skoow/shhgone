// @vitest-environment happy-dom
// Écran verrouillé quand la session gardée ne se rouvre pas : un coffre refusé est dit pour ce qu'il
// est (jamais une panne de réseau), avec « Se déconnecter » en vue.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { account } from "../account/session.svelte";
import { setLang } from "../i18n/i18n.svelte";
import { appareil, demonter, monter } from "./compte/pages.test-helper";
import Verrou from "./Verrou.svelte";

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const boutons = () => [...document.querySelectorAll("section button")].map((b) => b.textContent!.trim());

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
  setLang("fr");
  appareil("telephone");
  account.etat = "absent";
  account.sessionGardee = true;
});
afterEach(() => {
  demonter();
  account.erreur = undefined;
  account.sessionGardee = false;
  vi.unstubAllGlobals();
});

it("sans réseau : « Déverrouiller » grisé, « Réessayer »", async () => {
  await monter(Verrou);
  expect(boutons()).toEqual(["Déverrouiller", "Réessayer", "Se déconnecter"]);
  expect(document.querySelector("[data-verrou-erreur]")!.textContent).toContain("réseau");
});

it.each([
  ["coffre_recule", "plus ancienne que celle déjà vue", ["Se déconnecter", "Réessayer"]],
  ["coffre_illisible", "ne s'ouvrent pas sur cet appareil", ["Se déconnecter"]],
] as const)("%s : l'explication et la sortie, pas le réseau", async (erreur, dit, sorties) => {
  account.erreur = erreur;
  await monter(Verrou);
  expect(texte()).toContain(dit);
  expect(texte()).not.toContain("réseau");
  expect(boutons()).toEqual(sorties);
});
