// Plus de roue ni de panneau Réglages ; le pied de page est sur l'accueil, les pages
// d'information et chez le destinataire, plus sur les écrans de l'application (page d'envoi,
// partages, compte, salons : décision du propriétaire du 12 décembre), ordinateur et téléphone
// (plus de choix de langue ni de « Nettoyage automatique » : la langue suit le navigateur, chaque
// fichier a son balai). Pendant un envoi, les liens de l'en-tête sont désactivés (aucun clic ne
// quitte la page). Plus de Discussion parmi les actions d'un partage (11 et 12 décembre).
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { foot, footLink } from "./foot-helpers";
import { freshPage, sendShare } from "./open-helpers";
import { addFile, composerFits, readyHeading, sendButton, sleep } from "./send-helpers";

const SEG = /\/api\/shares\/segments\/\d+(\?from=\d+)?$/;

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
  await expect(footLink(page, "Conditions d'utilisation et de vente")).toBeVisible();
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

  test("pied de page sur l'accueil, une page d'info et un partage ouvert, pas sur la page d'envoi ; aucune entrée Réglages", async ({ page, shh, browser, isMobile }) => {
    test.setTimeout(120_000);
    await page.goto(shh.origin + "/");
    await noSettings(page);
    await fullFoot(page);

    // Page d'envoi : écran de l'application, sans pied (décision du propriétaire du 12 décembre).
    await page.goto(shh.origin + "/send");
    await expect(page.getByRole("heading", { name: "Votre partage" })).toBeVisible();
    await noSettings(page);
    await expect(foot(page)).toHaveCount(0);
    // Ordinateur : l'écran d'envoi tient entier dans l'écran.
    if (!isMobile) expect(await composerFits(page)).toBe(true);

    await page.goto(shh.origin + "/security");
    await fullFoot(page);
    await expect(page.getByRole("button", { name: /^(Réglages|Settings)$/ })).toHaveCount(0);

    const { ctx, page: sender } = await freshPage(browser);
    const s = await sendShare(sender, shh.origin + "/send", { text: "Le code de la porte est 4471." });
    await ctx.close();
    await page.goto(s.link);
    await noSettings(page);
    await fullFoot(page);
  });

  // Ancien test « langue et nettoyage automatique changés depuis le pied de page » : les deux
  // réglages sont retirés. La langue suit le
  // navigateur (i18n.spec.ts) ; le nettoyage se fait au balai (envoi.spec.ts).

  test("pendant un envoi : liens de l'en-tête désactivés avec leur raison, aucun clic ne quitte la page", async ({ page, shh, isMobile }) => {
    test.setTimeout(120_000);
    await page.goto(shh.origin + "/send");
    await addFile(page, "doc.bin", 6 * 1048576);
    // Segments retenus jusqu'à la fin des vérifications (et non 1,5 s chacun : sur une machine
    // lente, CI WebKit, l'envoi finissait avant la dernière vérification « toujours en cours »).
    let lacher = (): void => undefined;
    const retenu = new Promise<void>((ok) => (lacher = ok));
    await page.route(SEG, async (route) => {
      await retenu;
      await route.continue().catch(() => undefined);
    });
    await sendButton(page).click();
    await expect(page.getByRole("heading", { name: "Chiffrement et envoi" })).toBeVisible({ timeout: 30_000 });
    // Plus de pied sur la page d'envoi (12 décembre) : la raison est lue hors de lui.
    await expect(foot(page)).toHaveCount(0);
    const reason = page.locator("[data-foot-busy]");
    await expect(reason).toHaveText("Liens désactivés pendant l'envoi, pour ne rien interrompre.");
    await expect(reason).toHaveClass(/sr-only/);
    // Liens de l'en-tête (téléphone : le bouton du menu) : désactivés, décrits par la raison,
    // gardés au clavier ; un clic ne quitte pas la page.
    const bar = page.getByRole("banner");
    const logo = bar.getByRole("link", { name: "Shhgone, accueil" });
    const liens = isMobile ? [logo, page.locator("[data-menu-button]")] : [logo, bar.getByRole("link", { name: "Offres", exact: true })];
    for (const l of liens) {
      await expect(l).toHaveAttribute("aria-disabled", "true");
      await expect(l).toHaveAccessibleDescription(/désactivés pendant l'envoi/);
      await expect(l).not.toHaveAttribute("tabindex", "-1");
    }
    await expect(logo).toHaveAttribute("title", /désactivés pendant l'envoi/);
    for (const l of liens) await l.click({ force: true });
    expect(new URL(page.url()).pathname).toBe("/send");
    await expect(page.locator("[data-menu]").filter({ visible: true })).toHaveCount(0);
    // Toujours en cours d'envoi (aucun écran quitté).
    await expect(page.getByRole("heading", { name: "Chiffrement et envoi" })).toBeVisible();
    lacher();
    await expect(readyHeading(page)).toBeVisible({ timeout: 90_000 });
  });

  test("Discussion : plus dans « Créer sur place » ni dans la feuille « Ajouter » (11 et 12 décembre)", async ({ page, shh, isMobile }) => {
    await page.goto(shh.origin + "/send");
    if (isMobile) await page.getByRole("button", { name: /^Ajouter/ }).filter({ visible: true }).first().click();
    // Téléphone : la feuille « Ajouter » s'ouvre ; ordinateur : la rangée « Créer sur place ».
    const scope = isMobile ? page.getByRole("dialog", { name: "Ajouter" }) : page.getByRole("group", { name: "Créer sur place" });
    await expect(scope.getByRole("button", { name: /^Photo ou vidéo/ })).toBeVisible();
    await expect(scope.getByRole("button", { name: /^(Discussion|Salon)/ })).toHaveCount(0);
    await expect(page.locator("[data-add=room]")).toHaveCount(0);
  });

  test("ordinateur : plus de lumière au pointeur (contour lumineux gardé) ; « Créer sur place » en haut ; flèche sous le texte", async ({ page, shh, isMobile }) => {
    test.skip(isMobile, "ordinateur seulement (téléphone : feuille « Ajouter », inchangée)");
    // Le réceptacle n'est plus que sur la page d'envoi (carte de l'accueil, avec sa lumière
    // ambiante, retirée) : aucun projecteur au pointeur.
    await page.goto(shh.origin + "/send");
    await expect(page.locator(".vessel .spot, .vessel .spot-clip")).toHaveCount(0);
    await page.mouse.move(1000, 500);
    await expect(page.locator(".vessel.lit")).toHaveCount(0);

    await page.goto(shh.origin + "/send");
    const make = page.getByRole("group", { name: "Créer sur place" });
    await expect(make).toBeVisible();
    const zone = page.locator(".dropzone.empty");
    const [top, mk, dz] = [await page.locator(".list-col > .top").boundingBox(), await make.boundingBox(), await zone.boundingBox()];
    // Sous l'en-tête (titre et offre ; la jauge n'apparaît qu'avec un élément, 12 décembre), au-dessus de la zone de dépôt.
    expect(mk!.y).toBeGreaterThanOrEqual(top!.y + top!.height - 1);
    expect(mk!.y + mk!.height).toBeLessThanOrEqual(dz!.y + 1);
    // Libellés écrits à côté des icônes ; « Photo ou vidéo » est UN seul bouton.
    await expect(make.getByRole("button", { name: "Photo ou vidéo", exact: true })).toHaveCount(1);
    for (const b of await make.getByRole("button").all()) expect(await b.locator(":scope > span").last().evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(20);
    // Flèche SOUS « Déposez… » / « ou cliquez… », sans phrase de collage.
    const [tx, ic] = [await zone.locator(".dz-tx").boundingBox(), await zone.locator(".dz-ic").boundingBox()];
    expect(ic!.y).toBeGreaterThanOrEqual(tx!.y + tx!.height);
    await expect(zone).toHaveText(/^\s*Déposez des fichiers n'importe où sur la page\s*ou cliquez ici pour les choisir\s*$/);
    expect(await composerFits(page)).toBe(true);
  });
});

test("page courte sur grand écran : le pied de page touche le bas de l'écran, sans bande vide dessous", async ({ page, shh }) => {
  // Page courte : « page introuvable » (plus de pied sur « Partages », écran de l'application, 12 décembre).
  await page.setViewportSize({ width: 2000, height: 1300 });
  await page.goto(shh.origin + "/page-inconnue");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1300);
  const f = foot(page);
  await expect(f).toBeVisible();
  const b = (await f.boundingBox())!;
  const bas = await page.evaluate(() => Math.max(innerHeight, document.documentElement.scrollHeight));
  expect(Math.abs(b.y + b.height - bas)).toBeLessThan(2);
});
