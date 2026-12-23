// Écrans des salons (audit visuel du 15 décembre ; lot de corrections du 16 décembre, tâche 14),
// vrai binaire Go avec comptes et salons, site avec compte (comptes-site.ts), SANS relais d'appel
// (appels fermés). Téléphone (chromium-mobile) et ordinateur (chromium-desktop).
// WebKit : aucun authentificateur virtuel (CDP) pour créer le compte ; écarté (R14).
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { confirmerSalons, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(240_000);
test.skip(({ browserName }) => browserName !== "chromium", "salon-ecrans.spec.ts : Chromium seulement (passkey par l'authentificateur virtuel de Chromium, R14)");

const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** Compte créé par l'interface (passkey virtuelle), puis le formulaire « Créer une discussion ». */
async function versNouveau(page: Page, origin: string, mobile: boolean): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: mobile ? "internal" : "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  await page.getByLabel("Pseudo", { exact: true }).and(page.locator("input")).fill(`Ecr${randomBytes(3).toString("hex")}`);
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
  await quitterCompteCree(page);
  await expect(titre(page, "Créer une discussion")).toBeVisible();
}

/** Discussion créée : la carte « Invitez » (lien, mot de passe) en tête du fil. */
async function creer(page: Page): Promise<{ lien: string; mdp: string }> {
  await bouton(page, "Créer la discussion").click();
  const carte = page.locator("[data-invitez=carte]");
  await expect(carte).toBeVisible({ timeout: 90_000 });
  const lien = (await carte.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await carte.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  return { lien, mdp };
}

test("invitez_visible_apres_creation", async ({ page, shh, isMobile }) => {
  const erreurs: string[] = [];
  page.on("console", (m) => void (m.type() === "error" && erreurs.push(m.text())));
  await versNouveau(page, shh.origin, isMobile);
  const description = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/rooms/description" && r.request().method() === "GET", { timeout: 120_000 });
  await creer(page);
  // B12 : description pas encore déposée : 204, rien dans la console.
  expect((await description).status()).toBe(204);
  const carte = page.locator("[data-invitez=carte]");
  // H1 : la carte est dans la zone visible du fil dès l'ouverture, sans défiler.
  await expect(carte).toBeInViewport({ ratio: 1 });
  const zone = await page.getByRole("log").boundingBox();
  const b = (await carte.boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(zone!.y);
  expect(b.y + b.height).toBeLessThanOrEqual(zone!.y + zone!.height);
  // B9 : 16 px au moins de chaque côté au téléphone.
  const largeur = page.viewportSize()!.width;
  expect(b.x).toBeGreaterThanOrEqual(16);
  expect(largeur - b.x - b.width).toBeGreaterThanOrEqual(16);
  // B8 : le libellé dit l'action, QR ouvert ou fermé.
  const qr = carte.locator("details.qr summary");
  await expect(qr).toHaveText("Afficher le QR code");
  await qr.click();
  await expect(qr).toHaveText("Masquer le QR code");
  // B5 : la même pastille dans l'en-tête et dans la liste (« D » de « Discussion »).
  await expect(page.locator(".pastille-salon")).toHaveText("D");
  if (!isMobile) await expect(page.locator("[data-share-card] .pastille")).toHaveText("D");
  // B6 : appels fermés sur ce serveur (aucun relais) : aucun bouton d'appel, ni dans le ⋮.
  await expect(page.locator("[data-appels]")).toHaveCount(0);
  await page.locator("[data-salon-options]").click();
  await expect(page.locator("[data-opt-video]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(erreurs.filter((c) => /description|404/.test(c))).toEqual([]);
});

test("filtres_fichiers_tiennent_a_360px", async ({ page, shh, isMobile }) => {
  test.skip(!isMobile, "largeur de téléphone");
  await versNouveau(page, shh.origin, isMobile);
  await creer(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.locator("[data-salon-options]").click();
  await page.locator("[data-opt-fichiers]").click();
  const feuille = page.getByRole("dialog", { name: "Fichiers", exact: true });
  await expect(feuille).toBeVisible();
  // B7 : la même feuille du bas que les Paramètres (Panneau), ancrée en bas de l'écran.
  await expect.poll(async () => Math.round(((b) => b.y + b.height)((await feuille.boundingBox())!))).toBe(740);
  // M3 : les quatre filtres tiennent dans la feuille, aucun coupé.
  const opts = feuille.locator(".filtres .opt");
  await expect(opts).toHaveText(["Tout", "Photos", "Vidéos", "Docs"]);
  const filtres = (await feuille.locator(".filtres").boundingBox())!;
  for (const o of await opts.all()) {
    const r = (await o.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(filtres.x);
    expect(r.x + r.width).toBeLessThanOrEqual(filtres.x + filtres.width + 0.5);
  }
  expect(await feuille.locator(".filtres").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test("liste_vide_ordinateur_un_seul_message", async ({ page, shh, isMobile }) => {
  test.skip(isMobile, "zone de droite : ordinateur seulement");
  await versNouveau(page, shh.origin, isMobile);
  await page.evaluate(() => {
    history.pushState(null, "", "/rooms");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await confirmerSalons(page);
  await expect(page.locator("[data-shares-empty=salon]")).toBeVisible();
  // M2 : « Aucune discussion » à gauche ; à droite, aucun texte.
  const accueil = page.locator("[data-salons-accueil]");
  await expect(accueil).toBeVisible();
  await expect(accueil).toHaveText("");
});

test("preuve_lancee_a_l_ouverture_du_formulaire", async ({ page, shh, isMobile }) => {
  const defis: number[] = [];
  page.on("request", (r) => {
    // Le défi de l'inscription (« /account/sign-up ») ne compte pas.
    if (new URL(r.url()).pathname === "/api/captcha" && new URL(page.url()).pathname === "/room/new") defis.push(Date.now());
  });
  await versNouveau(page, shh.origin, isMobile);
  // M8 : le défi est demandé dès l'ouverture du formulaire, avant tout clic ; aucun au clic.
  await expect.poll(() => defis.length, { timeout: 30_000 }).toBe(1);
  const clic = Date.now();
  await creer(page);
  expect(defis).toHaveLength(1);
  expect(defis[0]).toBeLessThan(clic);
});

test("lien de l'onglet : chiffré dans la mémoire de l'onglet, et toujours là après un rechargement", async ({ page, shh, isMobile, browser }) => {
  await versNouveau(page, shh.origin, isMobile);
  const { lien } = await creer(page);
  const secret = lien.slice(lien.indexOf("#") + 2);
  // Invité sans compte : le lien ouvre l'écran du mot de passe.
  const ctx = await browser.newContext({ ...test.info().project.use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const invite = await ctx.newPage();
    await invite.goto(lien);
    const champ = invite.getByLabel("Mot de passe de la discussion", { exact: true }).and(invite.locator("input"));
    await expect(champ).toBeVisible({ timeout: 30_000 });
    const memoire = () => invite.evaluate(() => JSON.stringify(sessionStorage));
    await expect.poll(memoire).toContain("shhdrop-salon-lien");
    expect(await memoire()).not.toContain(secret);
    expect(invite.url()).not.toContain("#");
    await invite.reload();
    await expect(champ).toBeVisible({ timeout: 30_000 });
    await expect(invite.locator("[data-salon-message]")).toHaveCount(0);
    expect(await memoire()).not.toContain(secret);
  } finally {
    await ctx.close();
  }
});

test("déconnexion dans un autre onglet : la discussion ouverte s'arrête, rien ne reste sur l'appareil", async ({ page, shh, isMobile }) => {
  await versNouveau(page, shh.origin, isMobile);
  await creer(page);
  await page.getByLabel("Message", { exact: true }).fill("reste entre nous");
  await bouton(page, "Envoyer").click();
  const message = page.getByText("reste entre nous", { exact: true });
  await expect(message.first()).toBeVisible();
  const autre = await page.context().newPage();
  await autre.goto(shh.origin + "/account");
  // Nouvel onglet : verrouillé (verrou d'ouverture), « Se déconnecter » y est proposé.
  await autre.locator("[data-verrou-sortir]").click();
  await autre.locator("[data-confirm-yes]").click();
  await expect(page.getByText("Vous êtes déconnecté de votre compte.")).toBeVisible({ timeout: 30_000 });
  await expect(titre(page, "Discussion fermée")).toBeVisible();
  await expect(message).toHaveCount(0);
  await page.screenshot({ path: `test-results/captures/salon-deconnecte-${isMobile ? "telephone" : "ordinateur"}.png` });
  await page.close();
  const restes = await autre.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === "shhdrop-salon")) return 0;
    const db = await new Promise<IDBDatabase>((ok, ko) => {
      const r = indexedDB.open("shhdrop-salon");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    let n = 0;
    for (const m of db.objectStoreNames) n += await new Promise<number>((ok) => (db.transaction(m).objectStore(m).count().onsuccess = (e) => ok((e.target as IDBRequest<number>).result)));
    db.close();
    return n;
  });
  expect(restes).toBe(0);
});
