// @vitest-environment happy-dom
// Offres : les appels audio et vidéo sont inclus dans Plus et Pro et
// disponibles (réservés à ces offres, conception des appels §5.1) : « Inclus », sans « bientôt ».
// Le départ du compte à rebours à la première ouverture n'est pas encore codé : il reste dit
// « bientôt (pas encore disponible) », en français et en anglais.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { setLang } from "../i18n/i18n.svelte";
import OffersStrip from "./OffersStrip.svelte";

let app: Record<string, unknown> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  setLang("fr");
});

describe("offres : les appels sont inclus, la première ouverture est « bientôt »", () => {
  it("textes FR et EN", () => {
    expect("offers.calls.soon" in fr).toBe(false);
    expect("offers.calls.soon" in en).toBe(false);
    // OFFRES-3 (campagne d'essais du 6 décembre) : plus de ligne « Bientôt » au récapitulatif d'achat.
    expect("offers.adds.first" in fr).toBe(false);
    expect("offers.adds.first" in en).toBe(false);
  });

  for (const lang of ["fr", "en"] as const)
    it(`cartes de l'accueil (${lang}) : appels sans limite de durée dans 5 ou 20 salons par jour pour Plus et Pro, sans « bientôt » ; 2 min par salon en gratuit`, () => {
      setLang(lang);
      const d = lang === "fr" ? fr : en;
      app = mount(OffersStrip as never, { target: document.body, props: { cards: true } }) as Record<string, unknown>;
      flushSync();
      for (const x of ["plus", "pro"]) {
        const c = document.querySelector(`[data-calls="${x}"]`)!;
        const n = x === "plus" ? "5" : "20";
        expect(c.textContent!.replace(/\s+/g, " ").trim()).toBe(`${d["offers.cmp.calls"]} ${d["offers.calls.parJour"].replace("{n}", n)}`.replace(/\s+/g, " "));
        expect(c.textContent).not.toMatch(/bientôt|soon/iu);
      }
      // D42-104 : 2 min en gratuit, l'attente n'est plus dite dans le comparatif ; « par salon »
      // depuis la campagne d'essais du 6 décembre (APPELS-6).
      expect(document.querySelector('[data-calls="free"]')!.textContent!.replace(/\s+/g, " ").trim()).toBe(`${d["offers.cmp.calls"]} ${d["offers.cmp.callsFree"].replace("{min}", "2")}`.replace(/\s+/g, " "));
      expect(document.querySelector('[data-calls="free"]')!.textContent).toMatch(lang === "fr" ? /Appels\s+2\s*min par salon/u : /Calls\s+2\s*min per room/u);
      // Espace des fichiers envoyés dans les salons (décision du propriétaire du 6 décembre) :
      // une phrase sous les cartes, sans ligne de plus dans les cartes (D42-104).
      expect(document.querySelector("[data-offers-pieces]")!.textContent).toBe(
        lang === "fr"
          ? "Fichiers envoyés dans les salons : 2 Go (Gratuit), 6 Go (Plus), 10 Go (Pro), partagés entre tous les salons du compte, 2 Go au plus par salon. Messages et vocaux sans limite."
          : "Files sent in rooms: 2 GB (Free), 6 GB (Plus), 10 GB (Pro), shared by all of the account's rooms, at most 2 GB per room. Messages and voice messages without limit.",
      );
      expect(document.querySelectorAll('[data-offer="pro"] .dr')).toHaveLength(6);
    });
});
