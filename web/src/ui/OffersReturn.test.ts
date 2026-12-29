// @vitest-environment happy-dom
// Retour de paiement (/pricing/return) : commande en attente jamais oubliable, offre payée jamais
// cachée par une commande abandonnée, offre échue, état illisible.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { b64u } from "../engine/pure";
import { setLang } from "../i18n/i18n.svelte";
import { garder, lirePasses } from "../paiement/pass";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import OffersReturn from "./OffersReturn.svelte";

type Etat = Record<string, unknown> | "ferme" | null;
let app: Record<string, unknown> | null = null;
let idb: FakeIdb;
const passe = (n: number) => new Uint8Array(32).fill(n);
const commande = (n: number, enAttente: boolean) => garder(idb, { id: `c${n}`, pass: passe(n), offre: "plus", jours: 30, moyen: "carte", enAttente, cree: n });
const PAYEE = { etat: "payee", offre: "plus", fin: "2999-01-01" };

function ouvrir(etats: Record<number, Etat>) {
  const fetch = vi.fn(async (_u: string, init: RequestInit) => {
    const p = (init.headers as Record<string, string>)["X-Shh-Pass"];
    const e = etats[Number(Object.keys(etats).find((n) => b64u(passe(Number(n))) === p))];
    if (e === null || e === undefined) throw new TypeError("réseau");
    return e === "ferme" ? new Response("{}", { status: 404 }) : new Response(JSON.stringify({ v: 1, droits: [], offre: null, fin: null, ...e }), { status: 200 });
  });
  app = mount(OffersReturn as never, { target: document.body, props: { rapide: 5, net: { origin: "https://shh.test", fetch } } }) as Record<string, unknown>;
}
const vue = (v: string) => vi.waitFor(() => expect(document.querySelector("[data-return]")!.getAttribute("data-return")).toBe(v));
const bouton = (sel: string) => document.querySelector<HTMLButtonElement>(sel);

beforeEach(() => {
  setLang("fr");
  idb = fakeIndexedDB();
  vi.stubGlobal("indexedDB", idb);
});
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("retour de paiement", () => {
  it("en attente : pas d'« Oublier », puis payée sans recharger, et rangée comme payée", async () => {
    await commande(1, true);
    const etats: Record<number, Etat> = { 1: { etat: "attente" } };
    ouvrir(etats);
    await vue("attente");
    expect(bouton("[data-forget]")).toBeNull();
    etats[1] = PAYEE;
    await vue("payee");
    expect(bouton("[data-note]")).not.toBeNull();
    await vi.waitFor(async () => expect((await lirePasses(idb))[0]!.enAttente).toBe(false));
  });

  it("commande abandonnée avec une offre payée à côté : « Oublier » mène à l'offre, avec sa note de vente", async () => {
    await commande(1, false);
    await commande(2, true);
    ouvrir({ 1: PAYEE, 2: { etat: "non_aboutie" } });
    await vue("non_aboutie");
    bouton("[data-forget]")!.click();
    await vue("payee");
    expect(bouton("[data-note]")).not.toBeNull();
    expect((await lirePasses(idb)).map((g) => g.id)).toEqual(["c1"]);
  });

  it("« Voir mon autre offre » : la commande abandonnée reste gardée", async () => {
    await commande(1, false);
    await commande(2, true);
    ouvrir({ 1: PAYEE, 2: { etat: "non_aboutie" } });
    await vue("non_aboutie");
    bouton("[data-next]")!.click();
    await vue("payee");
    expect(bouton("[data-next]")).toBeNull();
    expect(await lirePasses(idb)).toHaveLength(2);
  });

  it("offre échue : dite terminée, jamais « ajoutée jusqu'au » une date passée ; la note de vente reste", async () => {
    await commande(1, false);
    ouvrir({ 1: { ...PAYEE, fin: "2020-01-02" } });
    await vue("echue");
    expect(document.body.textContent).toContain("valable jusqu'au 1 janvier 2020");
    expect(bouton("[data-note]")).not.toBeNull();
  });

  it("serveur muet ou paiement fermé : dit, sans « Oublier », et la page se reprend seule", async () => {
    await commande(1, true);
    const etats: Record<number, Etat> = { 1: null };
    ouvrir(etats);
    await vue("reseau");
    expect(bouton("[data-forget]")).toBeNull();
    etats[1] = "ferme";
    await vue("ferme");
    expect(bouton("[data-forget]")).toBeNull();
    etats[1] = PAYEE;
    await vue("payee");
  });

  it("dernière commande oubliée : « Aucune commande »", async () => {
    await commande(1, true);
    ouvrir({ 1: { etat: "inconnue" } });
    await vue("non_aboutie");
    bouton("[data-forget]")!.click();
    flushSync();
    await vue("aucune");
  });
});

it("serveur figé (aucune réponse) : la page le dit au lieu de « … » sans fin", async () => {
  // Délai réseau ramené à 50 ms ; le faux réseau ne répond jamais et respecte le signal, comme fetch.
  const delai = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(), 50); return c.signal; });
  try {
    await commande(1, true);
    const fetch = vi.fn((_u: string, i: RequestInit) => new Promise((_, non) => i.signal?.addEventListener("abort", () => non(new TypeError("délai")))));
    app = mount(OffersReturn as never, { target: document.body, props: { rapide: 5, net: { origin: "https://shh.test", fetch } } }) as Record<string, unknown>;
    await vi.waitFor(() => { flushSync(); expect(fetch).toHaveBeenCalled(); });
    await vi.waitFor(() => { flushSync(); expect(document.querySelector("[data-return]")!.getAttribute("data-return")).toBe("reseau"); });
  } finally { delai.mockRestore(); }
});

it("stockage refusé : la page le dit au lieu de « … » sans fin", async () => {
  vi.stubGlobal("indexedDB", { open: () => { throw new Error("refusé"); }, databases: async () => { throw new Error("refusé"); } });
  app = mount(OffersReturn as never, { target: document.body, props: { rapide: 5 } }) as Record<string, unknown>;
  await vue("aucune");
});
