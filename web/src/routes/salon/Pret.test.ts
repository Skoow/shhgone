// @vitest-environment happy-dom
// « Salon prêt » et « Partages » (spec §33, D42-30) : le salon est gardé d'office (lien de
// gestion et lien d'invitation, jamais le mot de passe) ; l'écran dit seulement « Retrouvez ce
// salon dans Partages ». L'appareil ne peut rien garder : le lien de gestion est montré
// d'emblée, avec l'avertissement, pour être gardé à la main.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { fr } from "../../i18n/fr";
import { vue } from "../../salon/salon.svelte";
import { memoryBackend } from "../../storage/idb";
import { configurerPartages, tousLesPartages } from "../../storage/partages.svelte";
import Pret from "./Pret.svelte";

const GESTION = "https://x.example/salon#s" + "g".repeat(43);
const LIEN = "https://x.example/salon#c" + "c".repeat(43);
const MDP = "Abcdef-1234";
let app: Record<string, unknown> | null = null;
async function montrer() {
  setLang("fr");
  vue.finMs = Date.now() + 3600_000;
  vue.places = 4;
  vue.pret = { lien: LIEN, mdp: MDP, gestion: GESTION };
  app = mount(Pret as never, { target: document.body }) as Record<string, unknown>;
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
}
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  vue.pret = null;
  document.body.innerHTML = "";
  configurerPartages(undefined);
});

describe("Salon prêt : Salons", () => {
  it("gardé : « Retrouvez cette discussion dans Salons » (nouvel onglet), aucun lien de gestion affiché ; l'entrée n'a ni mot de passe", async () => {
    configurerPartages(memoryBackend());
    await montrer();
    expect(document.querySelector("[data-manage]")).toBeNull();
    // Point 18 (4 décembre) : plus de ligne des places ; heure de fin, temps restant et arrondi dits.
    expect(document.querySelector("[data-places]")).toBeNull();
    // SALON-ACCES-23 et 8 (6 décembre) : « demain » si besoin, arrondi dit sans jargon.
    expect(document.querySelector("[data-fin]")!.textContent).toMatch(/^La discussion s'efface (à|demain à) \d{1,2}\u202fh\u202f\d\d, dans .+ \(fin arrondie au quart d'heure inférieur\)\.$/u);
    // Point 17 : le lien, le mot de passe, puis le QR code (lien seul).
    const html = document.body.innerHTML;
    const [iLien, iMdp, iQr] = [html.indexOf(LIEN), html.indexOf(MDP), html.indexOf('aria-label="QR code du lien d\'invitation (sans le mot de passe)"')];
    expect(iLien).toBeGreaterThan(-1);
    expect(iLien < iMdp && iMdp < iQr).toBe(true);
    expect(document.body.textContent).not.toContain(GESTION);
    // 9 décembre (décision du propriétaire) : plus de bouton « Partager le lien », même là où le
    // navigateur sait partager.
    expect([...document.querySelectorAll("button")].map((x) => x.textContent!.trim())).not.toContain("Partager le lien");
    expect(document.querySelector(".partager")).toBeNull();
    const k = document.querySelector("[data-kept]")!;
    expect(k.textContent).toContain("Retrouvez-la dans Discussions");
    // 8 décembre : « tant que le salon est actif » ; plus de phrase « deux moyens différents » ;
    // la note du mot de passe en petit italique (classe commune des phrases d'information).
    expect(k.textContent!.replace(/\s+/g, " ")).toMatch(/ tant qu'elle est active\.$/u);
    expect(document.body.textContent).not.toContain("deux moyens différents");
    const note = document.querySelector("[data-mdp-note]")!;
    expect(note.textContent).toBe("À donner par un autre moyen que le lien.");
    expect(note.classList.contains("info-note")).toBe(true);
    // Entrée libre (D42-113) : plus d'encart « entrez maintenant… dès qu'un membre est en ligne ».
    expect(document.body.textContent).not.toContain("dès qu'un membre est en ligne");
    const a = k.querySelector<HTMLAnchorElement>("a[data-shares-link]")!;
    expect(a.getAttribute("href")).toBe("/rooms");
    expect(a.target).toBe("_blank");
    // Salons : seulement avec un compte (D42-73) ; plus de phrase « sans compte ».
    expect(document.querySelector("[data-kept-device]")).toBeNull();
    const [p] = await tousLesPartages();
    expect(p).toMatchObject({ sorte: "salon", gestion: GESTION, invitation: LIEN, origine: "local" });
    expect(JSON.stringify(p)).not.toContain(MDP);
  });

  it("stockage refusé : lien de gestion montré d'emblée, avec l'explication et l'avertissement", async () => {
    configurerPartages(null);
    await montrer();
    const m = document.querySelector("[data-manage]")!;
    expect(m.textContent).toContain(GESTION);
    expect(m.textContent).toContain(fr["salon.ready.manage.keep"]);
    expect(m.textContent).toContain(fr["salon.manage.warn"]);
  });
});
