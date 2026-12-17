// « Précédent » (geste ou bouton ‹) dans un salon : revient simplement à la page d'avant, sans
// question et sans quitter le salon (décision du propriétaire du 9 décembre, qui remplace le n° 9
// du 6 décembre pour le salon). Quitter la page ne libère jamais la place : aucun départ (trame
// 0x03 du protocole) n'est envoyé. Seul « Quitter la discussion », dans le « ⋮ » de l'en-tête et pour
// les non-admins, la libère, après UNE confirmation ; le créateur a « Détruire la discussion » dans
// les Paramètres (12 décembre), une confirmation, puis la destruction tout de suite (N1).
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { confirmerSalons, deverrouiller, quitterCompteCree } from "./inscription-helpers";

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
const question = (page: Page) => page.getByRole("dialog", { name: "Quitter la discussion", exact: true });
/** Trames envoyées par la page sur ses WebSockets : un départ est la trame d'un octet 0x03. */
function departs(page: Page): () => number {
  let n = 0;
  page.on("websocket", (ws) =>
    ws.on("framesent", (f) => {
      const p = f.payload;
      if (typeof p !== "string" && p.length === 1 && p[0] === 0x03) n++;
    }),
  );
  return () => n;
}
const menu = async (page: Page) => {
  await page.locator("[data-salon-options]").click();
  return page.locator("#salon-options");
};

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

