// @vitest-environment happy-dom
// Page d'envoi : « Envois du jour » seulement près de la limite (décision du propriétaire du 12 décembre).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import CurrentOffer from "./CurrentOffer.svelte";
import { niveauDe, type Quota } from "./quotas";

const jour = (utilise: number): Quota => ({ id: "jour", lib: "Envois du jour", utilise, max: 4, valeur: `${utilise} Go sur 4 Go`, niveau: niveauDe(utilise, 4) });

let c: Record<string, unknown> | null = null;
const monter = (quotas: Quota[]) => {
  c = mount(CurrentOffer as never, { target: document.body, props: { quotas } }) as Record<string, unknown>;
  flushSync();
};
beforeEach(() => setLang("fr"));
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

it("sous 80 % : pas de barre ; dès 80 %, puis à la limite : la barre « Envois du jour »", () => {
  monter([jour(3.1)]);
  expect(document.querySelector("[data-envoi-quotas]")).toBeNull();
  for (const u of [3.2, 4]) {
    void unmount(c!);
    monter([jour(u)]);
    const barre = document.querySelector("[data-envoi-quotas] [data-quota=jour] [role=progressbar]")!;
    expect(barre.getAttribute("aria-valuenow")).toBe(String(u));
    expect(barre.getAttribute("aria-valuetext")).toBe(`${u} Go sur 4 Go`);
  }
});
