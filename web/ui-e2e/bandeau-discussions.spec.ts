// Écran Discussions (fixe, plein écran) : les bandeaux de l'application (nouvel appareil,
// entretien) y restent visibles, la liste et la conversation commencent dessous.
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { capture, expect, test as base } from "./fixtures";
import { allerSansRecharger, creerSalonInvitez, inscrireVite, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(240_000);
test.skip(({ browserName }) => browserName !== "chromium", "passkey virtuelle : Chromium seulement");

/** Le bandeau est au premier plan sur toute sa hauteur, et `ecran` commence dessous. */
async function dessous(page: Page, bandeau: string, ecran: string): Promise<void> {
  await expect(page.locator(bandeau)).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() =>
      page.evaluate(
        ([b, e]) => {
          const el = document.querySelector(b!)!;
          const r = el.getBoundingClientRect();
          const devant = [r.top + 2, r.bottom - 2].every((y) => el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
          const s = document.querySelector(e!)!.getBoundingClientRect();
          return { devant, haut: s.top >= r.bottom - 1, bas: Math.round(s.bottom) <= innerHeight };
        },
        [bandeau, ecran],
      ),
    )
    .toEqual({ devant: true, haut: true, bas: true });
}

test("bandeau « nouvel appareil » visible sur la liste et dans une conversation", async ({ page, shh, browser }, info) => {
  const cle = await inscrireVite(page, shh.origin, info.project.use.isMobile === true);
  await quitterCompteCree(page);

  const p2 = await (await browser.newContext({ ...info.project.use, locale: "fr-FR" })).newPage();
  try {
    await p2.goto(shh.origin + "/account/sign-in");
    await p2.getByRole("link", { name: "J'ai ma clé de récupération" }).click();
    await p2.getByRole("textbox", { name: "Clé de récupération", exact: true }).fill(cle);
    await p2.getByRole("button", { name: "Ouvrir", exact: true }).click();
    await expect(p2.getByRole("heading", { name: "En attente d'accord" })).toBeVisible({ timeout: 30_000 });

    await allerSansRecharger(page, "/rooms");
    await dessous(page, "[data-demande-appareil-app]", ".colonne");
    await capture(page, "bandeau-liste");
    await allerSansRecharger(page, "/room/new");
    await creerSalonInvitez(page);
    await dessous(page, "[data-demande-appareil-app]", "section.salon, .salon");
    await capture(page, "bandeau-conversation");
    // Le bandeau mène à la demande.
    await page.locator("[data-demande-appareil-app]").getByRole("button").click();
    await expect(page.locator("[data-demande-appareil]")).toBeVisible();
  } finally {
    await p2.context().close();
  }
});

test("entretien annoncé : bandeau visible sur la liste des discussions sans compte", async ({ page, shh }) => {
  const debut = Math.floor(Date.now() / 1000) + 3600;
  await page.route("**/api/status", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...((await r.json()) as object), maintenance: { debut, duree_min: 10, retour: debut + 600, imminente: false } } });
  });
  await page.goto(shh.origin + "/rooms");
  await expect(page.locator("[data-maintenance-banner]")).toBeVisible();
  // Téléphone sans compte : page ordinaire, le bandeau y est déjà à sa place.
  if (page.viewportSize()!.width >= 900) await dessous(page, "[data-maintenance-banner]", ".colonne");
  await capture(page, "bandeau-entretien");
});
