// Téléphone façon app (< 900 px), jusqu'à la vraie version mobile : PWA installable (manifeste,
// méta), aucun défilement horizontal, barre d'onglets sur les écrans racine seulement, action
// principale visible en bas, cibles ≥ 44 px, champs ≥ 16 px (pas de zoom iOS), confirmations
// en feuille du bas, tableau comparatif en cartes. Ordinateur : rien ne change (≥ 900 px).
// Captures fr-FR 390 × 844 (×2) : web/test-results/captures/MOB/.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { freshPage, pwField, sendShare, settle, unlock, unlockButton } from "./open-helpers";
import { addText, readyHeading, sendButton } from "./send-helpers";
import { foot, footLink } from "./foot-helpers";
import { horsEcran } from "./mise-en-page";

const SHOTS = fileURLToPath(new URL("../test-results/captures/MOB2/", import.meta.url));
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" } as const;

async function shot(page: Page, name: string) {
  // Une seule série de captures (Chromium) : WebKit vérifie le comportement, sans capture.
  if (test.info().project.name !== "chromium-mobile") return;
  mkdirSync(SHOTS, { recursive: true });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}${name}.png` });
}

const tabbar = (page: Page) => page.getByRole("navigation", { name: "Navigation principale" });

/** Boutons et liens-boutons visibles plus petits que 44 × 44 px (liens dans le texte exclus).
 *  Exception : pastilles de coin d'une icône de format ([data-corner], cadenas et
 *  « Téléchargé ») : deux bulles sur une icône de 44 px, donc 24 px au moins (WCAG 2.5.8). */
const smallTargets = (page: Page, scope: string) =>
  page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`${sel} button, ${sel} [role=button], ${sel} [data-tabbar] a, ${sel} summary`)) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === "hidden" || el.closest("[hidden], [inert]")) continue;
      const min = el.matches("[data-corner]") ? 23.5 : 43.5;
      if (r.height < min || r.width < min) out.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 30)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  }, scope);

/** Champs de saisie visibles dont la police fait moins de 16 px (iOS zoomerait). */
const smallFields = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), textarea, select")]
      .filter((el) => el.getClientRects().length > 0 && !el.closest("[hidden]"))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.id || el.getAttribute("name") || el.tagName} ${getComputedStyle(el).fontSize}`),
  );

const inViewport = (loc: ReturnType<Page["locator"]>) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.height > 0;
  });

