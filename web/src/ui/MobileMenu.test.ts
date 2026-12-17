// @vitest-environment happy-dom
// Menu du téléphone : pas de « Salon » (créé depuis Salons, décision du propriétaire du 2 décembre) ;
// « Sécurité » (décision du 17 décembre), Partages et Offres, sans accordéon.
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
  it("Sécurité, Partages, Offres ; pas de Salon ; aucun accordéon", () => {
    const b = document.querySelector<HTMLButtonElement>("[data-menu-button]")!;
    b.click();
    flushSync();
    expect(b.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector("[data-menu]")!;
    const texte = (e: Element) => e.querySelector(".mm-t")!.textContent!.trim();
    const liens = [...menu.querySelectorAll(".mm-list > li > a")].map(texte);
    // Sans compte ouvert (pas de barre du bas) : « Nouveau partage » en tête (campagne d'essais du
    // 6 décembre, MOBILE-15, TRANS-16). Ordre alphabétique (décision du propriétaire du 9 décembre).
    expect(liens).toEqual(__SALONS__ ? ["Discussions", "Nouveau partage", "Offres", "Partages", "Sécurité"] : ["Nouveau partage", "Offres", "Partages", "Sécurité"]);
    expect(menu.querySelector('a[href$="/security"]')!.querySelector(".mm-t")!.textContent).toBe("Sécurité");
    const tout = [...menu.querySelectorAll(".mm-l")].map(texte);
    expect(tout.some((x) => /^Salon$/.test(x))).toBe(false);
    expect(menu.querySelector('a[href$="/room/new"]')).toBeNull();
    expect(menu.querySelector("[aria-expanded]")).toBeNull();
  });
});
