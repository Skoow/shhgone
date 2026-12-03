// @vitest-environment happy-dom
// Page Offres (lot 2 de l'audit de design) : cartes courtes (prix, ligne-clé), comparatif aligné
// qui porte le détail (chiffres lus dans PAID et limits.ts, aucune durée de vidéo par offre tant que
// la capture n'applique que la limite gratuite), panneau de paiement (récapitulatif seulement une
// fois l'offre choisie, bouton inactif sans choix), questions en deux colonnes. Paiement fermé ici
// (aucun serveur) : rien n'est demandé.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatBytes } from "../i18n/format";
import { setLang } from "../i18n/i18n.svelte";
import { CONTENT_MAX, CREATES_PER_DAY, MAX_OPENS, PAID } from "../limits";
import OffersCheckout from "./OffersCheckout.svelte";

let app: Record<string, unknown> | null = null;
const n = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
beforeEach(() => {
  setLang("fr");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
});
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Offres : cartes, comparatif, panneau de paiement, questions", () => {
  it("cartes : prix et ligne-clé ; Plus mis en avant ; Gratuit sans choix", () => {
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    expect([...document.querySelectorAll("[data-tier]")].map((c) => c.getAttribute("data-tier"))).toEqual(["free", "plus", "pro"]);
    expect(n(document.querySelector('[data-tier="free"] .key')!.textContent)).toBe(n(`${formatBytes(CONTENT_MAX, "fr")} par partage · 24 h`));
    expect(n(document.querySelector('[data-tier="pro"] .key')!.textContent)).toBe(n(`${PAID.pro.goMois} Go par mois · ${formatBytes(PAID.pro.bytes, "fr")} par partage · 7 jours`)); // D42-81 ; D42-90 : plus d'ouvertures sur les cartes (les mêmes pour toutes)
    expect(document.querySelectorAll(".badge")).toHaveLength(1);
    expect(document.querySelector('[data-tier="plus"] .badge')!.textContent).toBe("Conseillé");
    expect(document.querySelector('[data-tier="free"] input')).toBeNull();
    // Le détail n'est plus dans les cartes : seulement dans le comparatif.
    expect(document.querySelector("[data-tier] [data-calls]")).toBeNull();
  });

  it("comparatif : colonnes Gratuit, Plus, Pro ; chiffres de limits.ts ; pas de durée de vidéo par offre", () => {
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    const rows = [...document.querySelectorAll(".cmp tbody tr:not(.grp)")].map((r) => [...r.children].map((c) => n(c.textContent)));
    expect(rows).toEqual([
      ["Taille par partage", ...[CONTENT_MAX, PAID.plus.bytes, PAID.pro.bytes].map((b) => n(formatBytes(b, "fr")))],
      ["Durée au plus", "24 h", "3 jours", "7 jours"],
      ["Inclus", `${CREATES_PER_DAY} partages par jour`, `${PAID.plus.goMois} Go par mois`, `${PAID.pro.goMois} Go par mois`], // D42-81 : Go par mois
      ["Ouvertures au plus", ...Array(3).fill(String(MAX_OPENS))], // D42-90 : 10 pour toutes, une seule mention
      ["Salons ouverts à la fois", "1", "5", "10"], // D42-87
      ["Places par salon", "4", "10", "10"],
      ["Appels audio et vidéo", "2 min par appel, puis 30 min d'attente", "Sans limite", "Sans limite"], // D42-66 : 2 min gratuites, sans limite payant
      ["Nouvelle durée pour un salon", "Non inclus", "Inclus", "Inclus"], // D42-64 (« renouveler » : jamais sur cette page, D42-44)
      ["Chiffrement de bout en bout", "Identique", "Identique", "Identique"],
    ]);
    expect([...document.querySelectorAll(".cmp thead th[scope=col]")].map((t) => n(t.textContent))).toEqual(["Ce qui change", "Gratuit", "Plus", "Pro"]);
    expect(document.querySelector(".cmp")!.textContent).not.toMatch(/vidéo filmée/iu);
  });

  it("panneau : récapitulatif après le choix seulement, bouton inactif ; sans questions fréquentes", () => {
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    expect(document.querySelector("[data-summary]")).toBeNull();
    const pay = document.querySelector<HTMLButtonElement>("[data-pay]")!;
    expect(pay.disabled).toBe(true);
    expect(document.querySelector("[data-waiver]")).not.toBeNull();
    (document.querySelector('[data-tier="plus"] .big') as HTMLElement).click();
    flushSync();
    const sum = document.querySelector("[data-summary]")!;
    expect(n(sum.querySelector(".st")!.textContent)).toBe(n(`Plus · Un mois · ${PAID.plus.month} €`));
    // Paiement unique en cryptomonnaie (D42-44) : dit dans le récapitulatif, jamais « abonnement ».
    expect(n(sum.querySelector("[data-once]")!.textContent)).toBe("Paiement unique en cryptomonnaie pour la durée choisie. Aucune reconduction : rien n'est prélevé ensuite. À la fin, l'offre s'arrête ; vous pouvez en racheter une.");
    expect(sum.querySelectorAll(".adds li")).toHaveLength(3); // taille, durée, bientôt (D42-90 : plus d'ouvertures en plus)
    expect(sum.querySelector(".adds")!.textContent).not.toMatch(/ouvertures/u);
    expect(pay.disabled).toBe(true);
    expect(document.querySelector("[data-waiver]")!.closest("[data-summary]")).toBe(sum);
    // Un seul moyen, sans choix à faire : ni carte, ni autre prestataire, ni choix de renouvellement.
    expect([...document.querySelectorAll("[data-means]")].map((m) => [m.getAttribute("data-means"), n(m.textContent)])).toEqual([["crypto", "Cryptomonnaie Paiement unique pour la durée choisie"]]);
    expect(document.querySelector("[data-means] input, [data-renew]")).toBeNull();
    expect(document.querySelector("[data-checkout]")!.textContent).not.toMatch(/abonnement|renouvel|carte bancaire/iu);
    (document.querySelectorAll<HTMLInputElement>("[data-billing] input")[1]!).click();
    flushSync();
    expect(n(sum.querySelector(".st")!.textContent)).toBe(n(`Plus · Un an · ${PAID.plus.year} €`));
    expect(document.querySelector("[data-renew]")).toBeNull();
    // Plus de questions fréquentes sur la page Offres (retirées le 25 novembre).
    expect(document.querySelector(".ofaq, details")).toBeNull();
  });
  // D42-80 (amende D42-76) : sous le prix d'un an, l'équivalent mensuel au centime et l'économie
  // sur douze mois ; sur « 1 an », les mois offerts exacts de chaque carte (Plus 2, Pro 3), en
  // français et en anglais ; rien sur « 1 mois » ni sur l'interrupteur.
  it("un an : « soit 12,50 € par mois, 30 € d'économie » ; « 2 mois offerts » sur Plus, « 3 mois offerts » sur Pro (FR, EN)", () => {
    expect([PAID.plus.month, PAID.plus.year, PAID.pro.month, PAID.pro.year]).toEqual([15, 150, 25, 225]);
    // « ~ » : espace insécable (U+00A0 ou U+202F), jamais une espace simple avant € ni entre nombre et unité.
    const raw = (s: string | null | undefined) => (s ?? "").trim().replace(/[\u00a0\u202f]/g, "~");
    for (const [lang, attendus, mois, an, gift] of [
      ["fr", ["soit 12,50~€ par mois, 30~€ d'économie", "soit 18,75~€ par mois, 75~€ d'économie"], ["ou 150~€ pour 1~an", "ou 225~€ pour 1~an"], "Un an", ["2~mois offerts", "3~mois offerts"]],
      ["en", ["just €12.50 a month, save €30", "just €18.75 a month, save €75"], ["or €150 for 1~year", "or €225 for 1~year"], "One year", ["2~months free", "3~months free"]],
    ] as const) {
      setLang(lang);
      app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
      flushSync();
      const alt = () => (["plus", "pro"] as const).map((x) => raw(document.querySelector(`[data-tier="${x}"] [data-alt]`)!.textContent));
      expect(alt()).toEqual(mois);
      expect(document.querySelector("[data-mois-offerts]")).toBeNull();
      (document.querySelectorAll<HTMLInputElement>("[data-billing] input")[1]!).click();
      flushSync();
      expect(document.querySelector("[data-billing] label.on")!.textContent).toContain(an);
      expect(alt()).toEqual(attendus);
      expect([...document.querySelectorAll("[data-mois-offerts]")].map((g) => [g.closest("[data-tier]")!.getAttribute("data-tier"), raw(g.textContent)])).toEqual([
        ["plus", gift[0]],
        ["pro", gift[1]],
      ]);
      expect(document.querySelector("[data-billing] [data-mois-offerts]")).toBeNull();
      void unmount(app);
      app = null;
      document.body.innerHTML = "";
    }
    setLang("fr");
  });
  // D42-52 : réponse réelle du serveur sans prestataire (aucun moyen, vente « bientot ») : les
  // offres payantes disent « Bientôt », le bouton de paiement aussi, inactif, même case cochée.
  it("serveur sans prestataire (D42-52) : « Bientôt » sur Plus, Pro et le bouton, aucun paiement possible", async () => {
    const f = vi.fn(async (u: string) => {
      if (String(u).endsWith("/api/payment"))
        return new Response(JSON.stringify({ v: 1, moyens: [], vente: "bientot", bientot: [] }), { status: 200 });
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", f);
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    const pay = document.querySelector<HTMLButtonElement>("[data-pay]")!;
    await vi.waitFor(() => {
      flushSync();
      expect(pay.textContent).toMatch(/Bientôt/u);
    });
    const co = document.querySelector("[data-checkout]")!;
    expect([...co.querySelectorAll("[data-soon]")].map((x) => x.closest("[data-tier]")?.getAttribute("data-tier"))).toEqual(["plus", "pro"]);
    (co.querySelector('[data-tier="plus"] .big') as HTMLElement).click();
    flushSync();
    co.querySelector<HTMLInputElement>("[data-waiver]")!.click();
    flushSync();
    expect(pay.disabled).toBe(true);
    pay.click();
    flushSync();
    // Seule l'offre a été lue : aucune commande, aucun défi anti-robot.
    expect(f.mock.calls.map((c) => String(c[0])).filter((u) => !u.endsWith("/api/payment"))).toEqual([]);
  });
  // D42-45 : le pays de l'acheteur n'est plus demandé ; phrases retirées ; deux étapes.
  for (const ouvert of [false, true])
    it(`ni pays ni phrases retirées, étapes 1 et 2 (paiement ${ouvert ? "ouvert : bouton actif sans pays" : "fermé : « Bientôt », sans phrase"})`, async () => {
      if (ouvert)
        vi.stubGlobal(
          "fetch",
          vi.fn(async (u: string) => {
            if (String(u).endsWith("/api/payment")) return new Response(JSON.stringify({ v: 1, moyens: ["crypto"], bientot: [] }), { status: 200 });
            return new Response("", { status: 404 });
          }),
        );
      app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
      flushSync();
      await vi.waitFor(() => {
        flushSync();
        expect(document.querySelector<HTMLButtonElement>("[data-pay]")!.textContent).toMatch(ouvert ? /Payer/u : /Bientôt/u);
      });
      (document.querySelector('[data-tier="plus"] .big') as HTMLElement).click();
      flushSync();
      const co = document.querySelector("[data-checkout]")!;
      expect(co.querySelector("select, [data-pays], [data-pay-closed]")).toBeNull();
      expect([...co.querySelectorAll(".pay h3")].map((h) => n(h.textContent))).toEqual(["1Moyen de paiement", "2Accès immédiat"]);
      expect(co.textContent).not.toMatch(/pays|fuseau horaire|Union européenne|pas encore ouvert sur ce serveur|Rien n'est demandé ni prélevé|page sécurisée du prestataire, jamais sur Shhgone/iu);
      const pay = co.querySelector<HTMLButtonElement>("[data-pay]")!;
      const attente = co.querySelector("[data-wait]")!;
      expect(co.querySelector<HTMLAnchorElement>(".dev a")!.textContent).toBe("Conditions de vente");
      if (!ouvert) {
        expect(pay.disabled).toBe(true);
        expect(n(attente.textContent)).toBe("");
        expect(co.querySelectorAll("[data-soon]")).toHaveLength(2);
        return;
      }
      // Ouvert : seule la case de renonciation manque ; cochée, le bouton est actif (aucun pays).
      await vi.waitFor(() => {
        flushSync();
        expect(n(attente.textContent)).toBe("Cochez la case de l'accès immédiat pour continuer.");
      });
      co.querySelector<HTMLInputElement>("[data-waiver]")!.click();
      flushSync();
      expect(pay.disabled).toBe(false);
      expect(n(attente.textContent)).toBe("");
    });
});
