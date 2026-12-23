// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons) et clé de la liste gardée sur l'appareil sans
// limite de temps (décision du 16 décembre : le verrou d'ouverture remplace l'effacement après 60 min).
// Vrai binaire Go, site avec compte (comptes-site.ts), paiement en bac à sable (pass offert), passkey
// de l'authentificateur virtuel de Chromium (CDP), avec PRF. Prouve : inscription puis « Créer la
// discussion » sans seconde demande de passkey (M4) ; plus aucun réglage « Code d'accès » ; Partages
// ne demande rien ; page rechargée : l'écran verrouillé, un geste (seulement reauth/finish, sans sortie
// PRF), la liste revient sans carte ; verrou désactivé : la liste se rouvre sans cérémonie ni requête ;
// appareil sans clé gardée : seulement la carte « Confirmez que c'est vous » (ni liste, ni nom), un
// geste, la liste revient. Captures téléphone 390×844 : test-results/captures/salons-confirmer-*.png.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { passOffert } from "./pass-helpers";
import { oublierCleListe, quitterCompteCree } from "./inscription-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 390, height: 844 } });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "une fois, sur Chromium ; largeur de téléphone posée ici (passkey par l'authentificateur virtuel)");

const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
/** Navigation dans l'application, sans recharger. */
const aller = (page: Page, chemin: string) =>
  page.evaluate((c) => {
    history.pushState(null, "", c);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);

test("Discussions : clé de la liste gardée, verrou d'ouverture, carte « Confirmez que c'est vous » sans clé gardée ; Partages et Paramètres ne demandent rien", async ({ page, shh }) => {
  await passOffert(page, shh);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  // Compte, puis un salon créé avec lui (gardé dans « Salons »).
  const nomSalon = `Atelier ${randomBytes(2).toString("hex")}`;
  await page.goto(shh.origin + "/account/sign-up?next=room");
  await page.getByLabel("Pseudo", { exact: true }).and(page.locator("input")).fill(`Conf${randomBytes(3).toString("hex")}`);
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
  await page.getByLabel(/^Nom de la discussion/).and(page.locator("input")).fill(nomSalon);
  const requetes: string[] = [];
  page.on("request", (q) => {
    if (q.url().startsWith(shh.origin + "/api/")) requetes.push(`${q.method()} ${new URL(q.url()).pathname} ${q.postData() ?? ""}`);
  });
  const reauth = () => requetes.filter((r) => r.includes("/api/account/reauth/"));
  // Juste après l'inscription, la liste est ouverte (la passkey vient de servir, M4) : « Créer la
  // discussion » ne redemande rien.
  await expect(page.locator("[data-salon-avant-note]")).toHaveCount(0);
  await expect(bouton(page, "Créer la discussion")).toBeEnabled({ timeout: 30_000 });
  requetes.length = 0;
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  expect(reauth()).toEqual([]);

  // --- Paramètres : plus de « Code d'accès » --------------------------------------------------
  await aller(page, "/account");
  await expect(page.locator("[data-onglet]").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.locator("[data-onglet]").allTextContents()).not.toContain("Code d'accès");
  await expect(page.locator("[data-lock-settings], [data-lock-screen], [data-rooms-confirm]")).toHaveCount(0);

  // --- Partages : rien à confirmer -------------------------------------------------------------
  await aller(page, "/shares");
  await expect(titre(page, "Partages")).toBeVisible();
  await expect(page.locator("[data-rooms-confirm], [data-lock-screen], [data-verrou]")).toHaveCount(0);

  // --- Salons, dans la page de l'inscription : liste ouverte ---------------------------------------
  await aller(page, "/rooms");
  const carte = page.locator("[data-rooms-confirm]");
  const salon = page.locator("[data-share-card][data-sorte=salon]");
  await expect(salon).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);

  // --- Page rechargée : l'écran verrouillé, un geste, la liste sans carte ---------------------------
  requetes.length = 0;
  await page.reload();
  const ecran = page.locator("[data-verrou]");
  await expect(ecran).toBeVisible({ timeout: 30_000 });
  const goVerrou = page.locator("button[data-verrou-go]");
  await expect(goVerrou).toBeEnabled({ timeout: 30_000 });
  expect(requetes.some((r) => r.startsWith("POST /api/account/reauth/begin"))).toBe(true);
  requetes.length = 0;
  await goVerrou.click();
  await expect(ecran).toHaveCount(0, { timeout: 30_000 });
  await expect(salon).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);
  const finish = reauth().filter((r) => r.includes("/finish"));
  expect(finish).toHaveLength(1);
  expect(reauth()[0]).toContain("/api/account/reauth/finish");
  // But « salons » : le déverrouillage n'ouvre pas les actions sensibles du compte (6 décembre).
  expect(finish[0]).toContain('"but":"salons"');
  for (const r of requetes) expect(r).not.toMatch(/"results"|hmacGetSecret/);
  mkdirSync(CAPTURES, { recursive: true });
  await page.screenshot({ path: `${CAPTURES}/salons-confirmer-2-liste-390.png` });
  // Nouvel onglet : verrouillé aussi (l'authentificateur virtuel n'est que dans le premier onglet).
  const autre = await page.context().newPage();
  await autre.goto(shh.origin + "/rooms");
  await expect(autre.locator("[data-verrou]")).toBeVisible({ timeout: 30_000 });
  await expect(autre.locator("[data-rooms-confirm]")).toHaveCount(0);
  await autre.close();

  // --- Verrou désactivé : la liste se rouvre sans cérémonie ni requête ---------------------------------
  await aller(page, "/account");
  await page.locator('[data-onglet="sec-passkeys"]').click();
  const inter = page.locator("[data-verrou-reglage]").getByRole("switch", { name: "Verrouiller l'app" });
  // L'interrupteur bascule tout de suite ; le réglage est écrit après la passkey (coffre de profil).
  const ecrit = page.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/account/vault/profile");
  await inter.click();
  await expect(inter).toHaveAttribute("aria-checked", "false", { timeout: 30_000 });
  expect((await ecrit).ok()).toBe(true);
  // Puis la cérémonie suivante est rechargée (reauth/begin après la passkey) : rien ne part plus après.
  await expect.poll(() => reauth()[reauth().length - 1] ?? "").toMatch(/^POST \/api\/account\/reauth\/begin/);
  requetes.length = 0;
  await page.goto(shh.origin + "/rooms");
  await expect(salon).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);
  await expect(ecran).toHaveCount(0);
  expect(reauth()).toEqual([]);

  // --- Appareil sans clé gardée : seulement la carte, ni liste ni nom ----------------------------------
  await oublierCleListe(page);
  requetes.length = 0;
  await page.reload();
  await expect(carte).toBeVisible({ timeout: 30_000 });
  await expect(carte.getByRole("heading", { level: 2 })).toHaveText("Confirmez que c'est vous");
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await expect(page.locator("[data-tabs]")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toContain(nomSalon);
  // Voile et décor (13 décembre) : un dessin sans données. Même en retirant le flou dans les outils
  // du navigateur, rien à lire : aucun nom de salon nulle part dans le document.
  await expect(page.locator("[data-decor-verrou]")).toHaveCount(1);
  expect(await page.locator("[data-decor-verrou]").innerText()).toBe("");
  expect(await page.content()).not.toContain(nomSalon);
  await expect(carte.locator("input")).toHaveCount(0);
  // La cérémonie est chargée avant le geste (reauth/begin), puis le bouton s'active.
  const go = page.locator("button[data-rooms-confirm-go]");
  await expect(go).toBeEnabled({ timeout: 30_000 });
  expect(requetes.some((r) => r.startsWith("POST /api/account/reauth/begin"))).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${CAPTURES}/salons-confirmer-1-carte-390.png` });
  requetes.length = 0;
  await go.click();
  await expect(carte).toHaveCount(0, { timeout: 30_000 });
  await expect(salon).toBeVisible({ timeout: 30_000 });
  expect(reauth()[0]).toContain("/api/account/reauth/finish");
  expect(reauth()[0]).toContain('"but":"salons"');
  for (const r of requetes) expect(r).not.toMatch(/"results"|hmacGetSecret/);
  await expect(page.locator("main")).toContainText(nomSalon); // témoin : le nom existe bien, liste ouverte
  // Clé gardée de nouveau : rechargée, la liste revient sans carte.
  await page.reload();
  await expect(salon).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);
});
