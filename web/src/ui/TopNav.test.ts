// @vitest-environment happy-dom
// Barre du haut, ordinateur et tablette : menus déroulants en motif
// « disclosure » (bouton aria-expanded, liste de liens ou boutons), clavier (Entrée, Échap,
// flèches, Tab), fermeture au clic extérieur .
import { accountFlag } from "../app/account-flag.svelte";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import TopNav from "./TopNav.svelte";

let c: Record<string, unknown> | null = null;
function show(props: Record<string, unknown> = {}) {
  c = mount(TopNav as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
}
/** Menu du compte (connecté) : le second menu de la barre. */
const COMPTE = "compte";
const btn = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((b) => (name === COMPTE ? "navAccount" in b.dataset : b.textContent!.trim() === name))!;
const panel = (b: HTMLButtonElement) => document.getElementById(b.getAttribute("aria-controls")!)!;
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
});

describe("TopNav", () => {
  it("menu « Sécurité » seul, puis « Se connecter » ; plus rien de l'ancien service", () => {
    show();
    const nav = document.querySelector("nav")!;
    expect(nav.getAttribute("aria-label")).toBe("Menu principal");
    const b = btn("Sécurité");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(panel(b).hidden).toBe(true);
    expect([...document.querySelectorAll("button[aria-expanded]")]).toHaveLength(1);
    expect([...document.querySelectorAll(".acts a")].map((a) => [a.textContent!.trim(), a.getAttribute("href")])).toEqual([["Se connecter", "/account/sign-in"]]);
    expect(nav.textContent).not.toMatch(/Envoyer|Offres|Partages|Salon|Discussions/);
  });

  it("Sécurité : vérifier par toi-même, ce que voit le serveur et les pages existantes", () => {
    show();
    btn("Sécurité").click();
    flushSync();
    const p = panel(btn("Sécurité"));
    const titles = [...p.querySelectorAll(".it-t")].map((e) => e.textContent);
    expect(titles).toEqual(["Ce que voit le serveur", "Confidentialité", "Sécurité en détail", "Signaler un abus", "Vérifier par toi-même"]); // ordre alphabétique (9 décembre)
    const hrefs = [...p.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/security", "/privacy", "/report"]));
    expect(hrefs.some((h) => h?.includes("#"))).toBe(false);
  });

  it("clavier : flèche bas ouvre et va au premier élément, flèches et Échap ; le focus revient au bouton", () => {
    show();
    const b = btn("Sécurité");
    b.focus();
    key(b, "ArrowDown");
    expect(b.getAttribute("aria-expanded")).toBe("true");
    const items = [...panel(b).querySelectorAll<HTMLElement>("[data-nav-item]")];
    expect(document.activeElement).toBe(items[0]);
    key(items[0]!, "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    key(items[1]!, "ArrowUp");
    expect(document.activeElement).toBe(items[0]);
    key(items[0]!, "ArrowUp");
    expect(document.activeElement).toBe(items.at(-1));
    key(items.at(-1)!, "Escape");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(b);
  });

  it("un seul menu ouvert ; clic extérieur et sortie au Tab ferment", () => {
    accountFlag.connected = true;
    show();
    btn(COMPTE).click();
    flushSync();
    btn("Sécurité").click();
    flushSync();
    expect(btn(COMPTE).getAttribute("aria-expanded")).toBe("false");
    expect(btn("Sécurité").getAttribute("aria-expanded")).toBe("true");
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    flushSync();
    expect(btn("Sécurité").getAttribute("aria-expanded")).toBe("false");
    btn("Sécurité").click();
    flushSync();
    const p = panel(btn("Sécurité"));
    p.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
    flushSync();
    expect(btn("Sécurité").getAttribute("aria-expanded")).toBe("false");
  });

  it("anglais", () => {
    setLang("en");
    show();
    expect(btn("Security")).toBeDefined();
  });
});

// Souris sur PC : le survol ouvre (délai d'intention), referme (délai de grâce), bascule d'un
// menu à l'autre ; clic et clavier restent ; le tactile et les appareils sans survol n'ouvrent
// qu'au clic.
describe("TopNav au survol", () => {
  let fine = true;
  const dd = (name: string) => btn(name).parentElement!;
  const ptr = (el: Element, type: "pointerenter" | "pointerleave", pointerType = "mouse") => {
    el.dispatchEvent(new PointerEvent(type, { pointerType }));
    flushSync();
  };
  const wait = (ms: number) => {
    vi.advanceTimersByTime(ms);
    flushSync();
  };
  const expanded = (name: string) => btn(name).getAttribute("aria-expanded");
  beforeEach(() => {
    fine = true;
    vi.useFakeTimers();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) => ({ matches: fine && q === "(hover: hover) and (pointer: fine)", media: q, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ouvre après le délai d'intention, pas en traversant la barre ; sans voler le focus", () => {
    show();
    const before = document.activeElement;
    ptr(dd("Sécurité"), "pointerenter");
    wait(60);
    expect(expanded("Sécurité")).toBe("false");
    ptr(dd("Sécurité"), "pointerleave");
    wait(500);
    expect(expanded("Sécurité")).toBe("false");
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    expect(expanded("Sécurité")).toBe("true");
    expect(panel(btn("Sécurité")).hidden).toBe(false);
    expect(document.activeElement).toBe(before);
  });

  it("délai de grâce : glisser du bouton au panneau garde le menu, partir le ferme", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    ptr(dd("Sécurité"), "pointerleave");
    wait(150);
    expect(expanded("Sécurité")).toBe("true");
    ptr(dd("Sécurité"), "pointerenter");
    wait(1000);
    expect(expanded("Sécurité")).toBe("true");
    ptr(dd("Sécurité"), "pointerleave");
    wait(249);
    expect(expanded("Sécurité")).toBe("true");
    wait(1);
    expect(expanded("Sécurité")).toBe("false");
  });

  it("un seul menu : du menu du compte ouvert à « Sécurité », bascule immédiate", () => {
    accountFlag.connected = true;
    show();
    btn(COMPTE).click();
    flushSync();
    ptr(dd("Sécurité"), "pointerenter");
    expect(expanded(COMPTE)).toBe("false");
    expect(expanded("Sécurité")).toBe("true");
    wait(1000);
    expect(expanded("Sécurité")).toBe("true");
  });

  it("clic après survol : le menu reste ouvert, même en partant ; un second clic le ferme", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    btn("Sécurité").click();
    flushSync();
    expect(expanded("Sécurité")).toBe("true");
    ptr(dd("Sécurité"), "pointerleave");
    wait(1000);
    expect(expanded("Sécurité")).toBe("true");
    btn("Sécurité").click();
    flushSync();
    expect(expanded("Sécurité")).toBe("false");
  });

  it("clic pendant le délai d'intention : ouvre une fois, le minuteur ne referme rien", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(40);
    btn("Sécurité").click();
    flushSync();
    wait(1000);
    expect(expanded("Sécurité")).toBe("true");
  });

  it("clavier après survol : flèche bas va au premier élément, Échap ferme et rend le focus", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    const b = btn("Sécurité");
    b.focus();
    key(b, "ArrowDown");
    const items = [...panel(b).querySelectorAll<HTMLElement>("[data-nav-item]")];
    expect(document.activeElement).toBe(items[0]);
    // Focus dans le panneau : la souris qui part ne le referme pas.
    ptr(dd("Sécurité"), "pointerleave");
    wait(1000);
    expect(expanded("Sécurité")).toBe("true");
    key(items[0]!, "Escape");
    expect(expanded("Sécurité")).toBe("false");
    expect(document.activeElement).toBe(b);
  });

  it("Échap ferme un menu ouvert au survol quand le focus est ailleurs, sans le déplacer", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    key(document.body, "Escape");
    expect(expanded("Sécurité")).toBe("false");
    expect(document.activeElement).toBe(document.body);
  });

  it("clic ailleurs ferme un menu ouvert au survol", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    flushSync();
    expect(expanded("Sécurité")).toBe("false");
  });

  it("changement d'écran : ferme et annule un survol en attente", async () => {
    const { navigate } = await import("../app/router.svelte");
    show();
    ptr(dd("Sécurité"), "pointerenter");
    wait(100);
    navigate("/account/sign-in");
    flushSync();
    expect(expanded("Sécurité")).toBe("false");
    ptr(dd("Sécurité"), "pointerenter");
    wait(50);
    navigate("/account");
    flushSync();
    wait(1000);
    expect(expanded("Sécurité")).toBe("false");
  });

  it("tactile, stylet ou appareil sans survol fin : rien au survol, le toucher ouvre", () => {
    show();
    ptr(dd("Sécurité"), "pointerenter", "touch");
    ptr(dd("Sécurité"), "pointerenter", "pen");
    wait(1000);
    expect(expanded("Sécurité")).toBe("false");
    fine = false;
    ptr(dd("Sécurité"), "pointerenter");
    wait(1000);
    expect(expanded("Sécurité")).toBe("false");
    btn("Sécurité").click();
    flushSync();
    expect(expanded("Sécurité")).toBe("true");
  });
});

// 25 novembre : connecté, plus d'« Accueil » dans l'en-tête (le logo y mène).
describe("TopNav connecté", () => {
  it("menu au nom du nom de compte : « Paramètres », et « Se déconnecter » seulement si la page sait le faire", () => {
    accountFlag.connected = true;
    show();
    expect(document.querySelector('.acts a[href="/account/sign-in"]')).toBeNull();
    expect(btn(COMPTE).textContent).toContain("Mon compte");
    btn(COMPTE).click();
    flushSync();
    const p = panel(btn(COMPTE));
    expect([...p.querySelectorAll("[data-nav-item]")].map((e) => e.textContent!.trim())).toEqual(["Paramètres"]);
    expect(p.querySelector("a")!.getAttribute("href")).toBe("/account");
    expect(document.querySelector("[data-nav-logout]")).toBeNull();
  });
});
