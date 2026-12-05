// @vitest-environment happy-dom
// D42-77 : lien supprimé par l'administration de Shhgone (404 « moderated », pour ce seul
// lien). Texte fixe choisi par le client, en français et en anglais, sur la page d'état d'un
// partage et sur l'écran de fin d'un salon (entrée refusée ou membres connectés, raison 8).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { setLang } from "../i18n/i18n.svelte";
import { RAISONS_FIN } from "../salon/protocole";
import Invalid from "./Invalid.svelte";

let app: Record<string, unknown> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  setLang("fr");
});

const FR = "Ce lien a été supprimé par Shhgone pour une utilisation non conforme aux conditions d'utilisation.";
const EN = "This link was removed by Shhgone for use that does not comply with the terms of use.";

describe("lien supprimé par la modération (D42-77)", () => {
  it("textes : partage et salon, FR et EN ; jamais « 100 % »", () => {
    expect(fr["moderated"]).toBe("Ce lien n'existe plus.");
    expect(en["moderated"]).toBe("This link no longer exists.");
    for (const k of ["moderated.hint", "salon.end.modere", "salon.join.err.modere"] as const) {
      expect(fr[k]).toBe(FR);
      expect(en[k]).toBe(EN);
    }
    expect(RAISONS_FIN.modere).toBe(8);
  });
  for (const lang of ["fr", "en"] as const)
    it(`page d'état « moderated » (${lang}) : encadré « ce lien n'existe plus » et le motif, aucun bouton Réessayer`, () => {
      setLang(lang);
      const d = lang === "fr" ? fr : en;
      app = mount(Invalid as never, { target: document.body, props: { kind: "moderated" } }) as Record<string, unknown>;
      flushSync();
      expect(document.querySelector("[data-invalid=moderated] h1")!.textContent!.trim()).toBe(d["moderated.title"]);
      expect(document.body.textContent).toContain(d["moderated"]);
      expect(document.body.textContent).toContain(lang === "fr" ? FR : EN);
      expect(document.body.textContent).not.toContain(d["invalid.hint"]);
      expect([...document.querySelectorAll("button")].some((b) => /Réessayer|Try again/u.test(b.textContent!))).toBe(false);
    });
});
