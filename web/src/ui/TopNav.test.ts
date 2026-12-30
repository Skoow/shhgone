// @vitest-environment happy-dom
// Barre du haut, ordinateur et tablette : « Se connecter », ou le menu du compte (motif disclosure).
import { accountFlag } from "../app/account-flag.svelte";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import TopNav from "./TopNav.svelte";

let c: Record<string, unknown> | null = null;
function show(props: Record<string, unknown> = {}) {
  c = mount(TopNav as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
}
const btn = () => document.querySelector<HTMLButtonElement>("[data-nav-account]")!;
const items = () => [...document.getElementById(btn().getAttribute("aria-controls")!)!.querySelectorAll<HTMLElement>("[data-nav-item]")];
const expanded = () => btn().getAttribute("aria-expanded");
function ouvert() {
  accountFlag.connected = true;
  show();
  btn().click();
  flushSync();
}
const key = (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  flushSync();
};

beforeEach(() => setLang("fr"));
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  accountFlag.connected = false;
  accountFlag.logout = null;
});

describe("TopNav", () => {
  it("hors connexion : « Se connecter » seul, aucun menu", () => {
    show();
    expect(document.querySelector("nav")!.getAttribute("aria-label")).toBe("Menu principal");
    expect([...document.querySelectorAll("nav a, nav button")].map((a) => [a.textContent!.trim(), a.getAttribute("href")])).toEqual([["Se connecter", "/account/sign-in"]]);
  });

  it("connecté : menu au nom du compte, « Mon compte », et « Se déconnecter » seulement si la page sait le faire", () => {
    ouvert();
    expect(document.querySelector('nav a[href="/account/sign-in"]')).toBeNull();
    expect(btn().textContent).toContain("Mon compte");
    expect(items().map((e) => e.textContent!.trim())).toEqual(["Mon compte"]);
    expect(items()[0]!.getAttribute("href")).toBe("/account");
    accountFlag.logout = async () => {};
    flushSync();
    expect(items().map((e) => e.textContent!.trim())).toEqual(["Mon compte", "Se déconnecter"]);
  });

  it("clavier : flèches, Début, Fin et Échap ; le focus revient au bouton", () => {
    accountFlag.logout = async () => {};
    accountFlag.connected = true;
    show();
    btn().focus();
    key(btn(), "ArrowDown");
    expect(expanded()).toBe("true");
    const [premier, dernier] = items() as [HTMLElement, HTMLElement];
    const pas = (el: HTMLElement, k: string, vers: HTMLElement) => {
      key(el, k);
      expect(document.activeElement).toBe(vers);
    };
    expect(document.activeElement).toBe(premier);
    pas(premier, "ArrowDown", dernier);
    pas(dernier, "ArrowDown", premier);
    pas(premier, "ArrowUp", dernier);
    pas(dernier, "Home", premier);
    pas(premier, "End", dernier);
    pas(dernier, "Escape", btn());
    expect(expanded()).toBe("false");
    pas(btn(), "ArrowUp", dernier);
  });

  it("se ferme : second clic, clic ailleurs, sortie au Tab, changement d'écran", async () => {
    const { navigate } = await import("../app/router.svelte");
    ouvert();
    btn().click();
    flushSync();
    expect(expanded()).toBe("false");
    for (const sortir of [
      () => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })),
      () => items()[0]!.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body })),
      () => navigate("/account/sign-in"),
    ]) {
      btn().click();
      flushSync();
      expect(expanded()).toBe("true");
      sortir();
      flushSync();
      expect(expanded()).toBe("false");
    }
  });
});
