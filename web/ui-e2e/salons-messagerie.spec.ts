// Écran de messagerie des salons (conception du 9 décembre 2026, §1, §6 « Disposition ») : un seul
// écran plein écran, sans barre du site ni pied de page. Ordinateur (1280 px) : la colonne
// « Salons » à gauche (≈ 360 px), la conversation à droite, l'accueil sobre sans salon choisi ;
// téléphone (390 px) : la liste en plein écran, la conversation en plein écran, ‹ ramène à la liste.
// Thèmes clair et sombre, audit axe (AA) à chaque fois. Captures : MESSAGERIE_CAPTURES (dossier),
// sinon ui-e2e/__captures__/.
import { mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, capture, expect, test as base } from "./fixtures";
import { allerSansRecharger, confirmerSalons, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
// Authentificateur virtuel WebAuthn (CDP) : Chromium seulement ; les deux largeurs dans le même test.
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salons-messagerie.spec.ts : Chromium ordinateur (les deux largeurs)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const saisie = (page: Page) => page.getByLabel("Message", { exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const liste = (page: Page) => page.locator("[data-salons-liste]");

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb" /* ordinateur : authentificateur externe (D42-59) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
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

/** Capture dans les deux thèmes (dossier MESSAGERIE_CAPTURES si donné), axe AA sans défaut dans chacun. */
async function deuxThemes(page: Page, nom: string): Promise<void> {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.waitForTimeout(150);
    const dossier = process.env.MESSAGERIE_CAPTURES;
    if (dossier) {
      mkdirSync(dossier, { recursive: true });
      await page.screenshot({ path: `${dossier}/${nom}-${theme === "light" ? "clair" : "sombre"}.png` });
    } else await capture(page, `${nom}-${theme}`);
    expect(await axe(page), `${nom} (${theme})`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
}

/**
 * Plus de filtres « Tous · Non lus · Créés par moi » (retirés le 12 décembre) : la recherche seule,
 * entière dans la colonne.
 */
async function rechercheDansLaColonne(page: Page): Promise<void> {
  await expect(liste(page).getByRole("radiogroup")).toHaveCount(0);
  const r = (await page.locator("[data-salons-chercher]").boundingBox())!;
  const lb = (await liste(page).boundingBox())!;
  expect(r.x).toBeGreaterThanOrEqual(lb.x);
  expect(r.x + r.width).toBeLessThanOrEqual(lb.x + lb.width);
}

/** Menu d'un message, Paramètres, chiffrement et Fichiers, photographiés dans les deux thèmes. */
async function ecransSalon(page: Page, w: number): Promise<void> {
  const b = fil(page).locator("li").filter({ has: page.locator("p.texte", { hasText: "bonjour" }) });
  await b.getByRole("button", { name: "Actions du message" }).click();
  await expect(page.locator("[data-menu-msg]")).toBeVisible();
  await deuxThemes(page, `${w}-menu-message`);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-menu-msg]")).toHaveCount(0);
  await page.locator("[data-salon-options]").click();
  await page.locator("[data-opt-params]").click();
  const params = page.locator("#salon-params");
  await expect(params).toBeVisible();
  // K : une ligne par membre (la mienne seule ici), ni doublon ni « Pseudo de votre compte ».
  await expect(params.locator("[data-salon-moi]")).toContainText(pseudoDe(page));
  await expect(params.locator("[data-membres] li")).toHaveCount(0);
  // Le code de vérification n'est plus dans les paramètres : ⋮ → « Vérifier le chiffrement » (12 décembre).
  await expect(params.locator("[data-codes-note]")).toHaveCount(0);
  await page.waitForTimeout(400);
  await deuxThemes(page, `${w}-parametres`);
  await page.keyboard.press("Escape");
  await expect(params).toBeHidden();
  await page.locator("[data-salon-options]").click();
  await page.locator("[data-opt-chiffre]").click();
  await expect(page.locator("[data-chiffrement] [data-codes-note]")).toHaveClass(/info-note/);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-chiffrement]")).toBeHidden();
  // Fichiers : dans l'en-tête sur ordinateur, dans ⋮ sur téléphone.
  const enTete = page.locator("[data-salon-fichiers]");
  if (await enTete.isVisible()) await enTete.click();
  else {
    await page.locator("[data-salon-options]").click();
    await page.locator("[data-opt-fichiers]").click();
  }
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await deuxThemes(page, `${w}-fichiers`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
const pseudos = new WeakMap<Page, string>();
const pseudoDe = (page: Page) => pseudos.get(page)!;

test("liste et conversation à 1280 et 390 px, clair et sombre ; ‹ et Précédent ramènent à la liste", async ({ page, shh }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const pseudo = `Alice${randomBytes(2).toString("hex")}`;
  await inscrire(page, shh.origin, pseudo);
  pseudos.set(page, pseudo);
  await quitterCompteCree(page);
  await champ(page, "Nom de la discussion (facultatif)").fill("Club du jeudi");
  await bouton(page, "Créer la discussion").click();
  // Plus de page « Salon prêt » : le salon s'ouvre aussitôt, « Invitez » en tête du fil.
  const invitez = page.locator("[data-invitez=carte]");
  await expect(invitez).toBeVisible({ timeout: 60_000 });
  await expect(invitez.locator(".cf").filter({ hasText: "Lien d'invitation" })).toBeVisible();
  await expect(invitez.locator(".cf").filter({ hasText: "Mot de passe" })).toBeVisible();
  await expect(invitez.locator("details.qr")).not.toHaveAttribute("open");
  expect(page.url()).not.toContain("#");
  await saisie(page).fill("bonjour");
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible();

  // --- Ordinateur : colonne à gauche, conversation à droite, ni barre du site ni pied de page ------
  await confirmerSalons(page);
  await expect(liste(page)).toBeVisible();
  await expect(page.locator("header.top")).toBeHidden();
  await expect(page.locator("footer[data-foot]")).toBeHidden();
  const col = (await liste(page).boundingBox())!;
  expect(col.x).toBe(0);
  expect(Math.round(col.width)).toBeGreaterThanOrEqual(350);
  expect(Math.round(col.width)).toBeLessThanOrEqual(370);
  const conv = (await page.locator("[data-salon]").boundingBox())!;
  expect(Math.round(conv.x)).toBeGreaterThanOrEqual(Math.round(col.width) - 1);
  // La ligne du salon : nom, couronne (créé par moi), ligne ouverte ; ‹ caché (la liste est là).
  const ligne = page.locator("[data-share-card][data-sorte=salon]");
  await expect(ligne).toHaveCount(1);
  await expect(ligne.locator("[data-room-name]")).toHaveText("Club du jeudi");
  await expect(ligne.locator("[data-room-admin]")).toHaveCount(1);
  await expect(ligne.locator("button[data-room-open]")).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-salon-retour]")).toBeHidden();
  // Barre de profil : mon pseudo, le logo (retour au site), ⚙ (Paramètres et thème).
  await expect(page.locator("[data-salons-profil]")).toContainText(pseudo);
  await expect(page.locator("[data-salons-site]")).toHaveAttribute("href", "/");
  await page.locator("[data-salons-profil] [data-salons-reglages]").click();
  await expect(page.getByRole("menu", { name: "Réglages" }).getByRole("menuitem", { name: "Paramètres" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Réglages" })).toHaveCount(0);
  await deuxThemes(page, "1280-conversation");
  // Aperçu de la ligne (§1) : le dernier message, déchiffré sur l'appareil.
  await expect(ligne.locator("[data-salon-apercu]")).toHaveText(/^Vous\s*: bonjour$/u);
  // Message système : pastille centrée avec son icône (maquette du 13 décembre), pas de ⋮.
  await page.locator("[data-salon-options]").click();
  await page.locator("[data-opt-params]").click();
  // « 5 min » est déjà le réglage par défaut : « 1 h » change la règle (message système).
  await expect(page.locator("#salon-params").getByRole("radio", { name: "5\u202fmin", exact: true })).toBeChecked();
  await page.locator("#salon-params label").filter({ has: page.getByRole("radio", { name: "1\u202fh", exact: true }) }).click();
  await page.keyboard.press("Escape");
  const sys = fil(page).locator("[data-sys=regle]");
  await expect(sys).toContainText("a réglé l'effacement après lecture");
  await expect(sys.locator("svg")).toHaveCount(1);
  await expect(sys.locator("[data-plus]")).toHaveCount(0);
  // L'étiquette (le span) porte le fond (13 décembre : même apparence que le jour).
  expect(await sys.locator(":scope > span").evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  await ecransSalon(page, 1280);

  await rechercheDansLaColonne(page);
  // Recherche locale, sans accents ni casse.
  await page.locator("[data-salons-chercher]").fill("JEUDI");
  await expect(ligne).toHaveCount(1);
  await page.locator("[data-salons-chercher]").fill("vendredi");
  await expect(ligne).toHaveCount(0);
  await page.locator("[data-salons-chercher]").fill("");

  // Sans salon choisi : l'accueil sobre.
  await allerSansRecharger(page, "/rooms");
  await expect(page.locator("[data-salons-accueil]")).toHaveText("Choisissez une discussion ou créez-en une");
  await expect(fil(page)).toHaveCount(0);
  await deuxThemes(page, "1280-liste");
  // Une ligne rouvre le salon, sans mot de passe ni page d'erreur.
  await ligne.locator("button[data-room-open]").click();
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible({ timeout: 30_000 });

  // --- Téléphone, 390 px : conversation plein écran, ‹ → liste plein écran ------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(liste(page)).toHaveCount(0);
  const plein = (await page.locator("[data-salon]").boundingBox())!;
  expect(Math.round(plein.x)).toBe(0);
  expect(Math.round(plein.width)).toBe(390);
  await expect(page.locator("[data-salon-retour]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await deuxThemes(page, "390-conversation");
  await ecransSalon(page, 390);
  await page.locator("[data-salon-retour]").click();
  await expect(liste(page)).toBeVisible();
  await expect(fil(page)).toHaveCount(0);
  const l = (await liste(page).boundingBox())!;
  expect(Math.round(l.width)).toBe(390);
  await rechercheDansLaColonne(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await deuxThemes(page, "390-liste");
  // Précédent puis Suivant : la conversation revient, sans « Lien incomplet ».
  await page.goForward();
  await expect(fil(page).locator("p.texte").getByText("bonjour", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-salon-message]")).toHaveCount(0);
});
