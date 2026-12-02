// @vitest-environment happy-dom
// Barre du bas (téléphone) : « Déconnexion » seulement avec un compte ouvert (retour du
// propriétaire, 2 décembre : vu sans session) ; il disparaît dès que la session est fermée.
// L'onglet « Compte » mène à « /account » (connexion quand aucune session n'est ouverte, App.svelte).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
});
