// Lot 2 de l'audit de design (Offres) : captures PC (1440) et téléphone (390) de
// la page Offres (paiement fermé, puis activé sans prestataire avec Plus choisi), dans
// test-results/captures/lot2-<LOT2_TAG>/ (« avant » ou « apres »). Pleine page en mouvement réduit
// (les révélations au défilement ne cachent alors rien), et le premier écran tel quel.
import { fileURLToPath } from "node:url";
import { expect, test } from "./fixtures";

const TAG = process.env.LOT2_TAG ?? "apres";
const SHOTS = fileURLToPath(new URL(`../test-results/captures/lot2-${TAG}/`, import.meta.url));
const w = (isMobile: boolean) => (isMobile ? "tel" : "pc");

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });
// Captures seulement (Chromium) : la capture d'un élément par WebKit injecte une feuille de style
// que la CSP refuse (erreur de page comptée par fixtures.ts) ; les vérifications sont dans
// home.spec.ts, pages.spec.ts et paiement.spec.ts, sur les quatre navigateurs.
test.skip(({ browserName }) => browserName !== "chromium", "captures Chromium");

test("captures : offres, paiement fermé", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/pricing");
  await expect(page.locator("[data-pay]")).toHaveText("Bientôt");
  await page.screenshot({ path: `${SHOTS}${w(isMobile)}-offres-haut.png` });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.screenshot({ path: `${SHOTS}${w(isMobile)}-offres.png`, fullPage: true });
});

// D42-52 : paiement activé, mais aucun prestataire : « Bientôt », aucune vente.
test.describe("paiement activé, sans prestataire", () => {
  test.use({ shhServer: { paiement: true } });
  test("captures : offres, Plus choisi", async ({ page, shh, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shh.origin + "/pricing");
    const co = page.locator("[data-checkout]");
    await co.locator('[data-tier="plus"] .big').click();
    await expect(co.locator("[data-summary]")).toBeVisible();
    await expect(co.locator("[data-pay]")).toHaveText("Bientôt");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.screenshot({ path: `${SHOTS}${w(isMobile)}-offres-plus.png`, fullPage: true });
  });
});
