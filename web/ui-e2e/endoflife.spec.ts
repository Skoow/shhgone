// Fin de vie chez le destinataire (UI §9.8 pied, §9.10 ; benchmark M10, S4, M6) et
// gestion minimale par l'expéditeur (UI §9.6), sur le vrai serveur.
import { NotFoundError, fetchMeta } from "../src/index";
import { axe, capture, expect, test } from "./fixtures";
import { freshPage, noteRow, sendShare, settle, unlock } from "./open-helpers";

const TEXT = "Repère de fin de vie 5e1b : le code est 8812.";
test.use({ locale: "fr-FR" });

async function opened(browser: import("@playwright/test").Browser, origin: string, opens = 3) {
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, origin + "/", { text: TEXT, opens });
  await s.ctx.close();
  return sent;
}

test("Détruire (dernière ouverture permise) : pied séparé par un filet, confirmation, reçu après la réponse seulement, capsule en pointillés ; captures", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 1);
  await page.goto(sent.link);
  await unlock(page, sent.password);

  // M10 : dernier groupe du contenu, précédé d'un filet, style secondaire, libellé exact.
  const eol = page.locator("[data-eol]");
  expect(await eol.evaluate((e) => e === e.parentElement?.lastElementChild)).toBe(true);
  expect(await eol.evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe("solid");
  const destroy = page.getByRole("button", { name: "Supprimer ce partage", exact: true });
  await expect(destroy).toHaveClass(/ghost/);
  // Texte exact (D42-22 : retour possible jusqu'à l'échéance, plus de suppression au départ).
  await expect(page.getByText("Personne d'autre ne pourra ouvrir ce partage. Vous pouvez y revenir depuis ce navigateur jusqu'à son échéance, puis il sera effacé du serveur. Vous pouvez aussi le supprimer maintenant.")).toBeVisible();
  // Dit aussi en haut de la page.
  await expect(page.locator("[data-last-top]")).toHaveText("Dernière ouverture\u202f: personne d'autre ne pourra l'ouvrir. Vous pouvez y revenir depuis ce navigateur jusqu'à l'échéance.");

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/shares/destroy", async (r) => {
    await held;
    await r.continue();
  });
  await destroy.click();
  await expect(page.getByText("Supprimer ce partage pour tout le monde ? C'est immédiat et définitif.")).toBeVisible();
  await settle(page);
  await capture(page, "destroy-confirm");
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await page.waitForTimeout(800);
  await expect(page.locator("[data-receipt]")).toHaveCount(0); // rien avant la réponse
  await expect(noteRow(page)).toBeVisible();
  release();

  await expect(page.getByRole("heading", { name: "Supprimé" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Ce partage a été supprimé\. Il a été effacé du serveur\./)).toBeVisible();
  const receipt = page.locator("[data-receipt]");
  await expect(receipt).toContainText("Effacé du serveur : le contenu chiffré et son entrée.");
  await expect(receipt).toContainText("Pas concerné : ce qui a été enregistré sur un appareil.");
  expect(await receipt.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/JetBrains Mono/);
  await expect(page.locator("[data-capsule]")).toHaveAttribute("data-state", "destroyed");
  expect(await page.content()).not.toContain("5e1b");
  await expect(page.getByText(/il n'existe plus nulle part/i)).toHaveCount(0);
  await expect(fetchMeta(sent.link, shh.origin)).rejects.toBeInstanceOf(NotFoundError);
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await capture(page, "destroyed");
});

test("429 pendant Détruire : « Trop de demandes, réessayez dans un instant », rien d'effacé ; puis Détruire réussit (ruling 7)", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 1);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  let limited = true;
  await page.route("**/api/shares/destroy", async (r) => {
    if (!limited) return r.continue();
    await r.fulfill({ status: 429, contentType: "application/json", headers: { "Retry-After": "1" }, body: '{"error":"limit","retry_after_s":1}' });
  });
  await page.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Trop de demandes, réessayez dans un instant." })).toBeVisible({ timeout: 20_000 });
  await expect(noteRow(page)).toBeVisible();
  await expect(page.locator("[data-receipt]")).toHaveCount(0);
  limited = false;
  await page.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Supprimé" })).toBeVisible({ timeout: 20_000 });
});

test("maxOpens = 1 (draining) : Détruire fonctionne quand même", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 1);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  await page.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Supprimé" })).toBeVisible({ timeout: 20_000 });
  await expect(fetchMeta(sent.link, shh.origin)).rejects.toBeInstanceOf(NotFoundError);
});

