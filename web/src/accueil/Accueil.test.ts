// @vitest-environment happy-dom
// Accueil (D42-222) : textes clés, aucun concurrent ni prix, aucun lien sortant ; ce que l'app ne sait
// pas encore faire n'est dit que dans « Encore en préparation » ; durées comparées au moteur.
import { readFileSync } from "node:fs";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { setLang } from "../i18n/i18n.svelte";
import Accueil from "./Accueil.svelte";

vi.mock("./Points.svelte", () => ({ default: () => ({}) })); // toile : happy-dom n'en a pas

const CONCURRENTS = /[Cc]oncurren|[Cc]ompetitor|WhatsApp|\bSignal\b|Telegram|iMessage|Threema|Olvid|SimpleX|Messenger/u;
/** Pas encore codé (engine/messagerie/README.md). */
const A_VENIR = /photos? et|vocaux|fichiers|vue unique|groupe|trajet|position|traduction|voice messages|files|view once|group|journey|location|translation/iu;

let c: Record<string, unknown> | undefined;
afterEach(() => {
  if (c) void unmount(c);
  document.body.innerHTML = "";
  setLang("fr");
});

describe("accueil", () => {
  for (const [lang, d] of [["fr", fr], ["en", en]] as const)
    it(`${lang} : un h1, des h2, ni concurrent ni prix ni promesse absolue ; aucun lien sortant ; l'app arrive`, () => {
      setLang(lang);
      c = mount(Accueil as never, { target: document.body }) as Record<string, unknown>;
      flushSync();
      expect([...document.querySelectorAll("h1")].map((h) => h.textContent)).toEqual([d["accueil.h1"]]);
      expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(
        (["accueil.fonctions.h", "accueil.serveur.h", "accueil.pas.h", "accueil.questions.h"] as const).map((k) => d[k]),
      );
      expect(document.querySelector(".apps")!.textContent).toBe(d["accueil.apps"]);
      expect([...document.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/security"]);
      const texte = document.body.textContent!;
      expect(texte).not.toMatch(CONCURRENTS);
      expect(texte).not.toMatch(/100\s*%|€|\$|télécharger|download|parfait|perfect/iu);
      const ailleurs = document.querySelector("#fonctions")!;
      ailleurs.querySelector(".bientot")!.remove();
      expect(ailleurs.textContent).not.toMatch(A_VENIR);
      expect(d["accueil.oui.ip"]).toMatch(lang === "fr" ? /sauf en cas d'attaque présumée/u : /except/u);
    });

  it("durées : celles que la messagerie propose à l'envoi", () => {
    const app = readFileSync("../engine/messagerie/src/conversations.rs", "utf8");
    expect(/MINUTEURS_ENVOI: \[u8; \d+\] = \[([\d, ]+)\]/.exec(app)![1]).toBe("1, 3, 4, 5");
    expect(fr["accueil.duree.d"]).toMatch(/^Dès lu, une heure, un jour ou une semaine\./u);
  });
});
