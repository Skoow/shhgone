// Pages d'erreur : introuvable (vrai 404 du serveur), navigateur non pris en charge. Titre
// d'onglet, axe sans violation, captures (1440 et 390 de large).
import type { Page } from "@playwright/test";
import { axe, capture, expect, test } from "./fixtures";

test.use({ locale: "fr-FR" });

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  expect(await axe(page)).toEqual([]);
  await capture(page, `${name}-1440`);
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, `${name}-390`);
  await page.setViewportSize(vp);
}

test.describe("pages d'erreur", () => {
  test.skip(({ isMobile }) => isMobile, "une passe à 1440 puis 390 suffit (captures)");

  test("404 : statut réel du serveur, « Page introuvable », lien vers l'accueil", async ({ page, shh }) => {
    const res = await page.goto(shh.origin + "/nope");
    expect(res!.status()).toBe(404);
    expect((await page.goto(shh.origin + "/security"))!.status()).toBe(200);
    await page.goto(shh.origin + "/nope");
    await expect(page.getByRole("heading", { level: 1, name: "Page introuvable" })).toBeVisible();
    await expect(page).toHaveTitle("Page introuvable · Shhgone");
    await expect(page.getByRole("link", { name: "Retour à l'accueil" })).toBeVisible();
    await shot(page, "erreur-404");
  });
});

test.describe("navigateur sans crypto.subtle", () => {
  test.skip(({ isMobile }) => isMobile, "une passe suffit");
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Crypto.prototype, "subtle", { get: () => undefined, configurable: true }));
  });
  test("« non pris en charge » : titre et message", async ({ page, shh }) => {
    await page.goto(shh.origin + "/account");
    await expect(page.getByRole("heading", { level: 1, name: "Navigateur inadapté" })).toBeVisible();
    await expect(page).toHaveTitle("Navigateur non pris en charge · Shhgone");
    await shot(page, "erreur-navigateur");
  });
});