test("créateur : Précédent quitte la page sans question ni départ ; « Détruire la discussion » dans les Paramètres, une confirmation", async ({ page, shh }) => {
  const nDeparts = departs(page);
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  await expect(fil(page)).toBeVisible();
  await saisie(page).fill("bonjour");
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible();

  // ⋮ du créateur : entrées triées, sans trait ; ni « Quitter » ni « Détruire » (dans les
  // Paramètres seulement, lot 4 du 12 décembre).
  const opts = await menu(page);
  const libelles = (await opts.locator("button").allTextContents()).map((x) => x.trim());
  expect(libelles).toEqual([...libelles].sort((a, b) => a.localeCompare(b, "fr")));
  expect(libelles).not.toContain("Détruire la discussion");
  expect(libelles).not.toContain("Quitter la discussion");
  await expect(opts.getByRole("separator")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Précédent : aucune question, la page du salon est quittée, aucun départ envoyé.
  const url = page.url();
  await page.goBack();
  await expect(question(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(url);
  expect(nDeparts()).toBe(0);
  // « Suivant » (défaut vu le 9 décembre : « Lien incomplet », la clé n'étant plus dans l'adresse) :
  // le salon est rouvert depuis la liste du compte, sans page d'erreur ; toujours le créateur, sa
  // place n'a pas été libérée et son message est là. Page rechargée (le salon a sa propre page) :
  // l'écran verrouillé d'abord (verrou d'ouverture, 16 décembre), un geste.
  await page.goForward();
  await expect(page.locator("[data-verrou]").or(fil(page)).first()).toBeVisible({ timeout: 30_000 });
  await deverrouiller(page);
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-salon-message]")).toHaveCount(0);
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible();
  expect(page.url()).not.toContain("#");

  // Depuis la liste (téléphone : plein écran) : une ligne rouvre le salon ; Précédent revient à la
  // liste, Suivant rouvre le salon, toujours sans page d'erreur ni départ.
  // ‹ de l'en-tête : la liste, sans question ni départ.
  await page.locator("[data-salon-retour]").click();
  await expect(page.locator("[data-salons-liste]")).toBeVisible();
  await confirmerSalons(page);
  await page.locator("[data-share-card][data-sorte=salon] button[data-room-open]").click();
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(page.locator("[data-salons-liste]")).toBeVisible();
  await expect(fil(page)).toHaveCount(0);
  await page.goForward();
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-salon-message]")).toHaveCount(0);
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible();
  expect(nDeparts()).toBe(0);

  // Détruire, depuis les Paramètres : une seule confirmation (texte court, « Détruire la discussion »
  // et « Annuler »), puis c'est fait.
  await (await menu(page)).getByRole("button", { name: "Paramètres de la discussion", exact: true }).click();
  await page.locator("#salon-params").getByRole("button", { name: "Détruire la discussion", exact: true }).click();
  const conf = page.getByRole("dialog", { name: "Détruire la discussion", exact: true });
  await expect(conf).toContainText("Toute la discussion sera supprimée pour tout le monde.");
  for (const n of ["Annuler", "Détruire la discussion"]) await expect(conf.getByRole("button", { name: n, exact: true })).toHaveCount(1);
  await conf.getByRole("button", { name: "Détruire la discussion", exact: true }).click();
  await expect(page.getByText("Cette discussion a été détruite.", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("invité : Précédent quitte la page sans libérer la place ; ⋮ « Quitter la discussion » libère après une confirmation", async ({ page, shh, browser }, info) => {
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();

  const ctxB = await browser.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const b = await ctxB.newPage();
    const nDeparts = departs(b);
    await b.goto(shh.origin + "/send");
    await b.goto(lien);
    await champ(b, "Mot de passe de la discussion").fill(mdp);
    await bouton(b, "Continuer").click();
    await expect(titre(b, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
    // Explication : Précédent revient à la page d'avant, sans question.
    await b.goBack();
    await expect(question(b)).toHaveCount(0);
    await expect(b).toHaveURL(shh.origin + "/send");
    await b.goto(lien);
    await champ(b, "Mot de passe de la discussion").fill(mdp);
    await bouton(b, "Continuer").click();
    const pseudo = `Bruno${randomBytes(2).toString("hex")}`;
    await champ(b, "Pseudonyme pour cette discussion").fill(pseudo);
    await bouton(b, "Entrer dans la discussion").click();
    await expect(fil(b)).toBeVisible({ timeout: 30_000 });
    await saisie(b).fill("salut");
    await zone(b).getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(fil(page).locator("p.texte").getByText("salut", { exact: true })).toBeVisible({ timeout: 30_000 });

    // ⋮ de l'invité : « Quitter le salon » en dernier, jamais « Détruire ».
    const opts = await menu(b);
    const libelles = (await opts.locator("button").allTextContents()).map((x) => x.trim());
    expect(libelles.at(-1)).toBe("Quitter la discussion");
    expect(libelles).not.toContain("Détruire la discussion");
    await b.keyboard.press("Escape");

    // Précédent : page quittée sans question ni départ ; la créatrice voit toujours l'invité.
    await b.goBack();
    await expect(question(b)).toHaveCount(0);
    await expect(fil(b)).toHaveCount(0);
    expect(nDeparts()).toBe(0);
    await page.locator("[data-salon-options]").click();
    await page.locator("[data-opt-params]").click();
    await expect(page.locator("#salon-params [data-membres]")).toContainText(pseudo);
    await page.keyboard.press("Escape");

    // Retour par le lien et le mot de passe (même onglet), puis « Quitter le salon » : une confirmation.
    await b.goForward();
    await expect(fil(b).or(champ(b, "Mot de passe de la discussion"))).toBeVisible({ timeout: 30_000 });
    if (await champ(b, "Mot de passe de la discussion").isVisible()) {
      await champ(b, "Mot de passe de la discussion").fill(mdp);
      await bouton(b, "Continuer").click();
      await expect(fil(b)).toBeVisible({ timeout: 30_000 });
    }
    await (await menu(b)).getByRole("button", { name: "Quitter la discussion", exact: true }).click();
    await expect(question(b)).toContainText("Votre place sera libérée");
    await question(b).getByRole("button", { name: "Quitter", exact: true }).click();
    await expect(b.getByText("Vous avez quitté la discussion.", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(nDeparts()).toBe(1);
  } finally {
    await ctxB.close();
  }
});
