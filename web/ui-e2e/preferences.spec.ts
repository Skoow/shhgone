// Préférences d'affichage (décisions du propriétaire du 6 décembre, campagne d'essais) :
// n° 17 (thème gardé sur l'appareil, appliqué avant le premier affichage, sur toutes les pages)
// et D42-108 (8 décembre : plus de lien de langue ni de choix gardé ; « /en/send », « /en/s »
// servies en anglais).
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

// WebKit signale comme exception de la page (« Fetch API cannot load … due to access control
// checks ») une requête encore en cours (GET /api/status, /api/payment) annulée par la navigation
// suivante, même attrapée par le site : on attend la fin des requêtes avant de quitter une page.
const calme = (page: Page) => page.waitForLoadState("networkidle");

test.describe("thème gardé (n° 17, TRANS-8)", () => {
  test.use({ locale: "fr-FR", colorScheme: "dark" });

  test("sans compte : le choix tient sur une page d'information, sur /s, au rechargement, sans éclair", async ({ page, shh }) => {
    // Interrupteur du pied de page, au même endroit sur ordinateur et téléphone (9 décembre).
    const basculer = async () => {
      await page.locator("footer[data-foot] [data-theme-toggle]").click();
    };
    // Page d'information : « Partages », écran de l'application, n'a plus de pied (12 décembre).
    await page.goto(shh.origin + "/contact");
    await basculer();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ "shh-theme": "light" });
    await calme(page);
    // Avant tout module (retenus ici) : le script bloquant du <head> a déjà posé le thème.
    const modules = (u: URL) => u.pathname.startsWith("/assets/") && u.pathname.endsWith(".js");
    await page.route(modules, (r) => r.abort());
    for (const p of ["/security", "/s", "/send", "/en/pricing"]) {
      await page.goto(shh.origin + p, { waitUntil: "commit" });
      await page.waitForSelector("head script[src*='prefs.js']", { state: "attached" });
      await expect(page.locator("html"), p).toHaveAttribute("data-theme", "light");
      await calme(page);
    }
    await page.unroute(modules);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await calme(page);
    // Retour au réglage de l'appareil : la clé est retirée ; plus de langue gardée (D42-108).
    await page.goto(shh.origin + "/contact");
    await basculer();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /./);
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({});
  });
});

// D42-108 (8 décembre, revient sur la décision n° 16) : plus de lien de langue ni de choix gardé ;
// un ancien choix gardé est effacé ; « /en/send » et « /en/s » restent servies en anglais.
test.describe("langue du navigateur (D42-108)", () => {
  test.use({ locale: "fr-FR" });

  test("ancien choix « en » gardé : effacé, la langue suit le navigateur ; aucun lien de langue", async ({ page, shh }) => {
    await page.goto(shh.origin + "/shares");
    await page.evaluate(() => localStorage.setItem("shh-lang", "en"));
    await calme(page);
    await page.goto(shh.origin + "/shares");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({});
    await expect(page.locator("[data-langue-lien]")).toHaveCount(0);
    await calme(page);
    // Version française d'une page bilingue : jamais renvoyée.
    await page.goto(shh.origin + "/privacy");
    await expect(page).toHaveURL(shh.origin + "/privacy");
    await calme(page);
  });

  test("/en/send et /en/s : servies, en anglais, « /en » retiré de l'adresse (ENVOI-8, OUV-13)", async ({ page, shh }) => {
    const r = await page.goto(shh.origin + "/en/send");
    expect(r?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveURL(shh.origin + "/send");
    await calme(page);
    const s = await page.goto(shh.origin + "/en/s");
    expect(s?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({});
  });
});
