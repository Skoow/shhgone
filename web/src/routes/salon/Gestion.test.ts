// @vitest-environment happy-dom
// Réglages du salon : « Détruire le salon » au créateur seulement (D42-62) ; « Signaler ce
// salon » aux participants seulement ; « Renouveler le salon » au créateur qui a Plus ou Pro sur
// cet appareil, sinon la raison et le lien vers les offres (D42-64).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { fr } from "../../i18n/fr";
import { reglerPlaces, renouveler, vue } from "../../salon/salon.svelte";
import Gestion from "./Gestion.svelte";

vi.mock("../../salon/salon.svelte", async (vrai) => ({ ...(await vrai<object>()), reglerPlaces: vi.fn(), renouveler: vi.fn() }));

let app: Record<string, unknown> | null = null;
function montrer(o: { createur: boolean; offrePayante: boolean; offreSalon?: "free" | "plus" | "pro" }): void {
  setLang("fr");
  vue.createur = o.createur;
  vue.offrePayante = o.offrePayante;
  vue.offreSalon = o.offreSalon ?? (o.offrePayante ? "plus" : "free");
  vue.places = 4;
  vue.finMs = Date.now() + 3600_000;
  app = mount(Gestion as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
}
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  vue.createur = false;
  vue.offrePayante = false;
  vue.offreSalon = "free";
  document.body.innerHTML = "";
});
/** Options de durée du renouvellement : [intitulé, inactive]. */
const durees = () =>
  [...document.querySelectorAll<HTMLInputElement>(`[aria-label="${fr["salon.gestion.renouveler.duree"]}"] input[type=radio]`)].map(
    (i) => [i.nextElementSibling!.textContent!.trim(), i.disabled] as const,
  );
const boutons = () => [...document.querySelectorAll("button")].map((b) => b.textContent!.trim());

describe("Réglages du salon : destruction, signalement, renouvellement", () => {
  it("participant : ni « Détruire le salon » ni renouvellement ; « Signaler ce salon » dans le ⋮ seulement (12 décembre)", () => {
    montrer({ createur: false, offrePayante: true });
    expect(boutons()).not.toContain(fr["salon.gestion.detruire"]);
    expect(boutons()).not.toContain(fr["salon.gestion.renouveler"]);
    expect(boutons()).not.toContain(fr["salon.report.open"]);
    expect(boutons()).not.toContain(fr["report.room.confirm"]);
    // « Quitter le salon » : dans le « ⋮ » de l'en-tête seulement (9 décembre, J2 et K1).
    expect(boutons()).not.toContain(fr["salon.room.quit"]);
  });

  it("créateur en offre gratuite : « Détruire le salon », pas de « Renouveler le salon » mais la raison et les offres ; pas de signalement", () => {
    montrer({ createur: true, offrePayante: false });
    expect(boutons()).toContain(fr["salon.gestion.detruire"]);
    expect(boutons()).not.toContain(fr["salon.gestion.renouveler"]);
    expect(boutons()).not.toContain(fr["salon.report.open"]);
    const n = document.querySelector("[data-renouveler-offre]")!;
    expect(n.textContent).toContain(fr["salon.gestion.renouveler.offre"]);
    const a = n.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("/pricing");
    expect(a.target).toBe("_blank");
  });

  it("créateur avec Plus ou Pro sur cet appareil : « Renouveler le salon » proposé", () => {
    montrer({ createur: true, offrePayante: true });
    expect(boutons()).toContain(fr["salon.gestion.renouveler"]);
    expect(document.querySelector("[data-renouveler-offre]")).toBeNull();
  });

  it("SALON-ACCES-12 : renouveler qui ne recule pas la fin n'est pas proposé (fin au quart d'heure inférieur, comme le serveur)", () => {
    setLang("fr");
    vue.createur = true;
    vue.offrePayante = true;
    vue.places = 4;
    vue.finMs = Date.now() + 25 * 3600_000; // au-delà de « maintenant + 24 h »
    app = mount(Gestion as never, { target: document.body }) as Record<string, unknown>;
    flushSync();
    expect(boutons()).not.toContain(fr["salon.gestion.renouveler"]);
    expect(document.querySelector("[data-renouveler-inutile]")!.textContent).toBe(fr["salon.gestion.renouveler.inutile"]);
  });

  it("durées du renouvellement par offre (décision du propriétaire du 6 décembre) : 3 jours en Plus, 7 jours en Pro, le nom de l'offre sur les autres", () => {
    montrer({ createur: true, offrePayante: true, offreSalon: "plus" });
    expect(durees()).toEqual([
      ["1\u202fh", false],
      ["6\u202fh", false],
      ["12\u202fh", false],
      ["24\u202fh", false],
      ["3\u202fjours", false],
      ["7\u202fjoursPro", true],
    ]);
    if (app) void unmount(app);
    document.body.innerHTML = "";
    montrer({ createur: true, offrePayante: true, offreSalon: "pro" });
    expect(durees().every(([, inactive]) => !inactive)).toBe(true);
  });

  it("SALON-ACCES-18 : « Enregistrer les places » désactivé tant que la valeur n'a pas changé", () => {
    montrer({ createur: true, offrePayante: false });
    const ok = [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === fr["salon.gestion.places.ok"])!;
    expect(ok.disabled || ok.getAttribute("aria-disabled") === "true").toBe(true);
  });

  const cliquer = async (libelle: string) => {
    [...document.querySelectorAll("button")].filter((b) => (b.getAttribute("aria-label") ?? b.textContent!.trim()) === libelle).at(-1)!.click();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    flushSync();
  };
  const dit = () => document.querySelector("[role=status].note")?.textContent;

  it.each([
    [null, "salon.gestion.places.fait"],
    ["occupied", "salon.gestion.err.occupied"],
    ["internal", "salon.gestion.err.generique"],
  ] as const)("places enregistrées, réponse %s", async (reponse, cle) => {
    vi.mocked(reglerPlaces).mockResolvedValueOnce(reponse);
    montrer({ createur: true, offrePayante: false });
    document.querySelector<HTMLButtonElement>("section[aria-labelledby=places-t] .ligne button:nth-of-type(2)")!.click();
    flushSync();
    await cliquer(fr["salon.gestion.places.ok"]);
    expect(reglerPlaces).toHaveBeenLastCalledWith(5);
    expect(dit()).toBe(fr[cle]);
  });

  it.each([
    [null, "salon.gestion.renouveler.fait"],
    ["offre_requise", "salon.gestion.err.offre_requise"],
    ["palier", "salon.gestion.err.palier"],
  ] as const)("renouvellement confirmé, réponse %s", async (reponse, cle) => {
    vi.mocked(renouveler).mockClear().mockResolvedValueOnce(reponse);
    montrer({ createur: true, offrePayante: true });
    await cliquer(fr["salon.gestion.renouveler"]);
    expect(renouveler).not.toHaveBeenCalled(); // la question d'abord
    await cliquer(fr["salon.gestion.renouveler"]);
    expect(renouveler).toHaveBeenCalledWith(24);
    expect(dit()).toContain(fr[cle].split("{")[0]);
  });
});
