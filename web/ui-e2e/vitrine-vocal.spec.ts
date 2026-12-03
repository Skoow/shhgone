// Vitrine du salon (/room/new sans session), aperçu du message vocal, à 320 et 402 px (audit
// responsive du 3 décembre) : la durée (« 12 s ») reste sur une ligne, l'onde garde une largeur
// lisible et ne déborde pas. Captures test-results/captures/vitrine-vocal-*.png.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "une fois, largeurs posées ici");

for (const [w, h] of [
  [320, 700],
  [402, 874],
] as const) {
  test(`aperçu vocal à ${w} px : durée sur une ligne, onde lisible`, async ({ page, shh }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(shh.origin + "/room/new");
    const vocal = page.locator("[data-vitrine] .vocal");
    await vocal.scrollIntoViewIfNeeded();
    await expect(vocal).toBeVisible();
    const m = await vocal.evaluate((v) => {
      const d = v.querySelector<HTMLElement>(".duree")!;
      const o = v.querySelector<HTMLElement>(".onde")!.getBoundingClientRect();
      const r = document.createRange();
      r.selectNodeContents(d);
      const lignes = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      return { lignes, onde: o.width, droite: v.getBoundingClientRect().right, bulle: v.closest(".bulle")!.getBoundingClientRect().right, texte: d.textContent };
    });
    expect(m.texte).toBe("12 s");
    expect(m.lignes).toBe(1);
    expect(m.onde).toBeGreaterThanOrEqual(48);
    expect(m.droite).toBeLessThanOrEqual(m.bulle + 0.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    mkdirSync(CAPTURES, { recursive: true });
    await vocal.screenshot({ path: `${CAPTURES}/vitrine-vocal-${w}.png` });
  });
}
