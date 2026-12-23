// D42-81, D42-85 : offres payantes comptées en Go par mois (1 jeton = 10 Mo envoyés depuis
// D42-97, 10 240 = 100 Go), contre le vrai serveur (SHH_PAIEMENT=1, accès offert Pro inscrit avec un nombre de
// jetons choisi) : « Ce partage utilisera {x} Go sur vos {n} Go restants » dans les options ;
// refus du serveur quand il n'en reste plus (« Il vous reste 0 Go ce mois-ci ; ce partage en
// fait 0,01… ») ; jauge de la page Compte, lue sur l'appareil sans requête. Captures à 402 px.
// Feuille « Options » Pro (7 durées) : jamais plus large que l'écran, à 320 et 390 px.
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
  await expect(go).toHaveText("Ce partage utilisera 0,01 Go sur vos 0,01 Go restants (estimés sur cet appareil ; l'offre peut servir ailleurs).");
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
  await expect(go).toHaveText("Ce partage utilisera 0,01 Go sur vos 0 Go restants (estimés sur cet appareil ; l'offre peut servir ailleurs).");
  await expect(go).toHaveClass(/over/);
  await go.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}options-go-0-402.png` });
  await page.keyboard.press("Escape");
  await sendButton(page).click();
  const alerte = page.locator(".err-msg[role=alert]");
  await expect(alerte).toHaveText(/^Il vous reste 0 Go ce mois-ci ; ce partage en fait 0,01\. Réessayez le \d{1,2} \S+ ou réduisez la taille\.$/u, { timeout: 60_000 });
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}refus-go-402.png` });
});

test("page Compte : jauge « Il vous reste {n} Go ce mois-ci (jusqu'au …) », sans requête de l'état du pass ; capture", async ({ page, shh }) => {
  await passOffert(page, shh, 30720); // 300 Go (jetons de 10 Mo, D42-97)
  await inscrireVite(page, shh.origin, true);
  const statut: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/payment/status" && statut.push(r.method())));
  await allerSansRecharger(page, "/account");
  const carte = page.locator("[data-carte-compte]");
  // Téléphone : la liste des sections d'abord (12 décembre) ; la carte est dans « Mes capacités ».
  if (!(await carte.isVisible())) await page.locator('[data-onglet="sec-capacites"]').click();
  await expect(carte.locator("[data-go-restants]")).toHaveText(/^Il vous reste 300 Go ce mois-ci \(jusqu'au \d{1,2} \S+ \d{4}\)\.$/u);
  // « 300 Go par mois » : dit une fois, dans les pastilles et la comparaison (4 décembre).
  expect(statut).toEqual([]); // jamais de POST /status depuis la page Compte (pass non rapproché du compte)
  expect(await axe(page)).toEqual([]);
  await expect(carte.locator("[data-go-restants]")).toBeVisible();
  await carte.locator("[data-votre-offre]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}compte-jauge-402.png` });
});

// Correctif du 3 décembre : les 7 durées Pro tiennent dans la feuille « Options » sur téléphone
// étroit (deux rangées égales) : rien ne dépasse de l'écran ni de la feuille ; captures.
for (const largeur of [320, 390]) {
  test(`Options Pro : 7 durées sans débordement à ${largeur} px ; capture`, async ({ page, shh }) => {
    await page.setViewportSize({ width: largeur, height: 844 });
    await passOffert(page, shh);
    await page.goto(shh.origin + "/send");
    await addFile(page, "a.bin", 50_000);
    await page.getByRole("button", { name: /^Options · / }).click();
    const feuille = page.getByRole("dialog", { name: "Options" });
    // Formule Pro choisie (étiquette cliquée : le bouton radio est masqué).
    await feuille.getByRole("radiogroup", { name: "Offre utilisée pour ce partage" }).locator("label", { hasText: "Pro" }).click();
    const durees = feuille.getByRole("radiogroup", { name: "Durée" });
    await expect(durees.getByRole("radio")).toHaveCount(7);
    const bords = await durees.getByRole("radio").evaluateAll((l) => l.map((e) => (e.closest("label") ?? e).getBoundingClientRect().right));
    for (const d of bords) expect(d).toBeLessThanOrEqual(largeur);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const f = await feuille.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    expect(f.sw).toBeLessThanOrEqual(f.cw);
    await durees.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}options-pro-durees-${largeur}.png` });
  });
}
