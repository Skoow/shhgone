import type { Page } from "@playwright/test";
import { axe, capture, expect, test } from "./fixtures";
import { foot, footLink, pageIn } from "./foot-helpers";

/** Va à la page Sécurité : lien du pied de page (présent partout, ordinateur et téléphone). */
async function openSecurity(page: Page) {
  const l = footLink(page, /^(Sécurité|Security)$/);
  await l.scrollIntoViewIfNeeded();
  await l.click();
}

test.describe("français par défaut", () => {
  test.use({ locale: "fr-FR" });

  // Langue du navigateur, ou de l'adresse pour les pages bilingues ; rien n'est gardé (D42-108).
  test("la langue du navigateur décide <html lang>, les textes et les titres ; rien n'est stocké", async ({ page, shh, browser }) => {
    await page.goto(shh.origin + "/unknown");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
    await expect(page).toHaveTitle("Page introuvable · Shhgone");
    await expect(foot(page).getByRole("group", { name: /^(Langue|Language)$/ })).toHaveCount(0);

    const en = await pageIn(browser, "en-US", shh.origin + "/unknown");
    await expect(en.page.locator("html")).toHaveAttribute("lang", "en");
    await expect(en.page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(en.page).toHaveTitle("Page not found · Shhgone");
    // Titre par route (scan UX B9) : Sécurité, puis l'accueil.
    await openSecurity(en.page);
    await expect(en.page).toHaveTitle("Security and encryption · Shhgone");
    // Pages bilingues : l'adresse donne la langue.
    await expect(en.page).toHaveURL(shh.origin + "/en/security");
    // Plus de choix gardé (D42-108, 8 décembre) : rien sur l'appareil, « / » reste « / ».
    expect(await en.page.evaluate(() => ({ ...localStorage }))).toEqual({});
    await en.page.goto(shh.origin + "/");
    await expect(en.page).toHaveURL(shh.origin + "/");
    await expect(en.page.locator("html")).toHaveAttribute("lang", "fr");
    await en.ctx.close();
    // Navigateur anglophone sans choix gardé : « / » reste en français (robots d'indexation) et
    // propose « English version ».
    const en2 = await pageIn(browser, "en-US", shh.origin + "/");
    await expect(en2.page.locator("html")).toHaveAttribute("lang", "fr");
    // Bandeau en haut de page (≥ 44 px), au-dessus de la barre du
    // site et sans la recouvrir ; fermable (il ne revient pas en changeant d'écran).
    const bar = en2.page.locator("[data-english-bar]");
    await expect(bar).toBeVisible();
    const b = (await bar.boundingBox())!;
    expect(b.y).toBe(0);
    expect(b.height).toBeGreaterThanOrEqual(44);
    const top = (await en2.page.locator("header.top").boundingBox())!;
    expect(top.y).toBeGreaterThanOrEqual(b.y + b.height - 1);
    for (const l of [en2.page.locator("[data-english-link]"), en2.page.locator("[data-english-close]")]) {
      expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await axe(en2.page)).toEqual([]);
    await en2.page.locator("[data-english-close]").click();
    await expect(bar).toHaveCount(0);
    await en2.page.goto(shh.origin + "/");
    await en2.page.locator("[data-english-link]").click();
    await expect(en2.page).toHaveURL(shh.origin + "/en");
    await expect(en2.page).toHaveTitle("Shhgone · Encrypted messenger, no phone number");
    await en2.ctx.close();
    // Accueil : titre descriptif ; adresse inconnue : « Page introuvable ».
    await page.goto(shh.origin + "/");
    await expect(page).toHaveTitle("Shhgone · Messagerie chiffrée, sans numéro");
    await page.goto(shh.origin + "/unknown");
    await expect(page).toHaveTitle("Page introuvable · Shhgone");

    const stored = await page.evaluate(async () => ({
      local: localStorage.length,
      session: sessionStorage.length,
      cookie: document.cookie,
      idb: (await indexedDB.databases()).length,
    }));
    expect(stored).toEqual({ local: 0, session: 0, cookie: "", idb: 0 });
    expect((await page.context().cookies()).length).toBe(0);
  });

  test("lien d'évitement : focus sur le contenu, aucun # dans l'adresse", async ({ page, shh }) => {
    await page.goto(shh.origin + "/security");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Aller au contenu" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#contenu")).toBeFocused();
    expect(new URL(page.url()).hash).toBe("");
  });

  // Accueil et pages d'information ont leur propre fichier ; la navigation interne sans
  // rechargement se vérifie donc dans l'application, de la page introuvable vers la connexion.
  test("navigation interne sans rechargement, focus sur le contenu, retour arrière", async ({ page, shh, isMobile }) => {
    await page.goto(shh.origin + "/unknown");
    const entrees = await page.evaluate(() => ((window as unknown as { __marque: number }).__marque = 1) && history.length);
    if (isMobile) {
      await page.getByRole("banner").getByRole("button", { name: "Ouvrir le menu" }).click();
      await page.locator("[data-menu]").getByRole("link", { name: "Se connecter" }).click();
    } else await page.getByRole("banner").getByRole("link", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(shh.origin + "/account/sign-in");
    // Une seule entrée de plus : celle du menu ☰ (téléphone) est remplacée par l'écran.
    expect(await page.evaluate(() => history.length)).toBe(entrees + 1);
    // Focus dans le contenu : sur <main>, ou sur le titre de l'écran qui l'a pris (téléphone).
    await expect.poll(() => page.evaluate(() => document.querySelector("main#contenu")?.contains(document.activeElement) ?? false)).toBe(true);
    await page.goBack();
    await expect(page).toHaveURL(shh.origin + "/unknown");
    expect(await page.evaluate(() => (window as unknown as { __marque?: number }).__marque)).toBe(1);
  });

  test("404 de l'interface : axe et capture", async ({ page, shh }) => {
    await page.goto(shh.origin + "/a/b");
    await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Retour à l'accueil" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await capture(page, "coque-404-fr");
  });
});

