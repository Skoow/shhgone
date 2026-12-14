// @vitest-environment happy-dom
// Page Offres (lot 2 de l'audit de design) : cartes courtes (prix, ligne-clé), comparatif aligné
// qui porte le détail (chiffres lus dans PAID et limits.ts ; D42-104 : prix et 5 lignes, la durée de
// capture est la même pour toutes les offres), panneau de paiement (récapitulatif seulement une
// fois l'offre choisie, bouton inactif sans choix), questions en deux colonnes. Paiement fermé ici
// (aucun serveur) : rien n'est demandé.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatBytes } from "../i18n/format";
import { setLang } from "../i18n/i18n.svelte";
import { APPEL_GRATUIT_MIN, CONTENT_MAX, GO_PAR_JOUR, MAX_ITEMS, MAX_OPENS, PAID, SALONS } from "../limits";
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

  it("comparatif (D42-104) : prix puis 5 lignes, colonnes Basique, Plus, Pro ; chiffres de limits.ts ; « Pour tous » dessous", () => {
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    const rows = [...document.querySelectorAll(".cmp tbody tr")].map((r) => [...r.children].map((c) => n(c.textContent)));
    const eur = (v: number) => n(new Intl.NumberFormat("fr", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v));
    expect(rows).toEqual([
      ["Prix", eur(0), `${eur(PAID.plus.month)} pour 1 mois`, `${eur(PAID.pro.month)} pour 1 mois`],
      // 8 décembre (demandes du propriétaire) : « Taille d'un partage », « Envois par jour ».
      ["Taille d'un partage", ...[CONTENT_MAX, PAID.plus.bytes, PAID.pro.bytes].map((b) => n(formatBytes(b, "fr")))],
      ["Durée d'un partage", "24 h", "3 jours", "7 jours"],
      ["Envois par jour", `${GO_PAR_JOUR} Go au total`, `${PAID.plus.goMois / 10} Go au total, ${PAID.plus.goMois} Go par mois`, `${PAID.pro.goMois / 10} Go au total, ${PAID.pro.goMois} Go par mois`],
      // D42-109 : 1 salon créé par jour en gratuit ; plus de ligne « Salons ouverts à la fois ».
      // « Salons » renommés « Discussions » (233c0654).
      ["Discussions", `${SALONS.free.parJour} discussion créée par jour`, "Illimité", "Illimité"],
      ["Durée d'une discussion", "24 h", "3 jours", "7 jours"], // décision du propriétaire du 6 décembre
      // 8 décembre : « 2 min » en gratuit, « Illimité » avec Plus et Pro.
      ["Appels", `${APPEL_GRATUIT_MIN} min`, "Illimité", "Illimité"],
    ]);
    expect([...document.querySelectorAll(".cmp thead th[scope=col]")].map((t) => n(t.textContent))).toEqual(["Ce qui change", "Basique", "Plus", "Pro"]); // « Gratuit » renommé « Basique » (d8898079)
    expect(document.querySelector(".cmp")!.textContent).not.toMatch(/vidéo filmée|ouvertures|Identique/iu);
    // Ce qui est le même pour tous, l'espace des fichiers des discussions (décision du propriétaire
    // du 6 décembre) et la nouvelle durée : une seule note sous le tableau depuis le 12 décembre
    // (d8898079, composant « i » commun), qui garde ses lignes (D42-104).
    expect(document.querySelector("[data-offers-pieces]")).toBeNull();
    expect(n(document.querySelector("[data-offers-all]")!.textContent)).toBe(
      n(
        `Pour tous : chiffrement de bout en bout, ${MAX_OPENS} ouvertures et ${MAX_ITEMS} éléments par partage, discussions de ${SALONS.free.places} places, rejoindre une discussion sans limite.` +
          " Fichiers dans les discussions : 2 Go (Basique), 6 Go (Plus), 10 Go (Pro) par compte, 2 Go au plus par discussion. Messages et vocaux sans limite." +
          " Plus et Pro peuvent aussi donner une nouvelle durée à une discussion.",
      ),
    );
    expect(n(document.querySelector("[data-salon-renouveler]")!.textContent)).toBe("Plus et Pro peuvent aussi donner une nouvelle durée à une discussion.");
    expect(document.querySelector(".cmp")!.textContent).not.toMatch(/vocaux|pièces jointes/iu);
  });

  it("comparatif en anglais : espace des fichiers des discussions dans la note sous le tableau", () => {
    setLang("en");
    app = mount(OffersCheckout as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    expect(document.querySelectorAll(".cmp tbody tr")).toHaveLength(7); // prix et lignes d'avant : aucune ligne ajoutée
    expect(document.querySelector("[data-offers-all]")!.textContent!.replace(/\s+/g, " ")).toContain(
      "Files in chats: 2 GB (Basic), 6 GB (Plus), 10 GB (Pro) per account, at most 2 GB per chat. Messages and voice messages without limit.",
    );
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
    // Taille, durée (D42-90 : plus d'ouvertures en plus ; ligne « bientôt » retirée, OFFRES, 6 décembre).
    expect(sum.querySelectorAll(".adds li")).toHaveLength(2);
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
  // sur douze mois ; sur « 1 an », les mois offerts exacts de chaque carte (D42-103 : Plus 2,
  // Pro 2), en français et en anglais ; rien sur « 1 mois » ni sur l'interrupteur.
  it("un an : « soit 8,33 € par mois, 20 € d'économie » ; « 2 mois offerts » sur Plus et sur Pro (FR, EN)", () => {
    expect([PAID.plus.month, PAID.plus.year, PAID.pro.month, PAID.pro.year]).toEqual([10, 100, 25, 250]);
    // « ~ » : espace insécable (U+00A0 ou U+202F), jamais une espace simple avant € ni entre nombre et unité.
    const raw = (s: string | null | undefined) => (s ?? "").trim().replace(/[\u00a0\u202f]/g, "~");
    for (const [lang, attendus, mois, an, gift] of [
      ["fr", ["soit 8,33~€ par mois, 20~€ d'économie", "soit 20,83~€ par mois, 50~€ d'économie"], ["ou 100~€ pour 1~an", "ou 250~€ pour 1~an"], "Un an", ["2~mois offerts", "2~mois offerts"]],
      ["en", ["just €8.33 a month, save €20", "just €20.83 a month, save €50"], ["or €100 for 1~year", "or €250 for 1~year"], "One year", ["2~months free", "2~months free"]],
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
    // OFFRES-18 : vente fermée dite en tête du panneau ; case inactive ; ni ligne « Bientôt » au
    // récapitulatif (OFFRES-3) ; limite du jour annoncée (n° 3).
    expect(n(co.querySelector("[data-closed]")!.textContent)).toBe("Les offres ne sont pas encore en vente.");
    expect(co.querySelector<HTMLInputElement>("[data-waiver]")!.disabled).toBe(true);
    co.querySelector<HTMLInputElement>("[data-waiver]")!.click();
    flushSync();
    expect(co.querySelector<HTMLInputElement>("[data-waiver]")!.checked).toBe(false);
    expect(n(co.querySelector("[data-summary] .adds")!.textContent)).not.toMatch(/Bientôt/u);
    expect(n(co.querySelector("[data-reserve-jour]")!.textContent)).toBe(n(`Au plus ${PAID.plus.goMois / 10}\u00a0Go par jour, pris sur les Go du mois\u202f: de nouveau à minuit (heure de Paris).`));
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
      // Acheter exige un compte (D42-65) : vente ouverte seulement sur « /pricing/buy », avec une
      // session ; sans compte, « Bientôt » comme une vente fermée.
      const props = ouvert ? { compte: { connecte: () => true, commander: vi.fn() } } : {};
      app = mount(OffersCheckout as never, { target: document.body, props }) as Record<string, unknown>;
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
