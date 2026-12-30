// @vitest-environment happy-dom
// Menu du téléphone : « Sécurité » (décision du 17 décembre) puis le compte, sans accordéon.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import MobileMenu from "./MobileMenu.svelte";

let c: Record<string, unknown> | null = null;
beforeEach(() => {
  setLang("fr");
  c = mount(MobileMenu as never, { target: document.body, props: {} }) as Record<string, unknown>;
  flushSync();
});
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

describe("MobileMenu", () => {
  it("Sécurité et « Se connecter » ; rien de l'ancien service ; aucun accordéon", () => {
    const b = document.querySelector<HTMLButtonElement>("[data-menu-button]")!;
    b.click();
    flushSync();
    expect(b.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector("[data-menu]")!;
    const texte = (e: Element) => e.querySelector(".mm-t")!.textContent!.trim();
    const liens = [...menu.querySelectorAll(".mm-list > li > a")].map(texte);
    expect(liens).toEqual(["Sécurité"]);
    expect(menu.querySelector('a[href$="/account/sign-in"]')).not.toBeNull();
    expect(menu.textContent).not.toMatch(/Partage|Offres|Discussions|Salon/);
    expect(menu.querySelector("[aria-expanded]")).toBeNull();
  });
});
