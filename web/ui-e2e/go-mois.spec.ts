// D42-81 : offres payantes comptées en Go par mois (1 jeton = 1 Go), contre le vrai serveur
// (SHH_PAIEMENT=1, accès offert Pro inscrit avec un nombre de Go choisi) : « Ce partage utilisera
// {x} Go sur vos {n} Go restants » dans les options ; refus du serveur quand il n'en reste plus
// (« Il vous reste 0 Go ce mois-ci ; ce partage en fait 1… ») ; jauge de la page Compte, lue sur
// l'appareil sans requête. Captures à 402 px.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, test as base } from "./fixtures";
import { siteComptes } from "./comptes-site";
import { allerSansRecharger, inscrireVite } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";
import { addFile, readyHeading, sendButton } from "./send-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 402, height: 874 } });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || !isMobile, "passkey par l'authentificateur virtuel de Chromium (CDP) ; captures téléphone");

const SHOTS = fileURLToPath(new URL("../test-results/captures/go-mois/", import.meta.url));

/** Feuille « Options » du téléphone : ligne des Go du partage. */
async function ligneGo(page: Page) {
  await page.getByRole("button", { name: /^Options · / }).click();
  return page.getByRole("dialog", { name: "Options" }).locator("[data-go-utilise]");
}

test("Go restants : ligne des options, partage payé en Go, puis refus quand il n'en reste plus ; captures", async ({ page, shh }) => {
  await passOffert(page, shh, 1, 365); // remise à neuf dans 30 jours, avant la fin de l'offre
  await page.goto(shh.origin + "/send");
  await addFile(page, "a.bin", 50_000);
  let go = await ligneGo(page);
  await expect(go).toHaveText("Ce partage utilisera 1 Go sur vos 1 Go restants.");
  await expect(go).not.toHaveClass(/over/);
  await go.scrollIntoViewIfNeeded();
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}options-go-402.png` });
  await page.keyboard.press("Escape");
  await sendButton(page).click();
  await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });

  // Plus aucun Go : la ligne le dit en couleur d'alerte, le serveur refuse l'émission, le message
  // donne le reste, la taille du partage et le jour de remise à neuf.
  await page.goto(shh.origin + "/send");
  await addFile(page, "b.bin", 50_000);
  go = await ligneGo(page);
  await expect(go).toHaveText("Ce partage utilisera 1 Go sur vos 0 Go restants.");
  await expect(go).toHaveClass(/over/);
  await go.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}options-go-0-402.png` });
  await page.keyboard.press("Escape");
  await sendButton(page).click();
  const alerte = page.locator(".err-msg[role=alert]");
  await expect(alerte).toHaveText(/^Il vous reste 0 Go ce mois-ci ; ce partage en fait 1\. Réessayez le \d{1,2} \S+ ou réduisez la taille\.$/u, { timeout: 60_000 });
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}refus-go-402.png` });
});

test("page Compte : jauge « Il vous reste {n} Go ce mois-ci (jusqu'au …) », sans requête de l'état du pass ; capture", async ({ page, shh }) => {
  await passOffert(page, shh, 300);
  await inscrireVite(page, shh.origin, true);
  const statut: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/payment/status" && statut.push(r.method())));
  await allerSansRecharger(page, "/account");
  const carte = page.locator("[data-carte-compte]");
  await expect(carte.locator("[data-go-restants]")).toHaveText(/^Il vous reste 300 Go ce mois-ci \(jusqu'au \d{1,2} \S+ \d{4}\)\.$/u);
  await expect(carte.locator("[data-votre-offre]")).toContainText("300 Go par mois");
  expect(statut).toEqual([]); // jamais de POST /status depuis la page Compte (pass non rapproché du compte)
  expect(await axe(page)).toEqual([]);
  await carte.locator("[data-votre-offre]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}compte-jauge-402.png` });
});
