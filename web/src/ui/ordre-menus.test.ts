// @vitest-environment happy-dom
// Ordre alphabétique des menus et listes de liens, dans la langue affichée (décision du
// propriétaire du 9 décembre) : barre du haut et ses menus, menu du téléphone, barre du bas,
// « Retour au site » du salon ; en français et en anglais.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { accountFlag } from "../app/account-flag.svelte";
import { setLang } from "../i18n/i18n.svelte";
import TopNav from "./TopNav.svelte";
import MobileMenu from "./MobileMenu.svelte";
import TabBar from "./TabBar.svelte";
import SortieSite from "../routes/salon/SortieSite.svelte";

let c: Record<string, unknown> | null = null;
const show = (C: unknown) => {
  c = mount(C as never, { target: document.body, props: {} }) as Record<string, unknown>;
  flushSync();
};
const txt = (sel: string) => [...document.querySelectorAll(sel)].map((e) => e.textContent!.trim());
afterEach(async () => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  accountFlag.connected = false;
  await setLang("fr");
});

describe("ordre alphabétique des menus", () => {
  it("barre du haut : menus et leurs entrées, en français puis en anglais", async () => {
    for (const [lang, haut, envoyer, securite] of [
      ["fr", ["Envoyer", "Offres", "Sécurité"], ["Fichiers", "Photo ou vidéo"], ["Ce que voit le serveur", "Comment ça marche", "Confidentialité", "Sécurité en détail", "Signaler un abus"]],
      ["en", ["Plans", "Security", "Send"], ["Files", "Photo or video"], ["How it works", "Privacy", "Report abuse", "Security in detail", "What the server sees"]],
    ] as const) {
      await setLang(lang);
      show(TopNav);
      expect(txt(".main > li > .dd > .nl, .main > li > a.nl")).toEqual(haut);
      expect(txt(".panel.share .it-t")).toEqual(envoyer);
      expect(txt(".panel.security .it-t")).toEqual(securite);
      expect(txt(".acts > a.btn")).toEqual(__SALONS__ ? (lang === "fr" ? ["Partages", "Salons", "Se connecter"] : ["Rooms", "Shares", "Sign in"]).slice(0, __COMPTES__ ? 3 : 2) : [lang === "fr" ? "Partages" : "Shares"]);
      void unmount(c!);
      c = null;
    }
  });

  it("menu du téléphone, en français puis en anglais", async () => {
    for (const [lang, attendu] of [
      ["fr", ["Nouveau partage", "Offres", "Partages", "Salons"]],
      ["en", ["New share", "Plans", "Rooms", "Shares"]],
    ] as const) {
      await setLang(lang);
      show(MobileMenu);
      expect(txt("[data-menu] .mm-list > li > a .mm-t")).toEqual(attendu.filter((x) => __SALONS__ || !/^(Salons|Rooms)$/.test(x)));
      void unmount(c!);
      c = null;
    }
  });

  // Barre du bas : plus l'ordre alphabétique, un ordre fixe (décision du propriétaire du
  // 12 décembre, d8898079) : Nouveau, Partages, Discussions, Compte ; « Déconnexion » au bout.
  it("barre du bas (compte ouvert) : ordre fixe Nouveau, Partages, Discussions, Compte ; « Déconnexion » au bout", async () => {
    accountFlag.connected = true;
    for (const [lang, attendu] of [
      ["fr", ["Nouveau", "Partages", "Discussions", "Compte"]],
      ["en", ["New", "Shares", "Chats", "Account"]],
    ] as const) {
      await setLang(lang);
      show(TabBar);
      expect(txt("[data-tabbar] a.tab .lb")).toEqual(attendu.filter((x) => __SALONS__ || !/^(Discussions|Chats)$/.test(x)));
      void unmount(c!);
      c = null;
    }
  });

  it("« Retour au site » du salon, en français puis en anglais", async () => {
    for (const [lang, attendu] of [
      ["fr", ["Accueil", "Discussions", "Partages"]],
      ["en", ["Chats", "Home", "Shares"]],
    ] as const) {
      await setLang(lang);
      show(SortieSite);
      (document.querySelector("[data-salon-accueil]") as HTMLButtonElement).click();
      flushSync();
      const l = txt("[data-salon-sortie] a").filter((x) => !/^(Se connecter|Sign in|Paramètres|Settings)$/.test(x));
      expect(l).toEqual(attendu);
      const tout = txt("[data-salon-sortie] a");
      expect([...tout].sort((a, b) => a.localeCompare(b, lang, { sensitivity: "base" }))).toEqual(tout);
      void unmount(c!);
      c = null;
    }
  });
});
