// @vitest-environment happy-dom
// Ordre alphabétique des menus et listes de liens, dans la langue affichée (décision du
// propriétaire du 9 décembre) : menu « Sécurité » de la barre du haut, en français et en anglais.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import TopNav from "./TopNav.svelte";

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
  await setLang("fr");
});

describe("ordre alphabétique des menus", () => {
  it("menu « Sécurité », en français puis en anglais", async () => {
    for (const [lang, securite] of [
      ["fr", ["Ce que voit le serveur", "Confidentialité", "Sécurité en détail", "Signaler un abus", "Vérifier par vous-même"]],
      ["en", ["Check for yourself", "Privacy", "Report abuse", "Security in detail", "What the server sees"]],
    ] as const) {
      await setLang(lang);
      show(TopNav);
      expect(txt(".panel.security .it-t")).toEqual(securite);
      void unmount(c!);
      c = null;
    }
  });
});
