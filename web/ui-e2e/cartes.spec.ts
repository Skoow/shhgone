// Cartes de message (demande du propriétaire du 4 décembre, point 24) : une seule mise en forme
// (ui/CarteMessage.svelte) ; titre court sur une ligne, une idée par paragraphe, boutons en
// bas, même largeur d'une carte à l'autre. Téléphone et ordinateur (projets Playwright).
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { capture, expect, test as base } from "./fixtures";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

const carte = (page: Page) => page.locator("[data-carte-message]");

/** Le titre tient sur une ligne : sa hauteur ne dépasse pas une ligne et demie. */
async function surUneLigne(page: Page): Promise<void> {
  const h = carte(page).getByRole("heading");
  const { haut, ligne } = await h.evaluate((el) => ({ haut: el.getBoundingClientRect().height, ligne: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(haut).toBeLessThan(ligne * 1.5);
}

test("salon, « Lien incomplet » : deux lignes courtes, titre sur une ligne, bouton en bas", async ({ page, shh }) => {
  await page.goto(shh.origin + "/room");
  const c = carte(page);
  await expect(c.getByRole("heading", { level: 1, name: "Lien incomplet", exact: true })).toBeVisible();
  await expect(c).toHaveAttribute("data-salon-message", "incomplet");
  await expect(c.locator("p")).toHaveText([
    "Ouvrez le lien d'invitation complet que l'on vous a envoyé.",
    "Déjà entré dans cette discussion\u202f? Rouvrez son lien d'invitation et redonnez le mot de passe\u202f: votre place est gardée sur ce navigateur.",
  ]);
  await surUneLigne(page);
  // Le bouton vient après le texte, dans la carte.
  const bas = await c.locator("p").last().boundingBox();
  const btn = await c.getByRole("button", { name: "Retour à l'accueil", exact: true }).boundingBox();
  expect(btn!.y).toBeGreaterThan(bas!.y + bas!.height);
  await capture(page, "carte-salon-incomplet");
});

test("même largeur : page introuvable, lien de partage incomplet, lien de salon incomplet", async ({ page, shh }) => {
  const largeurs: number[] = [];
  for (const chemin of ["/introuvable", `/s#${"A".repeat(42)}B`, "/room"]) {
    await page.goto(shh.origin + chemin);
    await expect(carte(page).getByRole("heading", { level: 1 })).toBeVisible();
    await surUneLigne(page);
    largeurs.push((await carte(page).boundingBox())!.width);
  }
  expect(new Set(largeurs.map((l) => Math.round(l))).size).toBe(1);
});