test.describe("téléphone façon app", () => {
  test.use(PHONE);
  test.beforeEach(({}, info) => test.skip(!info.project.name.endsWith("-mobile"), "téléphone seulement"));

  test("PWA : manifeste valide (standalone, couleurs de la DA, icônes locales) et méta d'app", async ({ page, shh }) => {
    await page.goto(shh.origin + "/send");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBe("/manifest.webmanifest");
    const m = await page.evaluate(async (u) => (await fetch(u)).json(), href!);
    expect(m).toMatchObject({ name: "Shhgone", short_name: "Shhgone", display: "standalone", start_url: "./", scope: "./", theme_color: "#0B0D12", background_color: "#0B0D12" });
    for (const i of m.icons as { src: string; sizes: string; type: string }[]) {
      expect(i.src).not.toMatch(/^(https?:)?\/\//); // aucune ressource tierce
      const r = await page.request.get(new URL(i.src, shh.origin + href!).href);
      expect(r.status(), i.src).toBe(200);
    }
    expect((m.icons as { sizes: string }[]).map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    const meta = (n: string) => page.locator(`meta[name="${n}"]`).getAttribute("content");
    // Deux couleurs de barre (UI §28) : une par thème de l'appareil.
    expect(await page.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]').getAttribute("content")).toBe("#0B0D12");
    expect(await page.locator('meta[name="theme-color"][media="(prefers-color-scheme: light)"]').getAttribute("content")).toBe("#F5F6F8");
    expect(await meta("color-scheme")).toBe("dark light");
    expect(await meta("apple-mobile-web-app-capable")).toBe("yes");
    expect(await meta("viewport")).toContain("viewport-fit=cover");
    // Aucun service worker dans cette tâche.
    expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
  });

  test("accueil : menu ☰, plus de barre d'onglets sans compte, pied de page, ni rebond ni défilement horizontal", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    // Sans compte, plus de barre d'onglets : le menu ☰ en haut à droite la remplace.
    await expect(tabbar(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.classList.contains("has-tabbar"))).toBe(false);
    const menuButton = page.getByRole("banner").getByRole("button", { name: "Ouvrir le menu" });
    await expect(menuButton).toBeVisible();
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");
    const mb = (await menuButton.boundingBox())!;
    expect(mb.x + mb.width).toBeGreaterThan((page.viewportSize()?.width ?? 390) - 24);
    await menuButton.click();
    const closeButton = page.getByRole("banner").getByRole("button", { name: "Fermer le menu" });
    await expect(closeButton).toHaveAttribute("aria-expanded", "true");
    const menu = page.locator("[data-menu]");
    // Menu (25 novembre : plus de « Nouveau partage » ni d'« Accueil » ; 26 novembre, D42-30 :
    // « Partages » en tête) : Partages, Offres, « Se connecter » (bientôt) ; le reste est
    // dans le pied de page. 2 décembre (décision du propriétaire) : plus de « Salon » sur le téléphone.
    // 6 décembre (campagne d'essais, MOBILE-15) : sans barre du bas, « Nouveau partage » revient en tête.
    // Plus de lien « English » dans le menu (D42-108, 8 décembre).
    // Ordre alphabétique (9 décembre). « Sécurité » revient (décision du propriétaire, 17 décembre).
    await expect(menu.locator("a")).toHaveText(["Nouveau partage", "Offres", "Partages", "Sécurité"]);
    await expect(menu.getByRole("link", { name: "Sécurité" })).toHaveAttribute("href", "/security");
    // Plus de thème dans le menu : interrupteur du pied de page (9 décembre).
    await expect(menu.getByRole("button")).toHaveText([/^\s*Se connecter/]);
    await expect(menu.locator("[data-theme-toggle]")).toHaveCount(0);
    await expect(menu.getByText(/^\s*Salon/)).toHaveCount(0);
    await expect(menu.getByRole("link", { name: /^Téléchargements/ })).toHaveCount(0);
    expect(await smallTargets(page, "header")).toEqual([]);
    await shot(page, "menu-ouvert");
    // Échap ferme et rend le focus au bouton.
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(menuButton).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    // Menu modal (MOBILE-14) : page figée et inerte dessous ; « Précédent » ferme le menu sans
    // quitter la page (décision n° 9, MOBILE-3).
    await menuButton.click();
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => [document.documentElement.classList.contains("mm-ouvert"), (document.querySelector("main#contenu") as HTMLElement).inert])).toEqual([true, true]);
    await page.goBack();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(shh.origin + "/");
    expect(await page.evaluate(() => [document.documentElement.classList.contains("mm-ouvert"), (document.querySelector("main#contenu") as HTMLElement).inert])).toEqual([false, false]);
    // Fermé par ✕ : son entrée d'historique est retirée (« Précédent » ne fait pas un tour à vide).
    const avant = await page.evaluate(() => history.length);
    await menuButton.click();
    await page.getByRole("banner").getByRole("button", { name: "Fermer le menu" }).click();
    await expect(menu).toBeHidden();
    expect(await page.evaluate(() => (history.state as Record<string, unknown> | null)?.shhCouche ?? null)).toBeNull();
    expect(await page.evaluate(() => history.length)).toBeGreaterThanOrEqual(avant);
    // « /shares » : Partages (D42-30), vide sur un appareil neuf, sans barre d'onglets sans compte.
    await page.goto(shh.origin + "/shares");
    await expect(page.getByRole("heading", { level: 1, name: "Partages" })).toBeVisible();
    await expect(page.locator("[data-shares-session]")).toBeVisible();
    await expect(tabbar(page)).toHaveCount(0);
    // TRANS-15 : le logo sur toutes les pages du téléphone, plus de « Retour » qui menait à l'accueil.
    await expect(page.getByRole("banner").getByRole("link", { name: "Shhgone, accueil" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Retour" })).toHaveCount(0);
    await page.goto(shh.origin + "/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await smallTargets(page, "body")).toEqual([]);
    // Accueil vide : « tirer pour actualiser » permis (rien à perdre).
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).not.toBe("none");
    expect(await horsEcran(page)).toEqual([]);
    // UI5 : pied de page visible en bas de l'accueil, téléphone compris.
    await expect(page.locator("footer.foot")).toBeAttached();
    await page.locator("footer.foot").scrollIntoViewIfNeeded();
    await expect(page.locator("footer.foot")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("button", { name: /English|Français|Réglages/ })).toHaveCount(0);
    await shot(page, "accueil");

    // Pied de page : Sécurité, Confidentialité.
    await expect(footLink(page, "Sécurité")).toBeAttached();
    await expect(footLink(page, "Confidentialité")).toBeAttached();
    await expect(foot(page).getByRole("group", { name: /^(Langue|Language)$/ })).toHaveCount(0); // langue du navigateur, plus de choix
    await footLink(page, "Sécurité").click();
    await expect(page).toHaveURL(/\/security$/);
    // Page d'information (page séparée) : en-tête ordinaire, logo et menu, pas de « Retour ».
    await expect(page.getByRole("banner").getByRole("button", { name: "Retour" })).toHaveCount(0);
    await page.getByRole("banner").getByRole("link", { name: "Shhgone, accueil" }).click();
    await expect(page).toHaveURL(new RegExp(`${shh.origin.replace(/[.:/]/g, "\\$&")}/$`));
  });

  test("menu ☰ → Offres : la page Offres s'ouvre, « Précédent » revient à l'accueil", async ({ page, shh }) => {
    // Le menu ferme sa couche d'historique en reculant : ce recul annulait le chargement de
    // /pricing (autre fichier HTML), la page restait sur l'accueil (9 décembre).
    await page.goto(shh.origin + "/send");
    await page.getByRole("banner").getByRole("button", { name: "Ouvrir le menu" }).click();
    await page.locator("[data-menu]").getByRole("link", { name: "Offres" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.getByRole("heading", { level: 1, name: "Offres" })).toBeVisible();
    // Une seule entrée : celle de la couche du menu est remplacée.
    await page.goBack();
    await expect(page).toHaveURL(shh.origin + "/send");
    await expect(page.locator("[data-menu]")).toBeHidden();
  });

  test("composeur → options → envoi → lien prêt : onglets masqués, action en bas, champs ≥ 16 px, feuille de confirmation", async ({ page, shh }) => {
    test.setTimeout(90_000);
    await page.goto(shh.origin + "/send");
    await shot(page, "accueil-ajouter");
    // « Ajouter » : feuille, liste groupée, avec poignée.
    await page.getByRole("button", { name: /^Ajouter/ }).filter({ visible: true }).first().click();
    const add = page.getByRole("dialog", { name: "Ajouter" });
    await expect(add).toBeVisible();
    expect(await smallTargets(page, "dialog[open]")).toEqual([]);
    await shot(page, "feuille-ajouter");
    await page.keyboard.press("Escape");
    await addText(page, "Le code de la porte est 4471.");
    await expect(tabbar(page)).toHaveCount(0);
    // Composeur (sans onglets) : rien en haut à droite, ni langue ni Réglages ; plus de pied de page,
    // écran de l'application (12 décembre).
    await expect(page.getByRole("banner").getByRole("button", { name: /Réglages|English|Français/ })).toBeHidden();
    await expect(foot(page)).toHaveCount(0);
    const send = sendButton(page);
    expect(await inViewport(send)).toBe(true);
    // « + » (Ajouter) collé à gauche de l'envoi, même hauteur, sous le pouce.
    const plus = (await page.getByRole("button", { name: "Ajouter", exact: true }).boundingBox())!;
    const sb = (await send.boundingBox())!;
    expect(Math.abs(plus.y - sb.y)).toBeLessThan(2);
    expect(plus.x + plus.width).toBeLessThan(sb.x);
    expect(await smallTargets(page, "main")).toEqual([]);
    expect(await horsEcran(page)).toEqual([]);
    await shot(page, "composeur");

    await page.getByRole("button", { name: /^Options · / }).click();
    const opts = page.getByRole("dialog", { name: "Options" });
    await expect(opts).toBeVisible();
    expect(await smallFields(page)).toEqual([]);
    expect(await smallTargets(page, "dialog[open]")).toEqual([]);
    await shot(page, "options");
    // « Précédent » ferme la feuille sans changer de page (décision n° 9, MOBILE-3).
    await page.goBack();
    await expect(opts).toBeHidden();
    await expect(page).toHaveURL(/\/send$/);
    await expect(send).toBeVisible();

    await send.click();
    await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
    await expect(tabbar(page)).toHaveCount(0);
    expect(await horsEcran(page)).toEqual([]);
    const done = page.locator(".ready .done").getByRole("button", { name: "Nouveau partage", exact: true });
    // Plus de barre collée en bas : « Nouveau partage » est dans le fil, discret.
    expect(await done.evaluate((e) => getComputedStyle(e.closest(".done")!).position)).toBe("static");
    await shot(page, "lien-pret");
    // Grand titre natif : une fois défilé, il se réduit dans la barre du haut.
    await expect(page.locator("header.top .small.on")).toHaveCount(0);
    await page.evaluate(() => scrollTo(0, 600));
    await expect(page.locator("header.top .small.on")).toHaveText("Lien prêt");
    await page.evaluate(() => scrollTo(0, 0));

    // Confirmation : fenêtre posée en haut, à la hauteur des cartes de message (8 décembre ; avant :
    // feuille qui montait du bas), gros boutons, focus sur Annuler.
    await done.scrollIntoViewIfNeeded();
    await done.click();
    const conf = page.getByRole("dialog", { name: "Nouveau partage" });
    await expect(conf).toBeVisible();
    // Fin de l'arrivée (translation de 16 px), puis le haut à --haut-carte (88 px sous 600 px).
    await expect.poll(async () => Math.round((await conf.boundingBox())!.y)).toBe(88);
    await expect(conf.getByRole("button", { name: "Annuler" })).toBeFocused();
    for (const b of await conf.getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(page, "feuille-confirmation");
    await conf.getByRole("button", { name: "Annuler" }).click();
    await expect(conf).toBeHidden();
    await expect(readyHeading(page)).toBeVisible();
  });

  test("composeur : glisser une ligne vers la gauche la retire, « Annuler » la remet ; le bouton reste au menu", async ({ page, shh }) => {
    await page.goto(shh.origin + "/send");
    await addText(page, "Première note");
    await addText(page, "Seconde note");
    await expect(page.locator("[data-row]")).toHaveCount(2);
    const row = page.locator("[data-row] .row").first();
    const box = (await row.boundingBox())!;
    // Geste au doigt (pointerType « touch ») : 60 % de la largeur vers la gauche.
    await row.evaluate((el, b) => {
      const y = b.y + b.height / 2;
      const fire = (type: string, x: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: y }));
      fire("pointerdown", b.x + b.width - 10);
      for (let k = 1; k <= 6; k++) fire("pointermove", b.x + b.width - 10 - k * b.width * 0.1);
      fire("pointerup", b.x + b.width * 0.4);
    }, box);
    await expect(page.locator("[data-row]")).toHaveCount(1);
    const undo = page.getByRole("button", { name: "Annuler" });
    await expect(undo).toBeVisible();
    await undo.click();
    await expect(page.locator("[data-row]")).toHaveCount(2);
    // Un petit glissement ne retire rien (la ligne revient).
    await row.evaluate((el, b) => {
      const y = b.y + b.height / 2;
      const fire = (type: string, x: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 8, pointerType: "touch", isPrimary: true, clientX: x, clientY: y }));
      fire("pointerdown", b.x + b.width - 10);
      fire("pointermove", b.x + b.width - 40);
      fire("pointerup", b.x + b.width - 40);
    }, box);
    await expect(page.locator("[data-row]")).toHaveCount(2);
  });

  test("destinataire : ouverture et contenu sans onglets, Déverrouiller en bas, champ ≥ 16 px", async ({ page, shh, browser }) => {
    test.setTimeout(90_000);
    const { ctx, page: sender } = await freshPage(browser);
    const s = await sendShare(sender, shh.origin + "/send", { text: "Le code de la porte est 4471." });
    await ctx.close();
    await page.goto(s.link);
    await expect(pwField(page)).toBeVisible();
    await expect(tabbar(page)).toHaveCount(0);
    // Sans onglets : le pied de page reste, sans choix de langue (elle suit le navigateur).
    await expect(page.getByRole("banner").getByRole("button", { name: "Réglages" })).toHaveCount(0);
    await expect(foot(page).getByRole("group", { name: /^(Langue|Language)$/ })).toHaveCount(0); // langue du navigateur, plus de choix
    await page.evaluate(() => scrollTo(0, 0));
    expect(await smallFields(page)).toEqual([]);
    expect(await inViewport(unlockButton(page))).toBe(true);
    expect((await unlockButton(page).boundingBox())!.width).toBeGreaterThan(300); // pleine largeur
    // Page d'un partage : « tirer pour actualiser » bloqué (l'écran verrouillé serait perdu).
    expect(await page.evaluate(() => getComputedStyle(document.body).overscrollBehaviorY)).toBe("none");
    expect(await horsEcran(page)).toEqual([]);
    await shot(page, "ouverture");
    await unlock(page, s.password);
    await expect(tabbar(page)).toHaveCount(0);
    expect(await horsEcran(page)).toEqual([]);
    await shot(page, "contenu");
  });
});