test.describe("anglais par défaut", () => {
  test.use({ locale: "en-GB" });

  test("langue du navigateur non française → anglais (page de l'application ; version /en des pages bilingues)", async ({ page, shh }) => {
    await page.goto(shh.origin + "/unknown");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // WebKit signale comme exception de la page une requête encore en cours annulée par la navigation
    // suivante : on attend la fin des requêtes.
    await page.waitForLoadState("networkidle");
    await page.goto(shh.origin + "/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("[data-english-link]")).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    await capture(page, "coque-en");
  });
});

test("le verre de l'en-tête apparaît au défilement et pas avant", async ({ page, shh }) => {
  await page.goto(shh.origin + "/unknown");
  const header = page.locator("header.top");
  await expect(header).not.toHaveClass(/scrolled/);
  await page.evaluate(() => {
    document.body.style.minHeight = "4000px"; // CSSOM : permis par la CSP, contrairement à l'attribut style
  });
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(header).toHaveClass(/scrolled/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header).not.toHaveClass(/scrolled/);
});

test("le secret du # ne fuit ni dans le DOM, ni dans le titre, ni dans la console, ni dans une requête", async ({ page, shh }) => {
  const SECRET = "SECRETSECRET";
  const consoleTexts: string[] = [];
  const urls: string[] = [];
  page.on("console", (m) => consoleTexts.push(m.text()));
  page.on("request", (r) => urls.push(r.url()));
  await page.goto(`${shh.origin}/s/AbCdEfGhIjKlMnOpQrStUv#${SECRET}`);
  await expect(page.locator("main#contenu")).toBeVisible();
  // Navigation interne : le routeur travaille sous l'adresse complète.
  await openSecurity(page);
  // Retour : une page rendue par le cache du navigateur est aussitôt rechargée (app/lifecycle.ts,
  // aucun secret gardé en mémoire), ce qui peut couper l'attente de page.goBack sous WebKit
  // (« Load request cancelled »). On attend que la page soit de nouveau stable ; rien ne doit fuir.
  await page.goBack({ waitUntil: "commit" }).catch(() => undefined);
  // WebKit sans interface revient parfois jusqu'à la page vide de départ (about:blank) ; la
  // console et les requêtes, relevées depuis le début, restent vérifiées dans tous les cas.
  await expect(async () => {
    await page.waitForLoadState("load");
    if (page.url() === "about:blank") return;
    expect(page.url(), "adresse après le retour").toContain("/s/AbCdEfGhIjKlMnOpQrStUv");
    await expect(page.locator("main")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  // Le DOM et le titre sont relus jusqu'à une page stable : WebKit peut encore recharger la page
  // rendue par le cache (« the page is navigating ») ; la vérification reste entière.
  await expect(async () => {
    await page.waitForLoadState("load");
    expect(await page.content()).not.toContain(SECRET);
    expect(await page.title()).not.toContain(SECRET);
  }).toPass({ timeout: 30_000 });
  expect(consoleTexts.join("\n")).not.toContain(SECRET);
  expect(urls.join("\n")).not.toContain(SECRET);
});
