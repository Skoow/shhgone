// Création d'un compte par passkey (authentificateur virtuel de Chromium, CDP) pour les tests
// contre le vrai serveur avec le site à compte (comptes-site.ts) : pseudo, passkey, clé de
// récupération notée et vérifiée, « Compte créé. ». Ordinateur : authentificateur externe
// (D42-59 : passkey créée sur le téléphone, cross-platform) ; téléphone : interne.
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

export async function inscrireVite(page: Page, origin: string, mobile: boolean): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: mobile ? "internal" : "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up");
  await page.getByLabel("Pseudo", { exact: true }).and(page.locator("input")).fill(`Cap${randomBytes(3).toString("hex")}`);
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

/** Navigation dans l'application, sans recharger (la session du compte n'est qu'en mémoire). */
export async function allerSansRecharger(page: Page, chemin: string): Promise<void> {
  await page.evaluate((p) => {
    history.pushState(null, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);
}

/**
 * Liste de « Salons » fermée (nouvelle page, nouvel onglet, une heure sans activité ; décision du
 * propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons) : la
 * carte « Confirmez que c'est vous », puis un seul geste avec la passkey du compte
 * (authentificateur virtuel de la page) ; la liste s'affiche. Rien si la liste est déjà ouverte.
 */
export async function confirmerSalons(page: Page): Promise<void> {
  const carte = page.locator("[data-rooms-confirm]");
  await expect(carte.or(page.locator("[data-shares-page=salon] [data-tabs], [data-shares-page=salon] [data-shares-empty]")).first()).toBeVisible({ timeout: 30_000 });
  if ((await carte.count()) === 0) return;
  const go = page.locator("button[data-rooms-confirm-go]");
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(carte).toHaveCount(0, { timeout: 30_000 });
}
