// « Mes capacités » (D42-82) contre le vrai serveur (site à compte, paiement activé) : toutes les
// limites de l'offre et les restes du jour lus au serveur (partages gratuits de la connexion,
// nouveaux salons du compte), Go restants estimés sur l'appareil ; Gratuit puis Pro (accès offert) ;
// captures à 390 et 1280 px.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, test as base } from "./fixtures";
import { siteComptes } from "./comptes-site";
import { allerSansRecharger, inscrireVite } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "passkey par l'authentificateur virtuel de Chromium (CDP) ; largeurs posées par le test");

const SHOTS = fileURLToPath(new URL("../test-results/captures/capacites/", import.meta.url));
const val = (page: Page, id: string) => page.locator(`[data-cap="${id}"] [data-cap-val]`);
const reste = (page: Page, id: string) => page.locator(`[data-cap="${id}"] [data-cap-reste]`);

async function captures(page: Page, nom: string): Promise<void> {
  const sec = page.locator('section[aria-labelledby="sec-capacites"]');
  for (const largeur of [390, 1280]) {
    await page.setViewportSize({ width: largeur, height: 900 });
    await sec.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    // Aucun débordement horizontal à cette largeur.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Fenêtre aussi haute que la page, puis découpe sur la section : l'en-tête et la barre du bas
    // (fixes) restent aux bords de la page et ne se posent pas sur la capture.
    await page.setViewportSize({ width: largeur, height: await page.evaluate(() => document.documentElement.scrollHeight) });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(300);
    const b = await sec.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    await page.screenshot({ path: `${SHOTS}capacites-${nom}-${largeur}.png`, clip: b });
  }
}

test("Gratuit : limites, partages et salons du jour restants lus au serveur ; captures", async ({ page, shh }) => {
  await inscrireVite(page, shh.origin, false);
  const jour: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/shares/day-left" && jour.push(JSON.stringify(r.headers()))));
  await allerSansRecharger(page, "/account");
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "free");
  await expect(reste(page, "partages")).toHaveText(/^Encore 3\saujourd'hui depuis cette connexion\s; de nouveau à \d{1,2}\sh\s\d\d\.$/u);
  await expect(reste(page, "salons-jour")).toHaveText(/^Encore 1\saujourd'hui pour ce compte/u);
  await expect(val(page, "taille")).toHaveText(/^2\sGo$/u);
  await expect(val(page, "ouvertures")).toHaveText("5");
  await expect(val(page, "places")).toHaveText("4");
  await expect(val(page, "appels")).toHaveText(/^2\smin par appel$/u);
  await expect(page.locator('[data-cap="go"]')).toHaveCount(0);
  // Reste du jour demandé sans session (aucun lien entre le compte et cette lecture).
  expect(jour.length).toBeGreaterThan(0);
  for (const h of jour) expect(h.toLowerCase()).not.toContain("x-shh-session");
  expect(await axe(page)).toEqual([]);
  await captures(page, "gratuit");
});

test("Pro (accès offert) : Go par mois et reste estimé sur l'appareil, limites Pro ; captures", async ({ page, shh }) => {
  await passOffert(page, shh, 3072, 365);
  await inscrireVite(page, shh.origin, false);
  const statut: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/payment/status" && statut.push(r.method())));
  await allerSansRecharger(page, "/account");
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "pro");
  await expect(val(page, "go")).toHaveText(/^300\sGo par mois$/u);
  await expect(reste(page, "go")).toHaveText(/^Il vous reste 300\sGo ce mois-ci \(jusqu'au \d{1,2} \S+ \d{4}\)\.$/u);
  await expect(val(page, "taille")).toHaveText(/^20\sGo$/u);
  await expect(val(page, "duree")).toHaveText(/^7\sjours$/u);
  await expect(val(page, "ouvertures")).toHaveText("20");
  await expect(val(page, "appels")).toHaveText("Sans limite");
  await expect(val(page, "renouveler")).toHaveText("Inclus");
  await expect(page.locator("[data-cap-go-note]")).toContainText("relierait votre offre à votre compte");
  expect(statut).toEqual([]); // jamais d'état du pass demandé depuis la page Compte
  expect(await axe(page)).toEqual([]);
  await captures(page, "pro");
});
