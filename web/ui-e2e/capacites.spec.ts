// « Mes capacités » (D42-82, simplifiées par D42-87 et D42-89, décisions du 3 décembre) contre le
// vrai serveur (site à compte, paiement activé) : deux cadrans qui montrent ce qui RESTE
// (partages du jour de la connexion en Gratuit, lus sans session ; Go du mois en Pro, estimés sur
// l'appareil ; salons ouverts, lus dans GET /api/account), les limites fixes en pastilles et
// plus de comparatif des offres (5 décembre) ; plus aucun compteur retiré (données du jour,
// nouveaux salons par jour ou par mois). Aussi le petit cadran de la page d'envoi et celui de la
// page Salons. Captures à 390 px de large : test-results/captures/capacites/.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { axe, captureOf, expect, test as base } from "./fixtures";
import { siteComptes } from "./comptes-site";
import { allerSansRecharger, confirmerSalons, inscrireVite } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 390, height: 844 } });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "passkey par l'authentificateur virtuel de Chromium (CDP) ; largeur de téléphone posée par le test");

const SHOTS = fileURLToPath(new URL("../test-results/captures/capacites/", import.meta.url));
const val = (page: Page, id: string) => page.locator(`[data-cap="${id}"] [data-cap-val]`);
const cadran = (page: Page, id: string) => page.locator(`[data-capacites] [data-cadran="${id}"]`);
const centre = (page: Page, id: string) => cadran(page, id).locator("[data-cadran-reste]");
const meter = (page: Page, id: string) => cadran(page, id).getByRole("meter");

