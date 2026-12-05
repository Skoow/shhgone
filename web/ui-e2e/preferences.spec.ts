// Préférences d'affichage (décisions du propriétaire du 6 décembre, campagne d'essais) :
// n° 17 (thème gardé sur l'appareil, appliqué avant le premier affichage, sur toutes les pages)
// et n° 16 (lien « English / Français » partout, choix gardé pour toute la visite ; « /en/send »,
// « /en/s » servies en anglais).
import { expect, test } from "./fixtures";
import { foot } from "./foot-helpers";

test.describe("thème gardé (n° 17, TRANS-8)", () => {
  test.use({ locale: "fr-FR", colorScheme: "dark" });

  test("sans compte : le choix tient sur une page d'information, sur /s, au rechargement, sans éclair", async ({ page, shh }) => {
    await page.goto(shh.origin + "/shares");
    await page.locator("[data-theme-toggle]:visible").first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ "shh-theme": "light" });
    // Avant tout module : le script bloquant du <head> a déjà posé le thème.
    for (const p of ["/security", "/s", "/send", "/en/pricing"]) {
      await page.goto(shh.origin + p, { waitUntil: "commit" });
      await page.waitForSelector("head script[src*='prefs.js']", { state: "attached" });
      await expect(page.locator("html"), p).toHaveAttribute("data-theme", "light");
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await page.locator("html").getAttribute("data-theme")).toBe("light");
    // Retour au réglage de l'appareil : la clé est retirée.
    await page.goto(shh.origin + "/shares");
    await page.locator("[data-theme-toggle]:visible").first().click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
  });
});

test.describe("langue choisie (n° 16)", () => {
  test.use({ locale: "fr-FR" });

  test("le lien « English » du pied de page vaut pour toute la visite, application comprise ; seul « en » est gardé", async ({ page, shh }) => {
    await page.goto(shh.origin + "/security");
    await foot(page).locator("[data-langue-lien]").click();
    await expect(page).toHaveURL(shh.origin + "/en/security");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ "shh-lang": "en" });
    // Application (TRANS-10) : en anglais, même avec un navigateur français.
    await page.goto(shh.origin + "/shares");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // Version française d'une page bilingue : renvoyée vers sa version anglaise.
    await page.goto(shh.origin + "/privacy");
    await expect(page).toHaveURL(shh.origin + "/en/privacy");
    // Retour au français, sur place dans l'application.
    await page.goto(shh.origin + "/shares");
    await foot(page).locator("[data-langue-lien]").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ "shh-lang": "fr" });
  });

  test("/en/send et /en/s : servies, en anglais, « /en » retiré de l'adresse (ENVOI-8, OUV-13)", async ({ page, shh }) => {
    const r = await page.goto(shh.origin + "/en/send");
    expect(r?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveURL(shh.origin + "/send");
    const s = await page.goto(shh.origin + "/en/s");
    expect(s?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});