test("Signaler : bouton visible sous le contenu, dix catégories, « Autre » par défaut ; une voix par ouverture : 1 sur 3 ouvertures ne supprime pas, la 2ᵉ voix (moitié arrondie au-dessus) supprime ; capture", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 3);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/shares/destroy") bodies.push(r.postData() ?? "");
  });
  // « Signaler ce partage » visible sous le contenu (et toujours dans le pied).
  const visible = page.locator("[data-report-visible]");
  await expect(visible).toBeVisible();
  await visible.click();
  const sheet = page.getByRole("dialog", { name: "Signaler ce contenu" });
  await expect(sheet).toBeVisible();
  // Dix catégories en boutons radio, aucun champ libre ; « Autre » choisi d'avance.
  expect(await sheet.getByRole("radio").count()).toBe(10);
  expect(await sheet.locator("textarea, select, input:not([type=radio])").count()).toBe(0);
  await expect(sheet.getByRole("radio", { name: /^Autre/ })).toBeChecked();
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await capture(page, "report-sheet");
  await sheet.getByRole("radio", { name: /^Arnaque/ }).check();
  await sheet.getByRole("button", { name: "Continuer" }).click();
  await expect(sheet.getByText(/PHAROS/)).toBeVisible();
  await expect(sheet.getByText(/la moitié des ouvertures permises/)).toBeVisible();
  await sheet.getByRole("button", { name: "Signaler", exact: true }).click();
  // Une voix sur deux nécessaires (3 ouvertures permises) : compté, la lecture continue.
  await expect(page.locator("[data-reported]")).toBeVisible({ timeout: 20_000 });
  await expect(visible).toHaveCount(0);
  await expect(page.locator("[data-eol]")).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(Object.keys(JSON.parse(bodies[0]!))).toEqual(["proof", "reason", "categorie", "grant"]);
  expect(JSON.parse(bodies[0]!)).toMatchObject({ reason: "report", categorie: 8 });
  expect((await fetchMeta(sent.link, shh.origin)).opensLeft).toBe(2); // une seule ouverture prise
  // Une seconde personne ouvre et signale : 2 voix, la moitié de 3 arrondie au-dessus → supprimé.
  // D42-43 : une voix par connexion. La seconde personne vient d'ailleurs : sur la boucle locale,
  // le serveur croit X-Shh-Client-IP comme s'il venait de Caddy.
  const b = await freshPage(browser);
  await b.ctx.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.23" });
  await b.page.goto(sent.link);
  await unlock(b.page, sent.password);
  await b.page.locator("[data-report-visible]").click();
  const sheet2 = b.page.getByRole("dialog", { name: "Signaler ce contenu" });
  await sheet2.getByRole("button", { name: "Continuer" }).click();
  await sheet2.getByRole("button", { name: "Signaler", exact: true }).click();
  await expect(b.page.getByRole("heading", { name: "Supprimé" })).toBeVisible({ timeout: 20_000 });
  await b.ctx.close();
  await expect(fetchMeta(sent.link, shh.origin)).rejects.toBeInstanceOf(NotFoundError);
});

test("ouverture non dernière : ni « Détruire » ni « Terminer » ; « Ce lien peut encore être ouvert 2 fois. » ; « Signaler » sous le contenu et dans le pied de page", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 3);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  await expect(page.locator("[data-eol] p").first()).toHaveText("Ce lien peut encore être ouvert 2\u202ffois. Vous pouvez revenir sur ce partage depuis ce navigateur jusqu'à son échéance sans compter d'ouverture.");
  await expect(page.getByRole("button", { name: /^Supprimer ce partage/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Terminer|J'ai fini/ })).toHaveCount(0);
  await expect(page.locator("header.top").getByRole("button", { name: /Signaler/ })).toHaveCount(0);
  const report = page.locator("footer[data-foot]").getByRole("button", { name: "Signaler ce partage" });
  await expect(report).toBeVisible();
  expect((await fetchMeta(sent.link, shh.origin)).opensLeft).toBe(2);
});

test("gestion (#m…) : carte (état, fin, ouvertures), Supprimer ce partage → « Supprimé » ; captures", async ({ page, shh, browser }) => {
  test.setTimeout(150_000);
  const sent = await opened(browser, shh.origin, 3);
  await page.goto(sent.manage);
  await expect(page.getByRole("heading", { name: "Suivi du partage" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
  // Carte au visuel de « Partages » (D42-74).
  await expect(page.locator("[data-opens]")).toHaveText("Ouvert 0 / 3");
  await expect(page.locator("[data-share-tag]")).toHaveText("En cours");
  await expect(page.locator("[data-share-end]")).toContainText(/^Se termine le \d+\s\S+ à \d+\sh\s\d{2}/);
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await capture(page, "manage");
  await page.getByRole("button", { name: "Supprimer ce partage" }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Supprimé" })).toBeVisible({ timeout: 20_000 });
  await expect(fetchMeta(sent.link, shh.origin)).rejects.toBeInstanceOf(NotFoundError);
  await settle(page);
  await capture(page, "manage-gone");
});
