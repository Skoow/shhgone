// « Copier le lien de suppression » sur « Lien prêt » (D42-74, amende D42-30) et page de gestion
// refondue (carte au visuel de « Partages ») ; listes sans compte (D42-73) : le partage n'est
// gardé que dans l'onglet, rien de durable dans IndexedDB, un nouveau contexte ne voit rien.
// Vrai binaire Go, site avec compte (comptes-site.ts). Captures test-results/captures/
// gestion-*.png à 320, 402 et 1280 de large, en français et en anglais.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { sendShare } from "./open-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 1280, height: 900 } });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "une fois ; largeurs posées ici");

const FIN = /^Se termine le \d{1,2}\s\S+ à \d{1,2}\sh\s\d\d \(dans [^)]+\)$/u;
const FIN_EN = /^Ends .+ \(in [^)]+\)$/u;
/** Ce que la page copie (le site refuse la lecture du presse-papier : on observe l'écriture). */
async function ecouterCopies(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __copies: string[] };
    w.__copies = [];
    const c = navigator.clipboard;
    if (c) c.writeText = async (t: string) => void w.__copies.push(t);
  });
}
const copies = (page: Page) => page.evaluate(() => (window as unknown as { __copies: string[] }).__copies);
const bases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));

test("sans compte : lien de suppression copié à part, page de gestion (carte), suppression ; liste de l'onglet seulement", async ({ page, shh, browser }) => {
  await ecouterCopies(page);
  const sent = await sendShare(page, shh.origin + "/send", { text: "Code 4471.", title: "Code de la porte", opens: 3 });
  const zone = page.locator("[data-deletion]");
  await expect(zone).toHaveAttribute("data-deletion", "avant");
  // Liste propre à l'onglet (décision du propriétaire du 6 décembre, campagne d'essais, n° 18) et
  // lien de gestion à ne donner à personne : une seule phrase sans compte (12 décembre).
  await expect(zone.locator("[data-deletion-keep]")).toHaveCount(0);
  await expect(zone.locator("[data-deletion-warn]")).toHaveText("Gardez-le pour supprimer le partage plus tard (sans compte, la liste s'efface avec l'onglet)\u202f; ne l'envoyez à personne.");
  await expect(page.locator(".ready")).not.toContainText(sent.manage.slice(sent.manage.indexOf("#")));
  await zone.getByRole("button", { name: "Copier le lien de gestion", exact: true }).click();
  await expect(zone.locator("[data-deletion-note]")).toHaveText("Lien de gestion copié. Ne l'envoyez à personne.");
  const [suppression] = await copies(page);
  expect(suppression!.slice(suppression!.indexOf("#"))).toBe(sent.manage.slice(sent.manage.indexOf("#")));
  // Distinct du lien à partager : « Copier le lien » ne le contient jamais.
  await page.locator(".ready .send").getByRole("button", { name: "Copier le lien", exact: true }).click();
  const partage = (await copies(page))[1]!;
  expect(partage).toContain(sent.link);
  expect(partage).not.toContain("#m");
  expect(sent.link).not.toBe(suppression);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${CAPTURES}/gestion-lien-pret-1280.png`, fullPage: true });

  // Sans compte : partage dans l'onglet seulement ; aucune base durable de liste.
  page.once("dialog", (d) => void d.accept());
  await page.locator("[data-kept] a[data-shares-link]").click();
  await expect(page.locator("[data-share-card]")).toHaveCount(1);
  await expect(page.locator("[data-shares-session]")).toContainText("Effacés quand vous fermez cet onglet.");
  // Avec un partage : le petit rappel sous la liste (une phrase et « Créer un compte »).
  await expect(page.locator("[data-shares-session=rappel]")).toBeVisible();
  await expect(page.locator("[data-shares-session] [data-signup]")).toHaveText("Créer un compte");
  expect(await bases(page)).not.toContain("shhdrop-partages");
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("shhdrop-partages:e:")).length)).toBe(1);
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain("Code de la porte");
  await page.reload();
  await expect(page.locator("[data-share-card]")).toHaveCount(1);
  // Autre contexte (navigateur fermé puis rouvert) : liste vide.
  const ctx2 = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const p2 = await ctx2.newPage();
    await p2.goto(shh.origin + "/shares");
    await expect(p2.locator("[data-shares-session]")).toBeVisible();
    await expect(p2.locator("[data-share-card]")).toHaveCount(0);
    // Salons sans compte : la page invite à se connecter, aucune liste.
    await p2.goto(shh.origin + "/rooms");
    await expect(p2.locator("[data-rooms-signin]")).toContainText("Un compte gratuit garde les discussions");
    await expect(p2.locator("[data-share-card]")).toHaveCount(0);
    expect(await axe(p2)).toEqual([]);
  } finally {
    await ctx2.close();
  }

  // Le lien de suppression ouvert ailleurs : la page de gestion, carte comme dans Partages.
  const ctx3 = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const g = await ctx3.newPage();
    await g.addInitScript(() => {
      const l = sessionStorage.getItem("pw-langue");
      if (l) Object.defineProperty(navigator, "languages", { get: () => [l] });
    });
    for (const lang of ["fr", "en"] as const) {
      await g.goto(shh.origin + "/send");
      await g.evaluate((l) => sessionStorage.setItem("pw-langue", l), lang === "fr" ? "fr-FR" : "en-US");
      await g.goto(suppression!);
      await expect(g.locator("html")).toHaveAttribute("lang", lang);
      const carte = g.locator("[data-manage-card]");
      await expect(carte.locator("[data-share-tag]")).toHaveText(lang === "fr" ? "En cours" : "Active");
      await expect(carte.locator("[data-share-end]")).toHaveText(lang === "fr" ? FIN : FIN_EN);
      await expect(carte.locator("[data-share-end] .rel")).toHaveCSS("font-style", "italic");
      await expect(carte.locator("[data-opens]")).toHaveText(lang === "fr" ? "Ouvert 0 / 3" : "Opened 0 / 3");
      await expect(carte).not.toContainText("Code de la porte");
      await expect(carte.getByRole("button", { name: lang === "fr" ? "Supprimer ce partage" : "Delete this share", exact: true })).toBeVisible();
      expect(await axe(g)).toEqual([]);
      for (const [w, h] of [
        [320, 700],
        [402, 874],
        [1280, 900],
      ] as const) {
        await g.setViewportSize({ width: w, height: h });
        expect(await g.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
        // Fin : « (dans …) » jamais coupé ; une seule ligne à 1280. Depuis « 12 h 06 min » (PG-20,
        // campagne d'essais du 6 décembre), la ligne entière dépasse 336 px selon l'heure (« 30 déc.
        // à 12 h 45 (dans 12 h 02 min) ») : à 402 et 320, « (dans …) » passe d'un bloc à la ligne.
        const lignes = (sel: string) => carte.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e.closest("li")!).lineHeight)));
        expect(await lignes("[data-share-end] .rel")).toBe(1);
        expect(await lignes("[data-share-end]")).toBeLessThanOrEqual(w >= 1280 ? 1 : w >= 402 ? 2 : 3);
        await g.screenshot({ path: `${CAPTURES}/gestion-${lang}-${w}.png`, fullPage: true });
      }
    }
    // Supprimer (avec confirmation) : « Supprimé », et le serveur ne le connaît plus.
    await g.goto(shh.origin + "/send");
    await g.evaluate(() => sessionStorage.setItem("pw-langue", "fr-FR"));
    await g.goto(suppression!);
    await g.setViewportSize({ width: 402, height: 874 });
    await g.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
    await g.getByRole("group").or(g.getByRole("dialog")).getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(g.getByRole("heading", { level: 1, name: "Supprimé", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(g.locator("[data-manage-deleted]")).toContainText("Ce partage est supprimé pour tout le monde");
    await g.screenshot({ path: `${CAPTURES}/gestion-supprime-402.png`, fullPage: true });
    const r = await fetch(shh.origin + "/api/manage/status", { headers: { "X-Shh-Manage": suppression!.slice(suppression!.indexOf("#m") + 2) } });
    expect(r.status).toBe(404);
  } finally {
    await ctx3.close();
  }
});

void mkdirSync(CAPTURES, { recursive: true });

test("page de gestion sans réseau : l'erreur, « Réessayer », puis l'état", async ({ page, shh }) => {
  const sent = await sendShare(page, shh.origin + "/send", { text: "x", opens: 1 });
  const coupe = (r: { abort: () => Promise<void> }) => r.abort();
  await page.route("**/api/**", coupe);
  await page.goto(shh.origin + "/verify");
  await page.goto(sent.manage);
  const carte = page.locator("[data-manage-card]");
  await expect(carte.getByRole("alert")).toHaveText("Connexion impossible. Vérifiez votre réseau et réessayez.", { timeout: 30_000 }); // après les essais automatiques (≈ 16 s)
  await expect(carte.locator("[data-share-tag]")).toHaveCount(0);
  for (const [w, h] of [[402, 874], [1280, 900]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `${CAPTURES}/gestion-sans-reseau-${w}.png` });
  }
  await page.unroute("**/api/**", coupe);
  await carte.getByRole("button", { name: "Réessayer", exact: true }).click();
  await expect(carte.locator("[data-opens]")).toHaveText("Ouvert 0 / 1");
});
