// « Partages », onglet « Reçus » (D42-75, demande du propriétaire du 3 décembre) : un partage
// ouvert avec un compte connecté est gardé (lien chiffré dans le coffre du compte, jamais le mot de
// passe) ; « Rouvrir » (mot de passe redemandé s'il y en a un) ; « Retirer de ma liste » ;
// « Se déconnecter » : plus rien sur l'appareil ; reconnexion : il revient ; sans compte : jamais
// listé. Vrai binaire Go, site avec compte (comptes-site.ts), passkey de l'authentificateur
// virtuel de Chromium. Captures test-results/captures/recus-*.png à 320, 402 et 1280 de large, en
// français et en anglais.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { openButton, pwField, sendShare, unlock } from "./open-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 1280, height: 900 } });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "une fois, sur Chromium ordinateur ; largeurs posées ici (passkey par l'authentificateur virtuel)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const cartes = (page: Page) => page.locator("[data-share-card]");
const contenu = (page: Page) => page.getByRole("heading", { name: /^Contenu(, .+)?$/ });
const bases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
const FIN = /^Se termine le \d{1,2}\s\S+ à \d{1,2}\sh\s\d\d \(dans [^)]+\)$/u;

async function inscrire(page: Page, origin: string, pseudo: string): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb" /* ordinateur : authentificateur externe (D42-59) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up");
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
async function connecter(page: Page, origin: string, cle: string): Promise<void> {
  const repli = page.locator("[data-repli]");
  const ouvert = page.locator("[data-connecte]");
  // Un seul essai : la limite générale (600 requêtes par minute et par connexion depuis le
  // 7 décembre, limits.RequestsPerMin) est bien au-dessus des quelque 70 requêtes du test.
  await page.goto(origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  await expect(ouvert.or(repli).first()).toBeVisible({ timeout: 15_000 });
  if (await repli.isVisible()) {
    await champ(page, "Clé de récupération").fill(cle);
    await bouton(page, "Ouvrir").click();
  }
  await expect(ouvert).toBeVisible({ timeout: 30_000 });
}
async function recus(page: Page, origin: string): Promise<void> {
  // Juste après une connexion, la page peut encore changer d'adresse d'elle-même : un goto lancé à
  // ce moment est interrompu (ERR_ABORTED) ; on le relance.
  await expect(async () => {
    await page.goto(origin + "/shares");
  }).toPass({ timeout: 30_000 });
  await page.locator("[data-vue=recu]").click();
  await expect(page.locator("[data-vue=recu]")).toHaveAttribute("aria-selected", "true");
}

test("Reçus : connecté, ouvrir → listé ; Rouvrir (mot de passe redemandé) ; Retirer de ma liste ; déconnexion → effacé ; reconnexion → revient ; sans compte → jamais", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  // L'expéditeur (sans compte) : un partage avec mot de passe, un sans (quitter « Lien prêt » : accepté).
  page.on("dialog", (d) => void d.accept());
  const avec = await sendShare(page, shh.origin + "/send", { text: "Code 4471.", title: `Photos ${r}`, opens: 3 });
  const sans = await sendShare(page, shh.origin + "/send", { text: "Adresse.", title: `Adresse ${r}`, opens: 2, protect: false });
  expect(sans.password).toBe("");

  const ctx = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 1280, height: 900 } });
  const ctx3 = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const p = await ctx.newPage();
    // Langue du navigateur choisie par l'onglet (captures en anglais).
    await p.addInitScript(() => {
      const l = sessionStorage.getItem("pw-langue");
      if (l) Object.defineProperty(navigator, "languages", { get: () => [l] });
    });
    const cle = await inscrire(p, shh.origin, `Recu${r.slice(0, 3)}`);

    // --- Ouvrir avec le compte : listé dans « Reçus » ---------------------------------------------
    await p.goto(avec.link);
    await unlock(p, avec.password);
    await p.goto(sans.link);
    await openButton(p).click();
    await expect(contenu(p)).toBeVisible({ timeout: 30_000 });
    await p.goto(shh.origin + "/shares");
    await expect(p.locator("[data-vue=envoi]")).toHaveText("Envoyés (0)");
    await expect(p.locator("[data-vue=recu]")).toHaveText("Reçus (2)");
    await recus(p, shh.origin);
    await expect(cartes(p)).toHaveCount(2);
    const c1 = cartes(p).filter({ hasText: `Photos ${r}` });
    const c2 = cartes(p).filter({ hasText: `Adresse ${r}` });
    await expect(c1).toHaveAttribute("data-sorte", "recu");
    await expect(c1.locator("[data-share-tag]")).toHaveText("En cours");
    await expect(c1.locator("[data-share-end]")).toHaveText(FIN);
    await expect(c1.locator("[data-share-end] .rel")).toHaveCSS("font-style", "italic");
    await expect(c1.locator("[data-recu-vu]")).toHaveText(/^État au .+ : encore 2 nouvelles ouvertures possibles$/u);
    await expect(c2.locator("[data-recu-vu]")).toHaveText(/encore 1 nouvelle ouverture possible$/u);
    await expect(c1.locator("[data-recu-mdp]")).toHaveText("Protégé par un mot de passe : il vous sera redemandé.");
    await expect(c2.locator("[data-recu-mdp]")).toHaveCount(0);
    await expect(c1.getByRole("button", { name: "Supprimer le partage", exact: true })).toHaveCount(0);
    expect(await axe(p)).toEqual([]);
    // Jamais le mot de passe sur l'appareil (le stockage est chiffré ; le clair ne s'y trouve pas non plus).
    const brut = await p.evaluate(async () => JSON.stringify({ ...sessionStorage, ...localStorage }));
    expect(brut).not.toContain(avec.password);

    // --- Captures : 320, 402, 1280 ; FR et EN -----------------------------------------------------
    mkdirSync(CAPTURES, { recursive: true });
    for (const lang of ["fr", "en"] as const) {
      await p.evaluate((l) => sessionStorage.setItem("pw-langue", l), lang === "fr" ? "fr-FR" : "en-US");
      await p.goto(shh.origin + "/shares");
      await expect(p.locator("html")).toHaveAttribute("lang", lang);
      await p.locator("[data-vue=recu]").click();
      await expect(cartes(p)).toHaveCount(2);
      for (const [w, h] of [
        [320, 700],
        [402, 874],
        [1280, 900],
      ] as const) {
        await p.setViewportSize({ width: w, height: h });
        const m = await p.evaluate(() => ({
          larg: document.documentElement.scrollWidth,
          deborde: [...document.querySelectorAll<HTMLElement>("main *")].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((e) => e.tagName + "." + e.className),
          hauteurs: [...document.querySelectorAll<HTMLElement>("[data-share-card] .acts :is(a.act, button)")].filter((e) => e.offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height)),
        }));
        expect(m.larg, `largeur ${w}`).toBeLessThanOrEqual(w);
        expect(m.deborde, `débordement ${w}`).toEqual([]);
        expect(new Set(m.hauteurs).size, `hauteurs des boutons ${w}`).toBeLessThanOrEqual(1);
        await p.waitForTimeout(300);
        await p.screenshot({ path: `${CAPTURES}/recus-${lang}-${w}.png`, fullPage: true });
      }
    }
    await p.evaluate(() => sessionStorage.setItem("pw-langue", "fr-FR"));
    await p.setViewportSize({ width: 1280, height: 900 });

    // --- Rouvrir : mot de passe redemandé (jamais gardé), sans ouverture de plus ------------------
    await recus(p, shh.origin);
    await cartes(p).filter({ hasText: `Photos ${r}` }).getByRole("button", { name: "Rouvrir", exact: true }).click();
    await expect(titre(p, "Rouvrir ce partage")).toBeVisible({ timeout: 30_000 });
    // Lien confié à l'onglet (PG-21) : effacé dès le chargement de « /s », jamais laissé là.
    expect(await p.evaluate(() => sessionStorage.getItem("shh.ol"))).toBeNull();
    await expect(pwField(p)).toBeVisible();
    await expect(pwField(p)).toHaveValue("");
    await pwField(p).fill(avec.password);
    await bouton(p, "Rouvrir").click();
    await expect(contenu(p)).toBeVisible({ timeout: 30_000 });
    // Sans mot de passe : le bouton seul, sans champ.
    await recus(p, shh.origin);
    await cartes(p).filter({ hasText: `Adresse ${r}` }).getByRole("button", { name: "Rouvrir", exact: true }).click();
    await expect(pwField(p)).toHaveCount(0);
    await bouton(p, "Rouvrir").click(); // retour (D42-22) : « Rouvrir », aucune ouverture de plus
    await expect(contenu(p)).toBeVisible({ timeout: 30_000 });
    // État du dernier passage : toujours 2 ouvertures possibles (le retour n'en consomme pas).
    await recus(p, shh.origin);
    await expect(cartes(p).filter({ hasText: `Photos ${r}` }).locator("[data-recu-vu]")).toHaveText(/encore 2 nouvelles ouvertures possibles$/u);

    // --- Retirer de ma liste : le partage continue ---------------------------------------------------
    const c = cartes(p).filter({ hasText: `Adresse ${r}` });
    await c.getByRole("button", { name: "Retirer de ma liste", exact: true }).click();
    await expect(c).toContainText("Il reste disponible jusqu'à son échéance pour ceux qui ont le lien");
    await c.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(cartes(p)).toHaveCount(1);
    await expect(p.locator("[data-vue=recu]")).toHaveText("Reçus (1)");
    const st = await fetch(shh.origin + "/api/manage/status", { headers: { "X-Shh-Manage": sans.manage.slice(sans.manage.indexOf("#m") + 2) } });
    expect(st.status).toBe(200);

    // --- Se déconnecter : plus rien sur l'appareil ---------------------------------------------------
    await p.locator("[data-nav-account]").click(); // menu du compte (4 décembre)
    await p.locator("[data-nav-logout]").click();
    await p.getByRole("dialog").getByRole("button", { name: "Se déconnecter" }).click();
    await expect(p.locator("[data-nav-logout], [data-tab-logout]")).toHaveCount(0);
    await expect.poll(() => bases(p)).not.toContain("shhdrop-partages");
    // Après « Se déconnecter », la page change encore d'adresse d'elle-même : goto relancé si interrompu.
    await expect(async () => {
      await p.goto(shh.origin + "/shares");
    }).toPass({ timeout: 30_000 });
    await expect(p.locator("[data-shares-session]")).toBeVisible();
    await expect(p.locator("[data-vues]")).toHaveCount(0);
    await expect(cartes(p)).toHaveCount(0);
    expect(await bases(p)).not.toContain("shhdrop-partages");
    expect(await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("shhdrop-partages:e:")).length)).toBe(0);

    // --- Reconnexion : il revient du coffre, sans mot de passe --------------------------------------
    await connecter(p, shh.origin, cle);
    await recus(p, shh.origin);
    await expect(cartes(p)).toHaveCount(1, { timeout: 30_000 });
    await expect(cartes(p).locator("h3")).toHaveText(`Photos ${r}`);
    await expect(cartes(p).locator("[data-recu-mdp]")).toBeVisible();

    // --- Sans compte : jamais listé -----------------------------------------------------------------
    const q = await ctx3.newPage();
    await q.goto(avec.link);
    await unlock(q, avec.password);
    await q.goto(shh.origin + "/shares");
    await expect(q.locator("[data-shares-session]")).toBeVisible();
    await expect(q.locator("[data-vues]")).toHaveCount(0);
    await expect(q.locator("main")).toContainText("Les partages envoyés depuis cet onglet, effacés quand vous le fermez.");
    await expect(cartes(q)).toHaveCount(0);
    expect(await bases(q)).not.toContain("shhdrop-partages");
    expect(await q.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("shhdrop-partages:e:")).length)).toBe(0);
  } finally {
    await ctx.close();
    await ctx3.close();
  }
});