/** Capture d'un bloc à 390 px, sans débordement horizontal. */
async function capture(l: Locator, nom: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  expect(await l.page().evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await l.scrollIntoViewIfNeeded();
  await l.page().waitForTimeout(300);
  await captureOf(l, { path: `${SHOTS}${nom}-390.png` });
}

test("Gratuit : un cadran (Go du jour, D42-104), pastilles, comparatif replié ; page d'envoi et page Salons ; captures", async ({ page, shh }) => {
  await inscrireVite(page, shh.origin, false);
  const jour: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/shares/day-left" && jour.push(JSON.stringify(r.headers()))));
  await allerSansRecharger(page, "/account");
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "free");
  await expect(page.locator("[data-capacites] [data-cadran]")).toHaveCount(1); // plus de cadran des salons (D42-109)
  // Plafond réel du jour dit par le serveur (campagne d'essais du 6 décembre, ENVOI-1, COMPTE-4) :
  // le serveur d'essai a 4 Gio de stockage (e2e/server.ts), sa part équitable est 4 Gio / 8 =
  // 0,5 Go, plus bas que les 4 Go de l'offre ; rien n'a été envoyé : « 0 Go utilisés sur 0,5 Go ».
  await expect(centre(page, "partages")).toHaveText("0,5");
  await expect(meter(page, "partages")).toHaveAttribute("aria-valuenow", "0.5");
  await expect(meter(page, "partages")).toHaveAttribute("aria-valuemax", "0.5");
  await expect(cadran(page, "partages").locator(".det").first()).toHaveText(/^0\sGo utilisés sur 0,5\sGo$/u);
  // Plus de pastille « Ouvertures » (identiques dans toutes les offres, retirée le 5 décembre) ;
  // pastille « Salons » : 1 salon créé par jour (D42-109).
  await expect(page.locator("[data-cap]")).toHaveCount(5);
  await expect(val(page, "salons")).toHaveText("1 salon créé par jour");
  await expect(val(page, "ouvertures")).toHaveCount(0);
  await expect(val(page, "taille")).toHaveText(/^2\sGo$/u);
  await expect(val(page, "duree")).toHaveText(/^24\sh$/u);
  // OFFRES-20 (campagne d'essais du 6 décembre) : 20 places par salon pour toutes les offres (SALONS).
  await expect(val(page, "places")).toHaveText("20");
  await expect(val(page, "appels")).toHaveText(/^2\smin par salon, partagées, puis 30\smin d'attente après leur fin$/u);
  const sec = page.locator('section[aria-labelledby="sec-capacites"]');
  await expect(sec).not.toContainText(/Données du jour|salons du mois|nouveaux salons/iu);
  await expect(page.locator("[data-cap-cmp]")).toHaveCount(0); // plus de comparatif (5 décembre)
  // Reste du jour demandé sans session (aucun lien entre le compte et cette lecture).
  expect(jour.length).toBeGreaterThan(0);
  for (const h of jour) expect(h.toLowerCase()).not.toContain("x-shh-session");
  expect(await axe(page)).toEqual([]);
  await capture(sec, "capacites-gratuit");

  // Page d'envoi : petit cadran dans le cadre « Votre offre ».
  await allerSansRecharger(page, "/send");
  const offre = page.locator("[data-current-offer]").filter({ visible: true });
  const mEnvoi = offre.locator("[data-envoi-cadran=partages]").getByRole("meter");
  await expect(mEnvoi).toHaveAttribute("aria-valuenow", "0.5");
  await expect(mEnvoi).toHaveAttribute("aria-valuetext", /^Go du jour\s:\sencore 0,5\sGo sur 0,5\sGo\. De nouveau\sà /u);
  await expect(offre.locator(".lim")).toHaveText("2 Go · 24 h · 10 ouvertures");
  expect(await axe(page)).toEqual([]);
  await capture(offre, "envoi-cadran");

  // Page Salons, « Nouveau salon » : plus de cadran « Salon disponible » (D42-109) ; le refus du
  // 2e salon du jour est dit seulement s'il arrive (Nouveau.test.ts).
  await allerSansRecharger(page, "/rooms");
  await confirmerSalons(page);
  await page.getByRole("button", { name: "Nouveau salon", exact: true }).click();
  await expect(page.locator("[data-salons-cadran]")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Salon disponible");
  expect(await axe(page)).toEqual([]);
});

test("Pro (accès offert) : cadran des Go estimés sur l'appareil, limites Pro ; capture", async ({ page, shh }) => {
  await passOffert(page, shh, 30720, 365); // 300 Go (jetons de 10 Mo, D42-97)
  await inscrireVite(page, shh.origin, false);
  const statut: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/payment/status" && statut.push(r.method())));
  await allerSansRecharger(page, "/account");
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "pro");
  await expect(page.locator("[data-capacites] [data-cadran]")).toHaveCount(1);
  await expect(centre(page, "go")).toHaveText("300");
  await expect(meter(page, "go")).toHaveAttribute("aria-valuemax", "300");
  await expect(meter(page, "go")).toHaveAttribute("aria-valuetext", /^Go ce mois-ci\s:\sencore 300\sGo sur 300\sGo\. Rechargé le /u);
  await expect(val(page, "salons")).toHaveText("Illimité");
  await expect(val(page, "taille")).toHaveText(/^20\sGo$/u);
  await expect(val(page, "duree")).toHaveText(/^7\sjours$/u);
  await expect(val(page, "ouvertures")).toHaveCount(0);
  // OFFRES-20 (campagne d'essais du 6 décembre) : 20 places par salon pour toutes les offres (SALONS).
  await expect(val(page, "places")).toHaveText("20");
  await expect(val(page, "appels")).toHaveText(/^Sans limite de durée, dans 20\ssalons par jour$/u); // campagne d'essais n° 30
  await expect(page.locator("[data-cap-go-note]")).toHaveText("Go restants estimés sur cet appareil.");
  expect(statut).toEqual([]); // jamais d'état du pass demandé depuis la page Compte
  expect(await axe(page)).toEqual([]);
  await capture(page.locator('section[aria-labelledby="sec-capacites"]'), "capacites-pro");
});
