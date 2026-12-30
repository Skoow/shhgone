// @vitest-environment happy-dom
// Accueil (décisions du propriétaire du 16 décembre 2026) : textes clés, aucune comparaison ni
// messagerie concurrente nommée, aucun lien vers un autre site que le dépôt du code, scène « Vous /
// Le serveur » et minuteurs de l'app (engine/messagerie).
import { readFileSync } from "node:fs";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { setLang } from "../i18n/i18n.svelte";
import { SOURCE_URL } from "../routes/pages/depot";
import Accueil from "./Accueil.svelte";
import { MINUTEURS } from "./minuteurs";

class IO {
  observe() {}
  disconnect() {}
}
globalThis.IntersectionObserver ??= IO as never;

let c: Record<string, unknown> | null = null;
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  setLang("fr");
});
function show(lang: "fr" | "en" = "fr") {
  setLang(lang);
  c = mount(Accueil as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
}

/** Messageries concurrentes : jamais nommées sur l'accueil (décision du 16 décembre). */
const CONCURRENTS = /[Cc]oncurren|[Cc]ompetitor|WhatsApp|Signal|Telegram|iMessage|Threema|Olvid|SimpleX|Session|Wire|Element|Messenger/u;

describe("accueil", () => {
  for (const lang of ["fr", "en"] as const)
    it(`${lang} : un h1, des h2, aucun concurrent ni comparaison, aucun « 100 % »`, () => {
      show(lang);
      const d = lang === "fr" ? fr : en;
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      expect(document.querySelector("h1")!.textContent).toBe(d["accueil.h1"]);
      expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(
        (["accueil.pseudo.h", "accueil.fin.h", "accueil.serveur.h", "accueil.fichiers.h", "accueil.verifier.h", "accueil.fin2.h"] as const).map((k) => d[k]),
      );
      const texte = document.body.textContent!;
      expect(texte).not.toMatch(CONCURRENTS);
      expect(texte).not.toMatch(/100\s*%|messageries courantes|comparer|compare/iu);
      for (const [k, v] of Object.entries(d)) if (k.startsWith("accueil.")) expect(v, k).not.toMatch(CONCURRENTS);
    });

  it("liens : la page d'envoi, les limites (page Sécurité), la vérification, et le dépôt du code (seul lien sortant)", () => {
    show();
    const liens = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(liens).toContain("/send");
    expect(document.querySelector("[data-limites]")!.getAttribute("href")).toBe("/security");
    expect(liens).toContain("/verify");
    expect(liens.filter((h) => /^https?:/.test(h!))).toEqual([SOURCE_URL]);
  });

  it("« Voir ce que reçoit le serveur » bascule la scène ; seule la couche affichée est lue", () => {
    show();
    const scene = document.querySelector<HTMLElement>(".scene")!;
    expect(scene.dataset.vue).toBe("vous");
    document.querySelector<HTMLButtonElement>("[data-voir-serveur]")!.click();
    flushSync();
    expect(scene.dataset.vue).toBe("serveur");
    for (const n of scene.querySelectorAll(".plain")) expect(n.getAttribute("aria-hidden")).toBe("true");
    for (const n of scene.querySelectorAll(".sealed")) expect(n.getAttribute("aria-hidden")).toBe("false");
  });

  // Revue du 17 décembre : seuls les messages ont une taille unique ; pièces et vocaux vont par paliers,
  // et le menu vaut aussi pour les partages.
  for (const [lang, d] of [["fr", fr], ["en", en]] as const)
    it(`${lang} : taille des blocs dite sans exagérer, membres anonymes, traces d'incident jusqu'à la procédure`, () => {
      expect(d["nav.sec.server.d"]).not.toMatch(/même taille|same size|taille fixe|fixed-size/iu);
      expect(d["accueil.serveur.p"]).toMatch(lang === "fr" ? /paliers/u : /steps/u);
      expect(d["accueil.scene.membres"]).toMatch(lang === "fr" ? /anonymes/u : /anonymous/u);
      expect(d["accueil.serveur.i"]).toMatch(lang === "fr" ? /plainte/u : /complaint/u);
    });

  it("minuteurs : ceux que la messagerie propose à l'envoi, aucun réglage « jamais »", () => {
    const app = readFileSync("../engine/messagerie/src/conversations.rs", "utf8");
    expect(/MINUTEURS_ENVOI: \[u8; \d+\] = \[([\d, ]+)\]/.exec(app)![1]!.split(", ").map(Number)).toEqual([...MINUTEURS]);
  });
});
