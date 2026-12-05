// Verrou (D42-88, décision du propriétaire du 3 décembre) : réglé seulement dans Paramètres. Un
// interrupteur « Verrou » ; activé : le code (deux fois), puis « Protéger : Paramètres / Salons /
// Partages », toutes protégées à l'activation ; aucun texte explicatif. Une page protégée, verrou
// fermé (rechargement) : seulement l'écran de déverrouillage compact ; mauvais code refusé ; un
// seul déverrouillage vaut pour toutes les pages ; une page non protégée reste visible. Rien
// n'est envoyé au serveur. Vrai binaire Go, site avec compte (comptes-site.ts), passkey de
// l'authentificateur virtuel de Chromium. Captures téléphone 390×844 :
// test-results/captures/verrou-*.png.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, captureOf, expect, test as base } from "./fixtures";
import { openButton, sendShare } from "./open-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "une fois, sur Chromium ordinateur ; largeur de téléphone posée ici (passkey par l'authentificateur virtuel)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const cartes = (page: Page) => page.locator("[data-share-card]");
const contenu = (page: Page) => page.getByRole("heading", { name: /^Contenu(, .+)?$/ });
/** Navigation dans l'application, sans recharger (la clé du verrou ne vit qu'en mémoire). */
const aller = (page: Page, chemin: string) =>
  page.evaluate((c) => {
    history.pushState(null, "", c);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);

async function inscrire(page: Page, origin: string, pseudo: string): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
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

test("Verrou dans Paramètres (D42-88) : interrupteur, code, pages protégées ; écran compact ; un seul déverrouillage ; captures 390×844", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  page.on("dialog", (d) => void d.accept());
  const sans = await sendShare(page, shh.origin + "/send", { text: "Adresse.", title: `Adresse ${r}`, opens: 2, protect: false });

  const ctx = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 390, height: 844 } });
  try {
    const p = await ctx.newPage();
    const requetes: string[] = [];
    const cle = await inscrire(p, shh.origin, `Verr${r.slice(0, 3)}`);
    await p.goto(sans.link);
    await openButton(p).click();
    await expect(contenu(p)).toBeVisible({ timeout: 30_000 });
    mkdirSync(CAPTURES, { recursive: true });
    const photo = async (nom: string) => {
      await reglage.scrollIntoViewIfNeeded();
      await p.waitForTimeout(250);
      await captureOf(reglage.locator("xpath=ancestor::section[1]"), { path: `${CAPTURES}/verrou-${nom}-390.png` });
    };

    // --- Plus aucun réglage dans Partages ni Salons ---------------------------------------------
    await p.goto(shh.origin + "/shares");
    await p.locator("[data-vue=recu]").click();
    await expect(cartes(p)).toHaveCount(1);
    await expect(p.locator("[data-lock-setup], [data-lock-screen], [data-lock-recus]")).toHaveCount(0);

    // --- Paramètres : désactivé, un interrupteur seul ----------------------------------------------
    p.on("request", (q) => {
      if (q.url().startsWith(shh.origin + "/api/")) requetes.push(q.url());
    });
    await aller(p, "/account");
    await p.locator('[data-onglet="sec-verrou"]').click(); // une section à la fois (4 décembre)
    const reglage = p.locator("[data-lock-settings]");
    await expect(reglage).toHaveAttribute("data-lock-settings", "inactif");
    const inter = reglage.getByRole("switch", { name: "Code d'accès", exact: true });
    await expect(inter).toHaveAttribute("aria-checked", "false");
    await expect(reglage).toHaveText("Code d'accès");
    await photo("1-desactive");

    // --- Activer : cadre compact du code ; erreurs seulement -------------------------------------
    await inter.click();
    // D42-105 : 6 chiffres ; clavier numérique ; 4 chiffres refusés ; un collage « 482 600 » ne
    // garde que les chiffres.
    await expect(champ(p, "Code à 6\u202fchiffres")).toHaveAttribute("inputmode", "numeric");
    await p.locator("input[data-lock-new]").fill("4826");
    await p.locator("input[data-lock-new2]").fill("4826");
    await bouton(p, "Activer").click();
    await expect(p.locator("[data-lock-setup]")).toContainText("Le code compte 6\u202fchiffres.");
    await p.locator("input[data-lock-new]").fill("");
    await p.locator("input[data-lock-new]").focus();
    // Comme un collage : le texte arrive d'un bloc dans le champ.
    await p.keyboard.insertText("482 600");
    await expect(p.locator("input[data-lock-new]")).toHaveValue("482600");
    await p.locator("input[data-lock-new]").fill("482600");
    await p.locator("input[data-lock-new2]").fill("482700");
    await bouton(p, "Activer").click();
    await expect(p.locator("[data-lock-setup]")).toContainText("Les deux codes ne sont pas les mêmes.");
    await p.locator("input[data-lock-new2]").fill("482600");
    await photo("2-code");
    await bouton(p, "Activer").click();
    await expect(reglage).toHaveAttribute("data-lock-settings", "ouvert", { timeout: 30_000 });
    for (const pg of ["parametres", "salons", "partages"]) await expect(p.locator(`[data-lock-page=${pg}] [role=switch]`)).toHaveAttribute("aria-checked", "true");
    expect((await reglage.innerText()).replace(/\s+/g, " ").trim()).toBe("Code d'accès Protéger Paramètres Salons Partages");
    expect(await axe(p)).toEqual([]);
    await photo("3-pages");
    // Paramètres non protégé.
    await p.locator("[data-lock-page=parametres] [role=switch]").click();
    await expect(p.locator("[data-lock-page=parametres] [role=switch]")).toHaveAttribute("aria-checked", "false");

    // --- Rechargement : verrou fermé ; Partages et Salons : seulement l'écran compact -------------
    await p.reload();
    await expect(p.locator("[data-capacites]")).toBeVisible(); // Paramètres non protégé : visible
    await p.locator('[data-onglet="sec-verrou"]').click(); // une section à la fois (4 décembre)
    await expect(reglage.locator("[data-lock-screen=reglage]")).toBeVisible();
    await expect(p.locator("[data-lock-pages]")).toHaveCount(0);
    await photo("4-ferme");
    await aller(p, "/shares");
    await expect(p.locator("[data-lock-screen=partages]")).toBeVisible();
    await expect(cartes(p)).toHaveCount(0);
    await expect(p.locator("[data-vue]")).toHaveCount(0);
    expect(await p.locator("main").innerText()).not.toContain(`Adresse ${r}`);
    expect(await p.locator("main").innerHTML()).not.toContain(sans.link.slice(sans.link.indexOf("#")));
    expect(await axe(p)).toEqual([]);
    await p.screenshot({ path: `${CAPTURES}/verrou-5-partages-ferme-390.png` });
    await aller(p, "/rooms");
    await expect(p.locator("[data-lock-screen=salons]")).toBeVisible();
    await aller(p, "/shares");

    // --- Mauvais code refusé ; bon code : Partages, puis Salons sans le redemander ----------------
    await p.locator("[data-lock-screen] input[data-lock-code]").fill("111100");
    await bouton(p, "Déverrouiller").click();
    await expect(p.locator("[data-lock-screen]")).toContainText("Code incorrect");
    await expect(cartes(p)).toHaveCount(0);
    await p.locator("[data-lock-screen] input[data-lock-code]").fill("482600");
    await bouton(p, "Déverrouiller").click();
    await p.locator("[data-vue=recu]").click();
    await expect(cartes(p)).toHaveCount(1);
    await expect(cartes(p).locator("[data-recu-open]")).toBeVisible();
    await aller(p, "/rooms");
    await expect(p.locator("[data-lock-screen]")).toHaveCount(0);
    await aller(p, "/account");
    await p.locator('[data-onglet="sec-verrou"]').click();
    await expect(p.locator("[data-lock-pages]")).toBeVisible();

    // Rien n'a été demandé au serveur pour le verrou (aucune route du verrou n'existe).
    expect(requetes.filter((u) => /lock|verrou/i.test(u))).toEqual([]);

    // --- « Code oublié » (D42-91) : « Se déconnecter » (confirmé), reconnexion, code à refaire ---
    await p.reload();
    await aller(p, "/shares");
    const ecran = p.locator("[data-lock-screen=partages]");
    await expect(ecran).toBeVisible();
    await ecran.getByRole("button", { name: "Code oublié ?", exact: true }).click();
    await expect(ecran).toContainText("Se déconnecter ? À la reconnexion avec votre passkey, le code d'accès sera effacé : refaites-le dans Paramètres.");
    await p.waitForTimeout(250);
    await ecran.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(250);
    await p.screenshot({ path: `${CAPTURES}/verrou-6-code-oublie-390.png` });
    await ecran.locator("[data-lock-forgot]").getByRole("button", { name: "Se déconnecter", exact: true }).click();
    await expect(p).toHaveURL(/\/account\/sign-in$/, { timeout: 30_000 });
    // Rien du compte ni du code d'accès ne reste sur l'appareil.
    expect(await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n === "shhdrop-partages"))).toEqual([]);
    await bouton(p, "Se connecter avec une passkey").or(bouton(p, "Se connecter avec mon téléphone")).click();
    const repli = p.locator("[data-repli]");
    await expect(p.locator("[data-connecte]").or(repli)).toBeVisible({ timeout: 30_000 });
    if (await repli.isVisible()) {
      await champ(p, "Clé de récupération").fill(cle);
      await bouton(p, "Ouvrir").click();
      await expect(p.locator("[data-connecte]")).toBeVisible({ timeout: 30_000 });
    }
    await aller(p, "/account");
    await p.locator('[data-onglet="sec-verrou"]').click(); // une section à la fois (4 décembre)
    await expect(reglage).toHaveAttribute("data-lock-settings", "inactif");
    await expect(inter).toHaveAttribute("aria-checked", "false");
    await aller(p, "/shares");
    await expect(p.locator("[data-lock-screen]")).toHaveCount(0);
    // Le reçu revient du coffre (la passkey prouve la personne) ; rien n'est caché.
    await p.locator("[data-vue=recu]").click();
    await expect(cartes(p)).toHaveCount(1, { timeout: 30_000 });

    // --- Plus de cadran sur la page Partages (5 décembre) ; rien ne déborde à 390 et 320 px -----
    await p.locator("[data-vue=envoi]").click();
    await expect(p.locator("[data-partages-cadran]")).toHaveCount(0);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await axe(p)).toEqual([]);
    await p.setViewportSize({ width: 320, height: 700 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await ctx.close();
  }
});
