// Pied de page : le même, entier, sur l'accueil, les pages d'information et « Ce service est
// arrêté » ; aucune entrée Réglages, ni langue ni nettoyage ; en bas de l'écran sur une page courte.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { foot, footLink } from "./foot-helpers";

/** Aucune entrée « Réglages » (roue de l'en-tête, onglet, panneau) sur la page. */
async function noSettings(page: Page) {
  await expect(page.getByRole("button", { name: /^(Réglages|Settings)$/ })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: /^(Réglages|Settings)$/ })).toHaveCount(0);
  // En-tête : ni roue ni langue ; ses seuls boutons sont les menus de la barre du haut.
  await expect(page.getByRole("banner").getByRole("button", { name: /Réglages|Settings|Langue|Language|Français|English/ })).toHaveCount(0);
}

/** Pied présent, avec ses liens et « À propos » ; ni langue ni nettoyage automatique. */
async function fullFoot(page: Page) {
  const f = foot(page);
  await f.scrollIntoViewIfNeeded();
  await expect(f).toBeVisible();
  await expect(footLink(page, "Sécurité")).toBeVisible();
  await expect(footLink(page, "Conditions d'utilisation")).toBeVisible();
  await expect(f.getByRole("group", { name: /^(Langue|Language)$/ })).toHaveCount(0);
  // Seul interrupteur : le thème (9 décembre), jamais un réglage de nettoyage.
  await expect(f.getByRole("switch")).toHaveCount(1);
  await expect(f.getByRole("switch", { name: /^(Thème sombre|Dark theme)$/ })).toHaveCount(1);
  // Plus de « À propos » (pied B) : la phrase de la marque le dit déjà.
  await expect(f.getByText("À propos", { exact: true })).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
}

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR" });

  test("pied entier sur l'accueil, une page d'information et une ancienne adresse ; aucune entrée Réglages", async ({ page, shh }) => {
    for (const p of ["/", "/security", "/send"]) {
      await page.goto(shh.origin + p);
      await noSettings(page);
      await fullFoot(page);
    }
  });
});

test("page courte sur grand écran : le pied de page touche le bas de l'écran, sans bande vide dessous", async ({ page, shh }) => {
  // Page courte : « page introuvable ».
  await page.setViewportSize({ width: 2000, height: 1300 });
  await page.goto(shh.origin + "/page-inconnue");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1300);
  const f = foot(page);
  await expect(f).toBeVisible();
  const b = (await f.boundingBox())!;
  const bas = await page.evaluate(() => Math.max(innerHeight, document.documentElement.scrollHeight));
  expect(Math.abs(b.y + b.height - bas)).toBeLessThan(2);
});
