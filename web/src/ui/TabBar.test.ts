// @vitest-environment happy-dom
// Barre du bas (téléphone) : « Déconnexion » seulement avec un compte ouvert (retour du
// propriétaire, 2 décembre : vu sans session) ; il disparaît dès que la session est fermée.
// L'onglet « Compte » mène à « /account » (connexion quand aucune session n'est ouverte, App.svelte).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Route courante simulée (la page Compte n'existe qu'avec __COMPTES__, faux sous vitest).
const R = vi.hoisted(() => ({ nom: "home", vers: [] as string[] }));
vi.mock("../app/router.svelte", async (orig) => {
  const m = await orig<typeof import("../app/router.svelte")>();
  return { ...m, router: { get current() { return { ...m.router.current, name: R.nom }; } }, navigate: (p: string) => void R.vers.push(p) };
});
import { accountFlag } from "../app/account-flag.svelte";
import { setLang } from "../i18n/i18n.svelte";
import TabBar from "./TabBar.svelte";

let c: Record<string, unknown> | null = null;
const show = () => {
  c = mount(TabBar as never, { target: document.body, props: {} }) as Record<string, unknown>;
  flushSync();
};
const sortie = () => document.querySelector("[data-tab-logout]");

beforeEach(() => setLang("fr"));
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  accountFlag.connected = false;
  accountFlag.logout = null;
});

describe("TabBar", () => {
  it("sans session : ni onglet ni « Déconnexion », même si la déconnexion est branchée", () => {
    accountFlag.logout = async () => undefined;
    show();
    expect(sortie()).toBeNull();
    expect(document.querySelectorAll("[data-tabbar] li")).toHaveLength(0);
  });

  it("avec session : « Déconnexion » présent, onglet Compte vers /account ; retiré à la fermeture", () => {
    accountFlag.logout = async () => undefined;
    accountFlag.connected = true;
    show();
    expect(sortie()).not.toBeNull();
    expect(sortie()!.textContent).toContain("Déconnexion");
    const compte = [...document.querySelectorAll<HTMLAnchorElement>("[data-tabbar] a")].find((a) => a.textContent!.includes("Compte"))!;
    expect(compte.getAttribute("href")).toBe("/account");
    accountFlag.connected = false;
    flushSync();
    expect(sortie()).toBeNull();
  });

  // Point D (9 décembre) : « Se déconnecter » n'est plus sur la page Compte ; depuis la barre, on
  // y arrive sur la page de connexion, comme avec l'ancien bouton de la page.
  it("« Déconnexion » depuis la page Compte : confirmée, puis la page de connexion", async () => {
    let fermee = 0;
    accountFlag.logout = async () => void fermee++;
    accountFlag.connected = true;
    R.nom = "compte";
    R.vers = [];
    show();
    (sortie() as HTMLButtonElement).click();
    flushSync();
    expect(fermee).toBe(0);
    document.querySelector<HTMLButtonElement>("[data-confirm-dialog] [data-confirm-yes]")!.click();
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
    expect(fermee).toBe(1);
    expect(R.vers).toEqual(["/account/sign-in"]);
    R.nom = "home";
  });
});
