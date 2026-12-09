// Pages du compte sur téléphone (9 décembre) :
// - point C : le fond continu (.deux) touche le pied de page, sans bande du fond de nuit entre
//   les deux au défilement (avant : 8 px, presque noirs, marges négatives de 24 px contre 12 et
//   32 px de <main>) ;
// - point B : le formulaire commence à --haut-carte, comme les fenêtres et les cartes de message.
// Chromium et WebKit téléphone, thème sombre et clair. Captures test-results/captures/compte/.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR" });
test.skip(({ isMobile }) => !isMobile, "téléphone seulement");
const SHOTS = fileURLToPath(new URL("../test-results/captures/compte/", import.meta.url));

for (const theme of ["dark", "light"] as const) {
  test(`fond continu jusqu'au pied et formulaire à --haut-carte (${theme})`, async ({ page, shh, browserName }) => {
    mkdirSync(SHOTS, { recursive: true });
    await page.emulateMedia({ colorScheme: theme });
    for (const chemin of ["/account/sign-up", "/account/sign-in"]) {
      await page.goto(shh.origin + chemin);
      await expect(page.locator("[data-panneaux]")).toBeVisible();
      const m = await page.evaluate(() => {
        const sonde = document.createElement("div");
        sonde.style.cssText = "position:fixed;top:0;height:var(--haut-carte)";
        document.body.append(sonde);
        const attendu = sonde.getBoundingClientRect().height;
        sonde.remove();
        const fond = document.querySelector("[data-panneaux]")!.getBoundingClientRect();
        const pied = document.querySelector(".foot")!.getBoundingClientRect();
        const entete = document.querySelector(".top")!.getBoundingClientRect();
        const col = document.querySelector(".panneau .col")!.getBoundingClientRect();
        return { attendu, col: col.top, ecartBas: pied.top - fond.bottom, ecartHaut: fond.top - entete.bottom };
      });
      expect(m.ecartBas, `${chemin} : bande entre le fond et le pied ${JSON.stringify(m)}`).toBe(0);
      expect(m.ecartHaut, `${chemin} : bande entre l'en-tête et le fond`).toBeLessThanOrEqual(0);
      expect(Math.abs(m.col - m.attendu), `${chemin} : formulaire à ${m.col}, attendu ${m.attendu}`).toBeLessThanOrEqual(1);
      // Capture prise en cours de défilement, à la jonction du fond et du pied.
      await page.evaluate(() => scrollTo(0, document.querySelector(".foot")!.getBoundingClientRect().top + scrollY - innerHeight / 2));
      await page.screenshot({ path: `${SHOTS}defile${chemin.replace(/\W+/g, "-")}-${theme}-${browserName}.png` });
    }
  });
}
