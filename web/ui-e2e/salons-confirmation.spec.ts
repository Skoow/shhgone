// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons ; remplace ui-e2e/recus-verrou.spec.ts).
// Vrai binaire Go, site avec compte (comptes-site.ts), paiement en bac à sable (pass offert),
// passkey de l'authentificateur virtuel de Chromium (CDP), avec PRF. Prouve : plus aucun réglage
// « Code d'accès » dans Paramètres ; Partages ne demande rien ; Salons au chargement : seulement
// la carte « Confirmez que c'est vous » (ni liste, ni nom) ; un seul geste avec la passkey du
// compte ; entre le geste et la cérémonie, aucune requête ; au geste, seulement
// /api/account/reauth/finish, sans sortie PRF ; la liste revient. Clé gardée 60 min (décision du
// propriétaire du 6 décembre, « Garder 60 min ») : nouvelle page et nouvel onglet rouvrent la liste
// sans passkey ; horloge du navigateur déplacée (page.clock) sans effet ; 61 min au serveur (en-tête
// Date réécrit) : la carte revient ; 61 min sans activité dans la page : la carte revient. Captures téléphone 390×844 :
// test-results/captures/salons-confirmer-*.png.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { passOffert } from "./pass-helpers";
import { decalerHeureServeur, quitterCompteCree } from "./inscription-helpers";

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

test("Discussions : carte « Confirmez que c'est vous », un seul geste avec la passkey du compte ; Partages et Paramètres ne demandent rien", async ({ page, shh }) => {
  // Heure du serveur vue par le site (en-tête Date des réponses du compte), décalable par le test.
  let decalage = 0;
  await decalerHeureServeur(page.context(), () => decalage);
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
  const champNom = page.getByLabel(/^Nom du salon/).and(page.locator("input"));
  if (await champNom.count()) await champNom.fill(nomSalon);
  const requetes: string[] = [];
  page.on("request", (q) => {
    if (q.url().startsWith(shh.origin + "/api/")) requetes.push(`${q.method()} ${new URL(q.url()).pathname} ${q.postData() ?? ""}`);
  });
  // Liste fermée juste après l'inscription : « Créer la discussion » demande d'abord la passkey
  // (décision du propriétaire du 6 décembre, campagne d'essais, option a) ; la cérémonie est
  // chargée avant le geste, et la première requête après le geste est reauth/finish.
  await expect(bouton(page, "Créer la discussion")).toBeEnabled({ timeout: 30_000 });
  requetes.length = 0;
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  expect(requetes[0]).toContain("/api/account/reauth/finish");
  expect(requetes[0]).toContain('"but":"salons"');

  // --- Paramètres : plus de « Code d'accès » --------------------------------------------------
  await aller(page, "/account");
  await expect(page.locator("[data-onglet]").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.locator("[data-onglet]").allTextContents()).not.toContain("Code d'accès");
  await expect(page.locator("[data-lock-settings], [data-lock-screen], [data-rooms-confirm]")).toHaveCount(0);

  // --- Partages : rien à confirmer -------------------------------------------------------------
  await aller(page, "/shares");
  await expect(titre(page, "Partages")).toBeVisible();
  await expect(page.locator("[data-rooms-confirm], [data-lock-screen]")).toHaveCount(0);

  // --- Salons, dans la page de l'inscription : liste ouverte par « Créer le salon » -------------
  await aller(page, "/rooms");
  const carte = page.locator("[data-rooms-confirm]");
  await expect(page.locator("[data-share-card][data-sorte=salon]")).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);

  // --- Nouvelle page, 61 min plus tard au serveur : la clé gardée ne sert plus, carte ------------
  decalage = 61 * 60_000;
  requetes.length = 0;
  await page.goto(shh.origin + "/rooms");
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
  mkdirSync(CAPTURES, { recursive: true });
  await page.screenshot({ path: `${CAPTURES}/salons-confirmer-1-carte-390.png` });

  // --- Un seul geste : seulement reauth/finish, sans sortie PRF ---------------------------------
  requetes.length = 0;
  await go.click();
  await expect(carte).toHaveCount(0, { timeout: 30_000 });
  const salon = page.locator("[data-share-card][data-sorte=salon]");
  await expect(salon).toBeVisible({ timeout: 30_000 });
  const finish = requetes.filter((r) => r.includes("/api/account/reauth/finish"));
  expect(finish).toHaveLength(1);
  expect(requetes[0]).toContain("/api/account/reauth/finish");
  // But « salons » : la confirmation n'ouvre pas les actions sensibles du compte (6 décembre).
  expect(finish[0]).toContain('"but":"salons"');
  for (const r of requetes) expect(r).not.toMatch(/"results"|hmacGetSecret/);
  await page.screenshot({ path: `${CAPTURES}/salons-confirmer-2-liste-390.png` });

  // --- Clé gardée 60 min (décision du propriétaire du 6 décembre, « Garder 60 min ») ------------
  // Nouvelle page : la liste se rouvre SANS passkey (aucune cérémonie chargée ni lancée).
  requetes.length = 0;
  await page.reload();
  await expect(salon).toBeVisible({ timeout: 30_000 });
  await expect(carte).toHaveCount(0);
  expect(requetes.filter((r) => r.includes("/api/account/reauth/"))).toEqual([]);
  // Nouvel onglet : ouvert aussi (même enregistrement sur l'appareil).
  const autre = await page.context().newPage();
  await autre.goto(shh.origin + "/rooms");
  await expect(autre.locator("[data-share-card][data-sorte=salon]")).toBeVisible({ timeout: 30_000 });
  await expect(autre.locator("[data-rooms-confirm]")).toHaveCount(0);
  await autre.close();

  // Horloge de l'appareil déplacée (3 h en arrière, puis 3 h en avant), heure du serveur
  // inchangée : sans effet, la liste se rouvre (moins de 60 min au serveur).
  const vrai = Date.now();
  await page.clock.install({ time: vrai });
  for (const t of [vrai - 3 * 3_600_000, vrai + 3 * 3_600_000]) {
    await page.clock.setSystemTime(t);
    await page.reload();
    await expect(salon).toBeVisible({ timeout: 30_000 });
    await expect(carte).toHaveCount(0);
  }
  // 61 min au serveur depuis la dernière activité, horloge de l'appareil remise juste après
  // celle-ci : la passkey est redemandée (l'horloge de l'appareil ne dispense jamais d'elle).
  decalage = 2 * 61 * 60_000;
  await page.clock.setSystemTime(vrai + 60_000);
  await page.reload();
  await expect(carte).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(salon).toBeVisible({ timeout: 30_000 });

  // Dans la page : 61 min sans activité (horloge monotone de la page avancée) : la liste se ferme,
  // l'enregistrement est effacé ; rechargée, la carte revient. Le serveur avance avec la page
  // (vraie heure qui passe) : une réponse reçue pendant l'attente ne le ramène pas en arrière.
  await page.reload();
  await expect(salon).toBeVisible({ timeout: 30_000 });
  decalage += 61 * 60_000;
  await page.clock.fastForward("01:01:00");
  await expect(carte).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await page.reload();
  await expect(carte).toBeVisible({ timeout: 30_000 });
});