test.describe("ordinateur : rien ne change", () => {
  test.use({ locale: "fr-FR" });
  test.beforeEach(({}, info) => test.skip(!info.project.name.endsWith("-desktop"), "ordinateur seulement"));

  test("pas de barre d'onglets ; ni engrenage ni Réglages : langue (lien « English », n° 16) dans le pied, bouton du thème en haut", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    await expect(tabbar(page)).toBeHidden();
    await expect(foot(page)).toBeVisible();
    // En-tête : ni sélecteur de langue ni entrée Réglages ; ses seuls
    // boutons sont ceux des menus de la barre du haut.
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("button", { name: /Réglages|Settings|Langue|Language|Français|English/ })).toHaveCount(0);
    // « Se connecter · bientôt » tant que le compte n'est pas ouvert ; le thème est dans le pied
    // de page (interrupteur « Thème », 9 décembre), plus dans l'en-tête.
    expect(await banner.getByRole("button").allTextContents()).toEqual(["Envoyer", "Sécurité", "Se connecterbientôt"]);
    await expect(banner.locator("[data-theme-toggle]")).toHaveCount(0);
    await expect(foot(page).getByRole("switch", { name: "Thème sombre" })).toHaveCount(1);
    await expect(foot(page).getByText("À propos", { exact: true })).toHaveCount(0); // pied B2
    for (const n of ["Langue", "Fichiers"]) await expect(foot(page).getByText(n, { exact: true })).toHaveCount(0); // retirés
    await expect(footLink(page, "Sécurité")).toBeVisible();
    await expect(footLink(page, "Confidentialité")).toBeVisible();
    await expect(foot(page).getByRole("group", { name: /^(Langue|Language)$/ })).toHaveCount(0); // pas de liste de langues
    await expect(foot(page).locator("[data-langue-lien]")).toHaveCount(0); // D42-108
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });
});
