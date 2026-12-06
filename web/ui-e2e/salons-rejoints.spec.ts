// Nom du salon (D42-69), salons rejoints dans « Salons » (retour d'un clic) et confirmation par
// passkey de la liste (décision du propriétaire du 6 décembre : code d'accès retiré), pages /shares
// et /rooms revues le 3 décembre (état vide, onglets,
// dates, boutons). Vrai binaire Go (SHH_SALONS=1, SHH_COMPTES=1), site avec compte
// (comptes-site.ts), comme salon4.spec.ts. La créatrice sur ordinateur (avec compte, passkey de
// l'authentificateur virtuel), un membre sur téléphone (avec compte : « Salons » n'existe qu'avec
// un compte, D42-73 ; déconnexion puis reconnexion), une troisième personne (sans compte : rien
// n'est gardé) qui entre APRÈS le renommage. Captures test-results/captures/salons-rejoints-*.png (ou
// SALONS_CAPTURES) à 320, 375, 390, 402 (iPhone 18 Pro, 402 × 874), 430, 768 et 1280 de large,
// en français et en anglais. Chromium ordinateur seulement (les autres contextes sont ouverts ici).
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { allerSansRecharger, confirmerSalons, decalerHeureServeur } from "./inscription-helpers";

const CAPTURES = process.env.SALONS_CAPTURES ?? fileURLToPath(new URL("../test-results/captures", import.meta.url));

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 1280, height: 900 } });
test.setTimeout(480_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salons-rejoints.spec.ts : une seule fois, sur Chromium ordinateur (le membre ouvre son propre contexte de téléphone)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const nomSalon = (page: Page) => page.locator("h1[data-salon-nom]");
const fil = (page: Page) => page.getByRole("log");
const cartes = (page: Page) => page.locator("[data-share-card]");
const fini = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

const LARGEURS = [
  [320, 700],
  [375, 812],
  [390, 844],
  [402, 874],
  [430, 932],
  [768, 1024],
  [1280, 900],
] as const;

async function photo(page: Page, nom: string): Promise<void> {
  mkdirSync(CAPTURES, { recursive: true });
  await fini(page);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${CAPTURES}/salons-rejoints-${nom}.png`, fullPage: true });
}
/** Aucun défilement horizontal ; boutons des cartes à la même hauteur, sans débordement. */
async function propre(page: Page, w: number): Promise<void> {
  const m = await page.evaluate(() => {
    const hauteurs = [...document.querySelectorAll<HTMLElement>("[data-share-card] .acts :is(a.act, button)")].filter((e) => e.offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height));
    const deborde = [...document.querySelectorAll<HTMLElement>("main *")].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => e.tagName + "." + e.className);
    return { larg: document.documentElement.scrollWidth, hauteurs, deborde };
  });
  expect(m.larg, `largeur ${w}`).toBeLessThanOrEqual(w);
  expect(m.deborde, `débordement ${w}`).toEqual([]);
  expect(new Set(m.hauteurs).size, `hauteurs des boutons ${w} : ${m.hauteurs}`).toBeLessThanOrEqual(1);
}
/** Captures d'une page à toutes les largeurs, en français puis en anglais (langue du navigateur). */
const langueForcee = new WeakSet<Page>();
async function serie(page: Page, chemin: string, nom: string, attendre: (p: Page) => Promise<void>): Promise<void> {
  if (!langueForcee.has(page)) {
    // Langue du navigateur choisie par l'onglet (sessionStorage de la page de test seulement).
    await page.addInitScript(() => {
      const l = sessionStorage.getItem("pw-langue");
      if (l) Object.defineProperty(navigator, "languages", { get: () => [l] });
    });
    langueForcee.add(page);
  }
  for (const lang of ["fr", "en"] as const) {
    await page.evaluate((l) => sessionStorage.setItem("pw-langue", l), lang === "fr" ? "fr-FR" : "en-US");
    await page.goto(page.url().replace(/^(https?:\/\/[^/]+).*$/, "$1") + chemin);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await attendre(page);
    for (const [w, h] of LARGEURS) {
      await page.setViewportSize({ width: w, height: h });
      await propre(page, w);
      await photo(page, `${nom}-${lang}-${w}`);
    }
  }
}

async function inscrire(page: Page, origin: string, pseudo: string, transport: "usb" | "internal" = "usb"): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport /* ordinateur : authentificateur externe (D42-59) ; téléphone : intégré */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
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
  return cle;
}
/** Reconnexion par la passkey (clé de récupération si cet appareil ne l'ouvre pas). */
async function connecter(page: Page, origin: string, cle: string): Promise<void> {
  await page.goto(origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  const repli = page.locator("[data-repli]");
  const ouvert = page.locator("[data-connecte]");
  await expect(ouvert.or(repli).first()).toBeVisible({ timeout: 30_000 });
  if (await repli.isVisible()) {
    await champ(page, "Clé de récupération").fill(cle);
    await bouton(page, "Ouvrir").click();
  }
  await expect(ouvert).toBeVisible({ timeout: 30_000 });
}
const bases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
/** Nombre d'entrées de la base de « Salons » de l'appareil (scellées : seul leur nombre est lu). */
const entreesGardees = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ko) => {
      const r = indexedDB.open("shhdrop-partages");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    try {
      if (!db.objectStoreNames.contains("entries")) return 0;
      return await new Promise<number>((ok, ko) => {
        const q = db.transaction("entries", "readonly").objectStore("entries").count();
        q.onsuccess = () => ok(q.result);
        q.onerror = () => ko(q.error);
      });
    } finally {
      db.close();
    }
  });
async function rejoindre(page: Page, lien: string, mdp: string, pseudo: string, sansRecharger = false): Promise<void> {
  if (sansRecharger) await allerSansRecharger(page, lien.slice(new URL(lien).origin.length));
  else await page.goto(lien);
  await champ(page, "Mot de passe du salon").fill(mdp);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await expect(titre(page, "Un salon qui s'efface")).toBeVisible({ timeout: 30_000 });
  // Avec un compte : pas de champ, le salon prend le pseudo du compte (2 décembre).
  const compte = page.locator("[data-pseudo-compte]");
  await expect(compte.or(champ(page, "Pseudonyme pour ce salon"))).toBeVisible();
  if (!(await compte.isVisible())) await champ(page, "Pseudonyme pour ce salon").fill(pseudo);
  // Avec un compte, liste fermée : la note dit que la passkey sera demandée au clic (option a).
  if (await compte.isVisible()) await expect(page.locator("[data-salon-avant-note]")).toBeVisible();
  else await expect(page.locator("[data-salon-avant-note]")).toHaveCount(0);
  await bouton(page, "Entrer dans le salon").click();
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
}

test("nom du salon, salons rejoints dans Salons, confirmation par passkey ; captures de /shares et /rooms", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const nom1 = `Équipe ${r}`;
  const nom2 = `Famille ${r}`;

  // --- Création avec un nom (facultatif) -----------------------------------------------------------
  await inscrire(page, shh.origin, `Camille${r.slice(0, 2)}`);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  // Juste après l'inscription, liste de « Salons » fermée (K_L absente) : « Créer le salon » demande
  // d'abord la passkey du compte (décision du propriétaire du 6 décembre, campagne d'essais,
  // « salon créé ou rejoint liste fermée, puis page rechargée tôt », option a) ; le salon est rangé
  // scellé par K_L, comme liste ouverte, et survit à un rechargement fait avant l'écriture
  // différée du coffre (2 à 12 min).
  await expect(titre(page, "Créer un salon")).toBeVisible();
  await expect(page.locator("[data-salon-avant-note]")).toContainText("Votre passkey vous est d'abord demandée");
  await champ(page, "Nom du salon (facultatif)").fill(nom1);
  await bouton(page, "Créer le salon").click();
  await expect(titre(page, "Salon prêt")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  // Liste ouverte par la création : plus de passkey à « Entrer dans le salon ».
  await expect(page.locator("[data-salon-avant-note], [data-salon-avant-refus]")).toHaveCount(0);
  // Le créateur entre en un seul clic, sans la page d'explication (décision du 6 décembre, réponses finales, n° 2).
  await bouton(page, "Entrer dans le salon").click();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Un salon qui s'efface")).toHaveCount(0);
  await expect(nomSalon(page)).toHaveText(nom1, { timeout: 30_000 });
  // Page rechargée tout de suite (nouvelle page : liste rouverte sans passkey, clé gardée 60 min), puis « Salons » : le nom et
  // « Ouvrir le salon » sont là, et le retour d'un clic rend la place sans mot de passe. Aucune
  // attente : l'état du groupe (MLS) est écrit dès l'entrée, et le créateur revenu sans état
  // (page quittée avant l'écriture) refonde le groupe avec le nom gardé (défaut du 6 décembre :
  // le membre suivant voyait « Salon ») ; l'écriture différée du coffre, elle, attend 2 à 12 min.
  await page.goto(shh.origin + "/rooms");
  await confirmerSalons(page);
  await expect(cartes(page)).toHaveCount(1, { timeout: 30_000 });
  await expect(cartes(page).locator("h3")).toHaveText(nom1);
  await cartes(page).getByRole("button", { name: "Ouvrir le salon", exact: true }).click();
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
  await expect(champ(page, "Mot de passe du salon")).toHaveCount(0);
  await expect(nomSalon(page)).toHaveText(nom1, { timeout: 30_000 });

  const ctxB = await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const pageB = await ctxB.newPage();
  const ctxC = await (browser as Browser).newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const pageC = await ctxC.newPage();
  // Trois personnes, trois connexions : sur la boucle locale, le serveur croit X-Shh-Client-IP
  // comme s'il venait de Caddy (comme endoflife.spec.ts). Sans cela, les trois partagent la limite
  // de 60 requêtes par minute d'une seule connexion et le test la dépasse (429, session non rouverte).
  await ctxB.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.31" });
  // Heure du serveur vue par B (en-tête Date des réponses du compte) : avancée plus bas de 61 min
  // pour que la clé de la liste gardée 60 min ne serve plus (décision du 6 décembre).
  let decalageB = 0;
  await decalerHeureServeur(ctxB, () => decalageB);
  await ctxC.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.32" });
  try {
    // --- Un membre (avec compte) entre : il voit le nom ; pas de crayon pour lui -----------------
    const cleB = await inscrire(pageB, shh.origin, `Noe${r.slice(0, 2)}x`, "internal");
    // Lien d'invitation ouvert dans une page neuve (liste fermée, cas ordinaire) : « Entrer dans le
    // salon » demande d'abord la passkey du compte (option a, décision du 6 décembre), puis la page
    // est rechargée tout de suite (avant l'écriture différée du coffre) : nom et « Ouvrir le salon »
    // sont dans « Salons ». L'entrée est écrite AVANT que la conversation s'affiche (lue ici dès
    // que le fil est visible, sans attente) : écrite après, une page rechargée dans l'instant la
    // perdait (« Salons » vide, vu avec 2 workers).
    await rejoindre(pageB, lien, mdp, `Noe${r.slice(2, 4)}`);
    expect(await entreesGardees(pageB)).toBe(1);
    await expect(nomSalon(pageB)).toHaveText(nom1, { timeout: 30_000 });
    await pageB.goto(shh.origin + "/rooms");
    await confirmerSalons(pageB);
    await expect(cartes(pageB)).toHaveCount(1, { timeout: 30_000 });
    await expect(cartes(pageB).locator("h3")).toHaveText(nom1);
    await cartes(pageB).getByRole("button", { name: "Ouvrir le salon", exact: true }).click();
    await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
    await expect(champ(pageB, "Mot de passe du salon")).toHaveCount(0);
    await expect(nomSalon(pageB)).toHaveText(nom1, { timeout: 30_000 });
    await expect(pageB.locator("[data-salon-renommer]")).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: /^(Renommer|Nommer) le salon$/ })).toHaveCount(0);

    // --- L'admin renomme : vu par le membre déjà présent ------------------------------------------
    await page.getByRole("button", { name: "Renommer le salon", exact: true }).click();
    const saisieNom = page.getByLabel("Nom du salon", { exact: true });
    await saisieNom.fill("");
    await page.getByRole("button", { name: "Enregistrer le nom", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Le nom ne peut pas être vide" })).toBeVisible();
    await saisieNom.fill(`  ${nom2}‮ `);
    await page.getByRole("button", { name: "Enregistrer le nom", exact: true }).click();
    await expect(nomSalon(page)).toHaveText(nom2, { timeout: 30_000 });
    await expect(nomSalon(pageB)).toHaveText(nom2, { timeout: 30_000 });
    await photo(page, "renomme-pc");
    await photo(pageB, "renomme-tel");

    // --- Une troisième personne entre APRÈS : elle reçoit le nom par son Welcome ------------------
    await rejoindre(pageC, lien, mdp, `Ines${r.slice(4, 6)}`);
    await expect(nomSalon(pageC)).toHaveText(nom2, { timeout: 30_000 });
    await expect(pageC.locator("[data-salon-renommer]")).toHaveCount(0);
    // Sans compte (D42-73) : aucun salon gardé, aucune base de liste ; /rooms invite à se connecter.
    await pageC.goto(shh.origin + "/rooms");
    await expect(pageC.locator("[data-rooms-signin]")).toBeVisible();
    await expect(cartes(pageC)).toHaveCount(0);
    expect(await bases(pageC)).not.toContain("shhdrop-partages");

    // --- Salons du membre : le salon rejoint, son nom, sans couronne ; retour d'un clic -------
    await pageB.goto(shh.origin + "/rooms");
    await expect(titre(pageB, "Salons")).toBeVisible();
    // Nouvelle page : liste rouverte sans passkey si une activité a eu lieu depuis moins de 60 min
    // (« Garder 60 min », décision du 6 décembre), sinon un geste avec la passkey du compte.
    await confirmerSalons(pageB);
    const sB = cartes(pageB);
    await expect(sB).toHaveCount(1);
    await expect(sB).toHaveAttribute("data-sorte", "rejoint");
    await expect(sB.locator("h3")).toHaveText(nom2);
    await expect(sB.locator("[data-room-admin]")).toHaveCount(0);
    await expect(sB.locator("[data-room-manage]")).toHaveCount(0);
    await expect(pageB.getByRole("tab", { name: "En cours (1)", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(sB.locator("[data-share-end] .rel")).toHaveCSS("font-style", "italic");
    // Le mot de passe n'est jamais gardé en clair dans le navigateur.
    const stockage = await pageB.evaluate(async () => {
      const dbs = await indexedDB.databases();
      return JSON.stringify({ dbs, ls: { ...localStorage }, ss: { ...sessionStorage } });
    });
    expect(stockage).not.toContain(mdp);
    expect(await axe(pageB)).toEqual([]);
    await sB.getByRole("button", { name: "Ouvrir le salon", exact: true }).click();
    await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
    await expect(champ(pageB, "Mot de passe du salon")).toHaveCount(0);
    await expect(nomSalon(pageB)).toHaveText(nom2);

    // --- Salons de l'admin : couronne « Vous êtes l'admin » seulement sur le salon créé -------
    await page.goto(shh.origin + "/rooms");
    await confirmerSalons(page);
    const sA = cartes(page);
    await expect(sA).toHaveCount(1);
    await expect(sA).toHaveAttribute("data-sorte", "salon");
    await expect(sA.locator("h3")).toHaveText(nom2);
    await expect(sA.getByRole("img", { name: "Vous l'avez créé", exact: true })).toBeVisible();
    await expect(sA.getByRole("button", { name: "Ouvrir le salon", exact: true })).toBeVisible();
    await expect(sA.getByRole("button", { name: "Détruire le salon", exact: true })).toBeVisible();
    expect(await axe(page)).toEqual([]);

    // --- Confirmation par passkey (décision du propriétaire du 6 décembre ; membre, téléphone) ----
    // 61 min plus tard au serveur : la clé de la liste gardée 60 min ne sert plus.
    decalageB = 61 * 60_000;
    // Plus de « Code d'accès » dans Paramètres.
    await pageB.goto(shh.origin + "/account");
    await expect(pageB.locator("[data-onglet]").first()).toBeVisible({ timeout: 30_000 });
    expect(await pageB.locator("[data-onglet]").allTextContents()).not.toContain("Code d'accès");
    await expect(pageB.locator("[data-lock-settings], [data-lock-screen]")).toHaveCount(0);
    // Nouvelle page : seulement la carte « Confirmez que c'est vous », ni liste ni retour d'un clic.
    await pageB.goto(shh.origin + "/rooms");
    await expect(pageB.locator("[data-rooms-confirm]")).toBeVisible({ timeout: 30_000 });
    await expect(cartes(pageB)).toHaveCount(0);
    await expect(pageB.locator("main")).not.toContainText(nom2);
    await expect(pageB.locator("button[data-rooms-confirm-go]")).toBeEnabled({ timeout: 30_000 });
    expect(await axe(pageB)).toEqual([]);
    await photo(pageB, "confirmer-tel");
    // Le lien d'invitation seul, dans une nouvelle page (retour scellé, liste fermée) : la page du
    // mot de passe propose d'abord la passkey du compte (décision du 6 décembre, campagne
    // d'essais) ; le mot de passe reste le repli. Un geste : la place revient, sans mot de passe.
    await pageB.goto(lien);
    await expect(champ(pageB, "Mot de passe du salon")).toBeVisible({ timeout: 30_000 });
    await expect(pageB.locator("[data-rooms-confirm]")).toContainText("Reprendre ma place");
    await expect(pageB.locator("[data-room-password-fallback]")).toBeVisible();
    await expect(pageB.locator("main")).not.toContainText(nom2);
    await expect(pageB.locator("button[data-rooms-confirm-go]")).toBeEnabled({ timeout: 30_000 });
    expect(await axe(pageB)).toEqual([]);
    await pageB.locator("button[data-rooms-confirm-go]").click();
    await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
    await expect(champ(pageB, "Mot de passe du salon")).toHaveCount(0);
    await expect(nomSalon(pageB)).toHaveText(nom2);
    // Encore 61 min au serveur : la carte revient (la clé gardée ne sert plus), un geste.
    decalageB = 2 * 61 * 60_000;
    await pageB.goto(shh.origin + "/rooms");
    await expect(pageB.locator("[data-rooms-confirm]")).toBeVisible({ timeout: 30_000 });
    await confirmerSalons(pageB);
    await expect(cartes(pageB)).toHaveCount(1, { timeout: 30_000 });
    await expect(cartes(pageB).locator("h3")).toHaveText(nom2);
    // Focus sur le titre de la page après la confirmation.
    await expect(pageB.locator("main h1")).toBeFocused();
    // Plus de « Verrouiller ».
    await expect(pageB.locator("[data-lock-now]")).toHaveCount(0);

    // --- Se déconnecter (D42-73) : plus aucun salon sur l'appareil ; reconnexion : il revient -----
    await pageB.locator("[data-tab-logout]").click();
    await pageB.getByRole("dialog").getByRole("button", { name: "Se déconnecter" }).click();
    await expect(pageB.locator("[data-tab-logout]")).toHaveCount(0);
    await expect(pageB.locator("[data-rooms-signin]")).toBeVisible();
    await expect(cartes(pageB)).toHaveCount(0);
    await expect.poll(() => bases(pageB)).not.toContain("shhdrop-partages");
    await pageB.reload();
    await expect(pageB.locator("[data-rooms-signin]")).toBeVisible();
    expect(await bases(pageB)).not.toContain("shhdrop-partages");
    await photo(pageB, "deconnecte-tel");
    // Le lien d'invitation seul redemande le mot de passe (aucun retour gardé).
    await pageB.goto(lien);
    await expect(champ(pageB, "Mot de passe du salon")).toBeVisible({ timeout: 30_000 });
    // B a déjà fait beaucoup de requêtes dans la minute (passkey à l'entrée, « Salons » rechargé
    // tout de suite, confirmations) : nouvelle connexion pour la reconnexion, sinon la limite de
    // 60 requêtes par minute répond « Trop de tentatives ».
    await ctxB.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.34" });
    await connecter(pageB, shh.origin, cleB);
    await pageB.goto(shh.origin + "/rooms");
    await confirmerSalons(pageB);
    await expect(cartes(pageB)).toHaveCount(1, { timeout: 30_000 });
    await expect(cartes(pageB)).toHaveAttribute("data-sorte", "rejoint");
    await expect(cartes(pageB).locator("h3")).toHaveText(nom2);
    await cartes(pageB).getByRole("button", { name: "Ouvrir le salon", exact: true }).click();
    await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
    await expect(champ(pageB, "Mot de passe du salon")).toHaveCount(0);

    // --- Captures : /shares (vide) et /rooms, toutes largeurs, FR et EN ---------------------------
    // B a déjà beaucoup appelé le serveur dans la minute (confirmations, rechargements) : les
    // captures rechargent encore 4 pages ; nouvelle connexion pour ne pas buter sur la limite de
    // 60 requêtes par minute (429 sur la lecture du coffre, session non rouverte).
    await ctxB.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.33" });
    await serie(pageB, "/shares", "partages-vide", async (p) => {
      await expect(p.locator("[data-shares-empty=envoi]")).toBeVisible();
      const hd = await p.locator("[data-shares-empty=envoi] .hd").evaluate((e) => {
        const a = e.querySelector(".art")!.getBoundingClientRect();
        const t = e.querySelector(".et")!.getBoundingClientRect();
        return { memeLigne: Math.abs(a.top + a.height / 2 - (t.top + t.height / 2)) <= 2 || a.right <= t.left, aGauche: a.right <= t.left };
      });
      expect(hd).toEqual({ memeLigne: true, aGauche: true });
      await expect(p.locator("main")).not.toContainText(/Avec votre compte|With your account|Cette liste s'efface|This list is erased/);
    });
    await serie(pageB, "/rooms", "salons-membre", async (p) => {
      await confirmerSalons(p);
      await expect(cartes(p)).toHaveCount(1);
    });
    await serie(page, "/rooms", "salons-admin", async (p) => {
      await confirmerSalons(p);
      await expect(cartes(p)).toHaveCount(1);
    });
  } finally {
    await ctxB.close();
    await ctxC.close();
  }
});
