// @vitest-environment happy-dom
// Barre du bas (téléphone) : des onglets seulement avec un compte ouvert, jamais « Déconnexion »
// (audit visuel B13 : dans la page Compte). L'onglet « Compte » mène à « /account ».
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
  it("sans session : aucun onglet", () => {
    accountFlag.logout = async () => undefined;
    show();
    expect(document.querySelectorAll("[data-tabbar] li")).toHaveLength(0);
  });

  it("avec session : onglet Compte vers /account, jamais « Déconnexion »", () => {
    accountFlag.logout = async () => undefined;
    accountFlag.connected = true;
    show();
    expect(sortie()).toBeNull();
    expect(document.querySelector("[data-tabbar]")!.textContent).not.toMatch(/Déconnexion|Quitter/u);
    const compte = [...document.querySelectorAll<HTMLAnchorElement>("[data-tabbar] a")].find((a) => a.textContent!.includes("Compte"))!;
    expect(compte.getAttribute("href")).toBe("/account");
  });
});
