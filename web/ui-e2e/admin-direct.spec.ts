// Tableau de bord d'administration en direct (vrai serveur) : deux onglets, coupure et reprise, jeton
// oublié quand la session se ferme. Les nombres eux-mêmes : server/cmd/shhdrop/stats_test.go.
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { startServer, type TestServer } from "../e2e/server";

const JETON = randomBytes(32).toString("base64url");
let srv: TestServer;

test.beforeAll(async () => {
  srv = await startServer({ comptes: { cle: randomBytes(32), admin: JETON } });
});
test.afterAll(() => srv.dispose());
test.describe.configure({ mode: "serial" });

async function ouvrir(page: Page): Promise<void> {
  await page.goto(srv.adminOrigin! + "/#actions");
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#tableau")).toBeVisible();
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
}

test("deux onglets : un gel se voit dans l'autre en moins d'une seconde, sans changer une confirmation en cours", async ({ context }) => {
  const [a, b] = [await context.newPage(), await context.newPage()];
  await ouvrir(a);
  await ouvrir(b);
  const [ga, gb] = [a.locator("#gel-comptes"), b.locator("#gel-comptes")];
  await gb.click();
  await expect(gb).toHaveText("Confirmer : geler");
  await ga.dblclick(); // un double-clic arme, il ne confirme pas
  await expect(ga).toHaveText("Confirmer : geler");
  await a.waitForTimeout(500);
  const t = Date.now();
  await ga.click();
  await expect(ga).toHaveText("Rétablir");
  await expect(b.locator("#gel-comptes-etat")).not.toHaveText("Ouverts.", { timeout: 1000 });
  expect(Date.now() - t).toBeLessThan(1500);
  await gb.click(); // l'action armée reste « geler » : jamais l'inverse de ce qui est écrit
  await expect(b.locator("#resultat")).toHaveText("Nouveaux comptes gelés.");
  await expect(gb).toHaveText("Rétablir");
});

test("coupure : chiffres dits figés, puis reprise seule ; le jeton ne part pas pendant la coupure", async ({ page }) => {
  await ouvrir(page);
  let jetons = 0;
  await page.route("**/*", (r) => {
    if (r.request().headers()["authorization"]) jetons++;
    return r.abort();
  });
  await expect(page.locator("#perdu")).toBeVisible();
  await expect(page.locator("#fraicheur")).toHaveText(/^Figé depuis/);
  expect(jetons).toBeLessThanOrEqual(3); // les lectures déjà lancées
  const avant = jetons;
  await page.waitForTimeout(2500);
  expect(jetons).toBe(avant);
  await page.unroute("**/*");
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
  await expect(page.locator("#perdu")).toBeHidden();
});

test("après une coupure, un autre programme sur ce port n'a jamais le jeton", async ({ page }) => {
  await ouvrir(page);
  await page.route("**/*", (r) => r.abort());
  await expect(page.locator("#perdu")).toBeVisible();
  await page.unroute("**/*");
  let jeton = false;
  await page.route("**/*", (r) => {
    jeton ||= !!r.request().headers()["authorization"];
    return r.fulfill({ body: "autre" });
  });
  await expect(page.locator("#entree-erreur")).toContainText("recharger la page");
  expect(jeton).toBe(false);
});

test("jeton refusé en cours de session, ou « Fermer » : plus aucun chiffre ni aucune demande", async ({ page }) => {
  await ouvrir(page);
  await page.route("**/api/state", (r) => r.fulfill({ status: 404, body: "" }));
  await expect(page.locator("#entree-erreur")).toContainText("Le jeton a été oublié");
  await page.unroute("**/api/state");
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await page.click("#quitter");
  await expect(page.locator("#entree")).toBeVisible();
  expect(await page.locator("#kpis, #resume, #comptes-chiffres, #evolution").allTextContents()).toEqual(["", "", "", ""]);
  let demandes = 0;
  page.on("request", () => demandes++);
  await page.waitForTimeout(1500);
  expect(demandes).toBe(0);
});

test("jeton faux : refusé, dit autrement qu'un serveur injoignable", async ({ page }) => {
  await page.goto(srv.adminOrigin!);
  await page.fill("#jeton", "x".repeat(43));
  await page.click("#entree button");
  await expect(page.locator("#entree-erreur")).toHaveText("Jeton refusé.");
  await page.route("**/*", (r) => r.abort());
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#entree-erreur")).toHaveText(/injoignable/);
});
