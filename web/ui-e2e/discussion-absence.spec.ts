// Discussion à deux, sur téléphone et ordinateur : premier arrivé, accusés après un rechargement,
// messages non lus au retour, pièce qui peut exécuter du code.
import { readFileSync } from "node:fs";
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

const fil = (p: Page) => p.getByRole("log");
const bulle = (p: Page, x: string) => fil(p).locator("li.msg").filter({ has: p.locator("p.texte").getByText(x, { exact: true }) });
const bouton = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function envoyer(p: Page, x: string): Promise<void> {
  await p.getByLabel("Message", { exact: true }).fill(x);
  await p.getByRole("region", { name: "Conversation", exact: true }).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(bulle(p, x)).toBeVisible();
}

test("absence courte : « Vu » gardé, un seul non lu, aucun faux message d'avant l'arrivée, avertissement d'un .exe", async ({ page, shh, browser }, info) => {
  await inscrireVite(page, shh.origin, info.project.use.isMobile === true);
  await quitterCompteCree(page);
  await allerSansRecharger(page, "/room/new");
  const { lien, mdp } = await creerSalonInvitez(page);
  await expect(page.locator("body")).not.toContainText("Lien incomplet");

  const p2 = await (await browser.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris" })).newPage();
  const entrer = async () => {
    await p2.goto(lien);
    await p2.getByLabel("Mot de passe de la discussion", { exact: true }).and(p2.locator("input")).fill(mdp);
    await bouton(p2, "Continuer").or(bouton(p2, "Plus tard")).click();
  };
  try {
    await entrer();
    await p2.getByLabel("Pseudonyme pour cette discussion", { exact: true }).fill("Bruno");
    await bouton(p2, "Entrer dans la discussion").click();
    await envoyer(p2, "premier message");
    await expect(fil(p2)).not.toContainText("avant votre arrivée");
    await expect(bulle(page, "premier message")).toBeVisible({ timeout: 30_000 });
    await expect(bulle(p2, "premier message").locator(".coche")).toContainText("Vu", { timeout: 30_000 });
    await p2.waitForTimeout(1_500); // état gardé au plus une fois par seconde

    await p2.goto(new URL(lien).origin + "/send");
    await envoyer(page, "pendant l'absence");
    await entrer();
    await expect(bulle(p2, "premier message").locator(".coche")).toContainText("Vu", { timeout: 30_000 });
    const separateur = fil(p2).locator("[data-nouveaux]");
    await expect(separateur).toHaveText(/^1\smessage non lu$/u);
    await expect(bulle(page, "pendant l'absence").locator(".coche")).toContainText("Vu", { timeout: 30_000 });
    await envoyer(p2, "je réponds");
    await expect(bulle(page, "je réponds")).toBeVisible({ timeout: 30_000 });
    await envoyer(page, "la suite");
    await expect(bulle(p2, "la suite")).toBeVisible({ timeout: 30_000 });
    await expect(separateur).toHaveText(/^1\smessage non lu$/u);
    await capture(p2, "discussion-absence");

    await page.getByRole("region", { name: "Conversation", exact: true }).locator('input[type="file"]').first().setInputFiles([{ name: "outil.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ essai") }]);
    const enregistrer = fil(p2).getByRole("button", { name: "Enregistrer", exact: true });
    await enregistrer.click({ timeout: 60_000 });
    await expect(p2.getByRole("dialog")).toContainText("peut exécuter du code sur votre appareil");
    await capture(p2, "discussion-risque");
    await bouton(p2, "Annuler").click();
    await enregistrer.click();
    const [d] = await Promise.all([p2.waitForEvent("download"), bouton(p2, "Télécharger quand même").click()]);
    expect(d.suggestedFilename()).toBe("outil.exe");
    expect(readFileSync(await d.path()).toString()).toBe("MZ essai");
  } finally {
    await p2.context().close();
  }
});
