// Même hauteur pour toutes les cartes de message et les fenêtres de confirmation (demande du
// propriétaire du 8 décembre) : le haut de la carte tombe à la même distance sous l'en-tête, quel
// que soit son contenu (lien invalide, page introuvable, salon terminé), et le haut d'une fenêtre
// de confirmation (« Se déconnecter ? ») au même endroit ; sur ordinateur et sur téléphone.
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test as base } from "./fixtures";
import { siteComptes } from "./comptes-site";
import { allerSansRecharger, inscrireVite } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "passkey par l'authentificateur virtuel de Chromium (CDP) ; largeurs posées par le test");

const haut = async (page: Page, sel: string): Promise<number> => {
  const l = page.locator(sel).first();
  await expect(l).toBeVisible({ timeout: 30_000 });
  // Fin de l'animation d'arrivée (translation) avant la mesure.
  await page.waitForTimeout(700);
  return Math.round((await l.boundingBox())!.y);
};

for (const [nom, largeur, hauteur, attendu] of [
  ["ordinateur", 1280, 800, 120],
  ["téléphone", 390, 844, 88],
] as const) {
  test(`cartes et fenêtres à la même hauteur (${nom})`, async ({ page, shh }) => {
    await page.setViewportSize({ width: largeur, height: hauteur });
    const hauts: Record<string, number> = {};
    await page.goto(shh.origin + "/s#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    hauts.invalide = await haut(page, ".carte-message");
    await page.goto(shh.origin + "/room#" + "A".repeat(43));
    hauts.salon = await haut(page, ".carte-message");
    await inscrireVite(page, shh.origin, false);
    await allerSansRecharger(page, "/account");
    await page.getByRole("button", { name: "Se déconnecter" }).last().click();
    hauts.fenetre = await haut(page, "dialog[open]");
    for (const [k, v] of Object.entries(hauts)) expect(Math.abs(v - attendu), `${k} : ${v}`).toBeLessThanOrEqual(2);
  });
}
