// « Précédent » du téléphone dans un salon (décision du propriétaire du 6 décembre, campagne
// d'essais, n° 9 ; MOBILE-2) : comme une application, il ne quitte pas la conversation mais demande
// « Quitter le salon ? ». Un second « Précédent » ou « Annuler » ferment la question, la conversation
// reste ; « Quitter le salon » libère la place (écran de fin), et l'historique ne garde aucune
// entrée de trop : le « Précédent » suivant quitte la page du salon. De même sur la page
// d'explication des invités (6 décembre, réponses finales, n° 1), pas sur « Salon prêt ».
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
// Authentificateur virtuel WebAuthn (CDP) : Chromium seulement ; téléphone seulement (MOBILE-2).
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || !isMobile, "salon-precedent.spec.ts : Chromium téléphone seulement");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const saisie = (page: Page) => page.getByLabel("Message", { exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const question = (page: Page) => page.getByRole("dialog", { name: "Quitter le salon", exact: true });

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  await bouton(page, "Créer avec une passkey").or(bouton(page, "Créer avec mon téléphone")).click();
  await expect(titre(page, "Votre clé de récupération")).toBeVisible({ timeout: 30_000 });
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  await bouton(page, "Copier").click();
  await bouton(page, "Je l'ai notée").click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
  await bouton(page, "Terminer").click();
  await expect(titre(page, "Compte créé.")).toBeVisible({ timeout: 30_000 });
}

test("Précédent dans la conversation : « Quitter le salon ? », Annuler ou Quitter, sans entrée d'historique de trop", async ({ page, shh }) => {
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await bouton(page, "Créer le salon").click();
  await expect(titre(page, "Salon prêt")).toBeVisible({ timeout: 60_000 });
  // Le créateur entre en un seul clic, sans la page d'explication (décision du 6 décembre, réponses finales, n° 2).
  await bouton(page, "Entrer dans le salon").click();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Un salon qui s'efface")).toHaveCount(0);
  // Un geste dans la page (Chrome saute les entrées d'historique d'une page sans geste).
  await saisie(page).fill("bonjour");
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible();
  const url = page.url();

  // 1. Précédent : la question, la conversation reste derrière, même adresse.
  await page.goBack();
  await expect(question(page)).toBeVisible();
  await expect(question(page)).toContainText("Votre place sera libérée");
  await expect(page).toHaveURL(url);
  await expect(fil(page)).toBeAttached();
  // 2. Second Précédent : la question se ferme, on reste dans le salon.
  await page.goBack();
  await expect(question(page)).toBeHidden();
  await expect(fil(page)).toBeVisible();
  await expect(page).toHaveURL(url);
  // 3. Précédent puis « Annuler » : on reste.
  await page.goBack();
  await expect(question(page)).toBeVisible();
  await question(page).getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(question(page)).toBeHidden();
  await expect(fil(page)).toBeVisible();
  // 4. Précédent puis « Quitter le salon » : place libérée, écran de fin.
  await page.goBack();
  await expect(question(page)).toBeVisible();
  await question(page).getByRole("button", { name: "Quitter le salon", exact: true }).click();
  await expect(page.getByText("Vous avez quitté le salon.", { exact: true })).toBeVisible();
  await expect(question(page)).toBeHidden();
  // Entrées de la question et de l'écran gardé retirées : plus aucune couche dans l'historique,
  // et le Précédent suivant quitte la page du salon (pas de tour à vide).
  await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown> | null)?.shhCouche ?? null)).toBeNull();
  await page.goBack();
  await expect(page.getByText("Vous avez quitté le salon.", { exact: true })).toBeHidden();
});

// Page d'explication des invités (décision du propriétaire du 6 décembre, campagne d'essais,
// réponses finales, n° 1) : même question ; « Quitter le salon » sans place prise mène à l'écran
// de fin ; l'entrée gardée de l'explication sert ensuite à la conversation (aucune entrée de plus).
// « Salon prêt » n'est pas gardé (même décision, modifiée par le propriétaire) : pas d'essai ici.
test("Précédent sur la page d'explication d'un invité : la question, puis une seule entrée gardée jusqu'à la conversation", async ({ page, shh, browser }, info) => {
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await bouton(page, "Créer le salon").click();
  await expect(titre(page, "Salon prêt")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await bouton(page, "Entrer dans le salon").click();
  await expect(fil(page)).toBeVisible();

  const ctxB = await browser.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const b = await ctxB.newPage();
    const explication = async () => {
      await b.goto(lien);
      await champ(b, "Mot de passe du salon").fill(mdp);
      await bouton(b, "Continuer").click();
      await expect(titre(b, "Un salon qui s'efface")).toBeVisible({ timeout: 30_000 });
    };
    await explication();
    const url = b.url();
    // 1. Précédent : la question, l'explication reste derrière ; second Précédent : on reste.
    await b.goBack();
    await expect(question(b)).toBeVisible();
    await expect(question(b)).toContainText("Vous n'êtes pas encore dans le salon");
    await expect(b).toHaveURL(url);
    await b.goBack();
    await expect(question(b)).toBeHidden();
    await expect(titre(b, "Un salon qui s'efface")).toBeVisible();
    // 2. Précédent puis « Annuler » : on reste.
    await b.goBack();
    await question(b).getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(question(b)).toBeHidden();
    await expect(titre(b, "Un salon qui s'efface")).toBeVisible();
    // 3. Précédent puis « Quitter le salon » : aucune place prise, écran de fin, plus de couche.
    await b.goBack();
    await question(b).getByRole("button", { name: "Quitter le salon", exact: true }).click();
    await expect(b.getByText("Vous avez quitté le salon.", { exact: true })).toBeVisible();
    await expect.poll(() => b.evaluate(() => (history.state as Record<string, unknown> | null)?.shhCouche ?? null)).toBeNull();

    // 4. De nouveau par le lien : explication → conversation sans entrée d'historique de plus.
    await explication();
    const avant = await b.evaluate(() => [history.length, (history.state as Record<string, unknown> | null)?.shhCouche ?? null]);
    expect(avant[1]).not.toBeNull();
    await champ(b, "Pseudonyme pour ce salon").fill(`Bruno${randomBytes(2).toString("hex")}`);
    await bouton(b, "Entrer dans le salon").click();
    await expect(fil(b)).toBeVisible({ timeout: 30_000 });
    expect(await b.evaluate(() => [history.length, (history.state as Record<string, unknown> | null)?.shhCouche ?? null])).toEqual(avant);
    await b.goBack();
    await expect(question(b)).toBeVisible();
    await question(b).getByRole("button", { name: "Annuler", exact: true }).click();
    await expect(fil(b)).toBeVisible();
  } finally {
    await ctxB.close();
  }
});
