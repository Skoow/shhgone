// @vitest-environment happy-dom
// Compte exigé pour acheter (D42-65) : sur « /pricing/buy » (application, `compte` donné), sans
// session, « Choisir Plus » mène à la connexion avec l'offre à reprendre ; avec une session,
// l'offre de « ?offer= » est choisie d'avance et la commande part par `compte.commander` (session
// du compte), jamais sans.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import { dateParis } from "../jour-paris";
import { garder, garderEtat, lirePasses } from "../paiement/pass";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import OffersCheckout from "./OffersCheckout.svelte";

const PREUVE = { altcha: "a", hp: "", shown_at: "1" };
vi.mock("../paiement/preuve", () => ({ preparerPreuve: vi.fn(), obtenirPreuve: vi.fn(async () => PREUVE), LimiteDefi: class extends Error {} }));

let app: Record<string, unknown> | null = null;
beforeEach(() => {
  setLang("fr");
  vi.stubGlobal("indexedDB", fakeIndexedDB());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => (String(u).endsWith("/api/payment") ? new Response(JSON.stringify({ v: 1, moyens: ["carte"], bientot: [] }), { status: 200 }) : new Response("", { status: 404 }))),
  );
});
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
async function monter(props: object) {
  app = mount(OffersCheckout as never, { target: document.body, props }) as Record<string, unknown>;
  // Offre du serveur lue (vente ouverte).
  await vi.waitFor(() => {
    flushSync();
    expect(document.querySelector("[data-checkout]")!.getAttribute("data-vente")).toBe("ouverte");
  });
}

describe("ligne « Votre compte a une offre »", () => {
  const ranger = () => garder(indexedDB, { id: "c1", pass: new Uint8Array(32), offre: "plus", jours: 30, moyen: "carte", enAttente: true, cree: 1 });
  const ligne = () => document.querySelector("[data-mine]")?.textContent;
  it("commande abandonnée : une commande, pas une offre ni une note de vente", async () => {
    await ranger();
    await monter({ compte: { connecte: () => true, commander: vi.fn() } });
    await vi.waitFor(() => expect(ligne()).toBe("Une commande est enregistrée sur cet appareil. Voir son état"));
  });
  it("offre payée : dite, avec la note de vente", async () => {
    await ranger();
    await garderEtat(indexedDB, "c1", { etat: "payee", offre: "plus", fin: "2999-01-01", droits: [], jour: dateParis() });
    await monter({ compte: { connecte: () => true, commander: vi.fn() } });
    await vi.waitFor(() => expect(ligne()).toBe("Votre compte a une offre. Voir son état ou télécharger la note de vente"));
  });
});

describe("compte exigé pour acheter (D42-65)", () => {
  it("sans session : « Choisir Plus » et « Choisir Pro » mènent à la connexion, avec l'offre et la durée à reprendre ; aucune commande", async () => {
    const commander = vi.fn();
    await monter({ compte: { connecte: () => false, commander } });
    const liens = [...document.querySelectorAll<HTMLAnchorElement>("[data-pick-link]")];
    expect(liens.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Choisir Plus", "/account/sign-in?next=plus-month"],
      ["Choisir Pro", "/account/sign-in?next=pro-month"],
    ]);
    // Durée changée : le lien suit.
    document.querySelector<HTMLInputElement>('[data-billing] input[value="year"]')!.click();
    flushSync();
    expect(document.querySelector<HTMLAnchorElement>("[data-tier=pro] [data-pick-link]")!.getAttribute("href")).toBe("/account/sign-in?next=pro-year");
    expect(document.querySelector("[data-tier] input[type=radio]")).toBeNull();
    expect(commander).not.toHaveBeenCalled();
  });

  it("avec session : offre de « ?offer= » choisie d'avance ; la commande part par compte.commander (session du compte), puis la page du prestataire", async () => {
    // Rangé avant la commande : payer sans pouvoir prouver son achat est impossible.
    const commander = vi.fn(async (pass: Uint8Array) => {
      expect((await lirePasses(indexedDB)).map((p) => [...p.pass])).toEqual([[...pass]]);
      return { url: "https://paie.example/i/1" };
    });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...location, assign, search: "", pathname: "/pricing/buy" });
    await monter({ compte: { connecte: () => true, commander }, offre: "pro-year" });
    expect(document.querySelector("[data-pick-link]")).toBeNull();
    expect(document.querySelector("[data-tier=pro]")!.classList.contains("on")).toBe(true);
    expect(document.querySelector<HTMLInputElement>('[data-billing] input[value="year"]')!.checked).toBe(true);
    document.querySelector<HTMLInputElement>("[data-waiver]")!.click();
    flushSync();
    const pay = document.querySelector<HTMLButtonElement>("[data-pay]")!;
    expect(pay.disabled).toBe(false);
    pay.click();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("https://paie.example/i/1"));
    expect(commander).toHaveBeenCalledTimes(1);
    expect(await lirePasses(indexedDB)).toHaveLength(1);
    const [pass, demande, preuve] = commander.mock.calls[0]! as unknown as [Uint8Array, object, object];
    expect(pass).toHaveLength(32);
    expect(demande).toEqual({ offre: "pro", jours: 365, moyen: "carte", renonciation: true });
    expect(preuve).toEqual(PREUVE);
    // Aucune commande sans la session : rien n'est envoyé directement à /api/payment/order.
    expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/order"))).toEqual([]);
  });

  it("session échue au serveur (401) : message et lien « Se reconnecter » vers l'offre choisie", async () => {
    const commander = vi.fn(async () => ({ erreur: "compte" as const }));
    await monter({ compte: { connecte: () => true, commander }, offre: "plus-month" });
    document.querySelector<HTMLInputElement>("[data-waiver]")!.click();
    flushSync();
    document.querySelector<HTMLButtonElement>("[data-pay]")!.click();
    await vi.waitFor(() => {
      flushSync();
      expect(document.querySelector("[data-pay-error]")!.textContent).toContain("Votre session a pris fin. Rien n'a été prélevé.");
    });
    expect(document.querySelector<HTMLAnchorElement>("[data-pay-error] a")!.getAttribute("href")).toBe("/account/sign-in?next=plus-month");
    expect(await lirePasses(indexedDB)).toEqual([]); // commande refusée : pass oublié
  });

  it("phrase sous le bouton : l'offre est liée au compte (plus « Sans compte, votre offre ne vit que sur cet appareil »)", async () => {
    await monter({ compte: { connecte: () => true, commander: vi.fn() } });
    const dev = document.querySelector(".dev")!.textContent!;
    expect(dev).toContain("Une offre s'achète avec un compte et le suit, sur un appareil à la fois");
    expect(dev).not.toContain("ne vit que sur cet appareil");
  });
});
