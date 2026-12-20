// Compte essayable de la démo GitHub Pages (conception du compte par
// passkey §11, Q8) : faux serveur du compte dans l'onglet (src/demo/fake-compte.ts) et passkey
// SIMULÉE (src/demo/passkeys.ts) : aucune feuille du système, aucune passkey laissée dans le
// gestionnaire du visiteur ; la clé de récupération, les enveloppes et les coffres sont les vrais
// (moteur). Parcours par l'interface réelle : inscription, déconnexion, connexion, clé de
// récupération, suppression. Gardes de la fixture `demo` : aucune requête /api sur le réseau, rien
// hors de l'origine, aucune violation de la CSP. Aucun authentificateur virtuel : la démo tourne
// aussi sous WebKit.
import type { Page } from "@playwright/test";
import { expect, grantClipboard, test } from "./fixtures";
import { ouvrirDeconnexion, versSuppression } from "./inscription-helpers";

const PSEUDO = "LeaDemo";

/**
 * Navigation dans l'application, sans rechargement : une session sans « Rester connecté » ne
 * survit pas à un rechargement (voulu), `page.goto` la fermerait.
 */
async function aller(page: Page, url: string, chemin: string) {
  const cible = new URL(url).pathname + chemin;
  await page.evaluate((p) => {
    history.pushState(null, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, cible);
  await expect(page).toHaveURL(new RegExp(chemin.replace(/[/]/g, "\\/") + "$"));
}

async function inscrire(page: Page, url: string): Promise<string> {
  await aller(page, url, "account/sign-up");
  await expect(page.locator("[data-demo-note]")).toContainText("Dans la démo, aucune passkey n'est créée (ni QR code ni téléphone)");
  await page.getByLabel("Pseudo", { exact: true }).fill(PSEUDO);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  // Démo : le bouton dit qu'il simule la passkey (aucune n'est créée), jamais le libellé du site.
  await expect(page.getByRole("button", { name: "Créer avec une passkey", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Simuler la passkey", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Votre clé de récupération" })).toBeVisible({ timeout: 30_000 });
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  // La carte ne change pas de taille au clic sur « Copier » (retour du propriétaire, 8 décembre) :
  // ni la clé, ni « Copier » (→ « Copié », même largeur), ni la carte (phrase d'attente gardée en place).
  const taille = () => page.locator("[data-cle-champ]").evaluate((el) => {
    const carte = el.parentElement!.getBoundingClientRect();
    const champ = el.getBoundingClientRect();
    const bouton = el.parentElement!.querySelector("[data-cle-copier]")!.getBoundingClientRect();
    return [carte.width, carte.height, champ.height, bouton.width].map(Math.round);
  });
  const avant = await taille();
  await page.getByRole("button", { name: "Copier", exact: true }).click(); // « Je l'ai notée » attend la clé copiée ou téléchargée
  await expect(page.getByRole("button", { name: "Copié", exact: true })).toBeVisible();
  expect(await taille()).toEqual(avant);
  await page.getByRole("button", { name: "Je l'ai notée", exact: true }).click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
  await page.getByRole("button", { name: "Terminer", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compte créé." })).toBeVisible({ timeout: 30_000 });
  return cle;
}

async function deconnecter(page: Page, url: string) {
  await aller(page, url, "account");
  await ouvrirDeconnexion(page); // menu du pseudo (point D du 9 décembre : plus sur la page)
  // « Se déconnecter » confirmé partout (campagne d'essais du 6 décembre, COMPTE-15).
  await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Se connecter" })).toBeVisible();
  // Depuis la page Compte ou le menu : la page de connexion (la session est révoquée avant).
  await expect(page.getByRole("heading", { level: 1, name: "Se connecter" })).toBeVisible({ timeout: 30_000 });
  // Retour à un écran de l'app (l'accueil est une page à part : y aller rechargerait et fermerait
  // la session de la démo) ; la suite ouvre une autre page du compte depuis un écran neuf.
  await aller(page, url, "send");
}

test.describe("compte de la démo", () => {
  // Ordinateur : « Se connecter » et « Mon compte » sont dans l'en-tête (téléphone : menu ☰).
  test.use({ locale: "fr-FR", viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
  // « Copier » de la clé de récupération : Chromium sans tête refuse le presse-papiers sans
  // autorisation (CI du 9 et du 10 décembre) ; WebKit l'écrit après le geste.
  test.beforeEach(async ({ context }) => grantClipboard(context));
  test.setTimeout(180_000);

  test("inscription avec la passkey simulée, déconnexion, connexion en un clic ; rien sur le réseau ; ni la clé ni le pseudo affiché dans l'état de l'onglet", async ({ page, demo }) => {
    await page.goto(demo.url);
    await page.getByRole("banner").getByRole("link", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/account\/sign-in$/);
    const cle = await inscrire(page, demo.url);
    // Menu du compte au nom du pseudo (4 décembre) : « Paramètres » et « Se déconnecter ». Avatar
    // décoratif à gauche, badge de l'offre après le pseudo (retour du propriétaire du 10 décembre).
    const menu = page.getByRole("banner").locator("[data-nav-account]");
    await expect(menu).toHaveAccessibleName(`${PSEUDO} Basique`);
    await menu.click();
    await expect(page.getByRole("banner").getByRole("link", { name: "Paramètres" })).toBeVisible();
    await expect(page.getByRole("banner").locator("[data-nav-logout]")).toHaveText("Se déconnecter");
    await menu.click();
    await deconnecter(page, demo.url);
    await aller(page, demo.url, "account/sign-in");
    await page.getByRole("button", { name: "Se connecter avec une passkey", exact: true }).or(page.getByRole("button", { name: "Se connecter avec mon téléphone", exact: true })).click();
    await expect(page.locator("[data-connecte]")).toBeVisible({ timeout: 30_000 });
    const garde = await page.evaluate(() => sessionStorage.getItem("shh.demo.compte") ?? "");
    expect(garde).toContain("leaderno"); // p_canon (squelette UTS #39 : « m » → « rn »), comme le vrai serveur le reçoit
    expect(garde).not.toContain(PSEUDO);
    for (const x of [cle, cle.replaceAll("-", ""), cle.toLowerCase()]) expect(garde).not.toContain(x);
    expect(garde).not.toMatch(/"results"/);
  });

  test("clé de récupération (aucune passkey sur cet « appareil »), puis suppression du compte par un geste", async ({ page, demo }) => {
    // Un écran de l'app (l'accueil, page à part, n'a pas le routeur de l'app).
    await page.goto(demo.url + "send");
    const cle = await inscrire(page, demo.url);
    await deconnecter(page, demo.url);
    await aller(page, demo.url, "account/recovery");
    await page.getByLabel("Clé de récupération", { exact: true }).and(page.locator("input")).fill(cle.toLowerCase());
    await page.getByRole("button", { name: "Ouvrir", exact: true }).click();
    // Ordinateur (D42-59) : la passkey est demandée au téléphone (QR), simulée ici.
    await expect(page.getByRole("heading", { level: 1, name: "Créez une passkey sur votre téléphone" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Plus tard", exact: true }).click();
    await expect(page.locator("[data-recupere]")).toContainText("Votre clé de récupération a servi.");

    await aller(page, demo.url, "account");
    // Suppression en 2 étapes (2 décembre) : le bouton des paramètres, puis la confirmation.
    await versSuppression(page);
    await page.getByRole("button", { name: "Confirmer la suppression de mon compte" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Compte supprimé." })).toBeVisible({ timeout: 30_000 });
    await aller(page, demo.url, "account/recovery");
    await page.getByLabel("Clé de récupération", { exact: true }).and(page.locator("input")).fill(cle);
    await page.getByRole("button", { name: "Ouvrir", exact: true }).click();
    await expect(page.getByText("Cette clé de récupération n'ouvre aucun compte.")).toBeVisible({ timeout: 30_000 });
  });
});
