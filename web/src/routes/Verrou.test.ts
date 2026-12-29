// @vitest-environment happy-dom
// Écran verrouillé quand la session gardée ne se rouvre pas : un coffre refusé est dit pour ce qu'il
// est (jamais une panne de réseau), avec « Se déconnecter » en vue.
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { account } from "../account/session.svelte";
import { setLang } from "../i18n/i18n.svelte";
import { configurerConfirmation, preparerConfirmation } from "../salon/confirmation.svelte";
import { memoryBackend } from "../storage/idb";
import { configurerPartages } from "../storage/partages.svelte";
import { appareil, attendre, bouton, demonter, monter } from "./compte/pages.test-helper";
import ConfirmationSalons from "./ConfirmationSalons.svelte";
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

describe("passkey en échec", () => {
  let essais = 0;
  beforeEach(async () => {
    essais = 0;
    configurerPartages(memoryBackend(), { mode: "compte" });
    let chargee = false;
    await configurerConfirmation({
      ouvert: () => false,
      garde: { garder: async () => undefined, rouvrir: async () => null, surOuverte: () => () => undefined },
      compte: {
        preparer: async () => void (chargee = true),
        prete: () => chargee,
        refaire: async () => undefined,
        confirmer: async () => {
          essais++;
          chargee = false;
          throw new Error("webauthn_echec");
        },
      },
    });
    account.etat = "ouvert";
    await preparerConfirmation(true);
  });
  afterEach(async () => {
    demonter();
    account.etat = "absent";
    await configurerConfirmation(null);
    configurerPartages(undefined);
  });

  it.each([
    ["Déverrouiller", Verrou],
    ["Confirmer avec ma passkey", ConfirmationSalons],
  ] as const)("« %s » : le message reste et le bouton remarche", async (nom, C) => {
    await monter(C);
    for (const n of [1, 2]) {
      await vi.waitFor(() => (flushSync(), expect(bouton(nom).disabled).toBe(false)));
      bouton(nom).click();
      await attendre();
      expect(essais).toBe(n);
      expect(texte()).toContain("La passkey n'a pas fonctionné. Réessayez.");
    }
  });
});
