// Page d'accueil (tâche 18, 16 décembre) : la messagerie présentée par une scène d'app, sur
// téléphone et sur ordinateur, en français et en anglais. Aucun concurrent ni comparaison, aucune
// requête vers un autre domaine, ni moteur, ni compte, ni salon chargés ; menus et clavier ;
// mouvement réduit ; captures.
import type { Page } from "@playwright/test";
import { axe, capture, expect, test } from "./fixtures";

const CONCURRENTS = /WhatsApp|Signal|Telegram|iMessage|Threema|Olvid|SimpleX|\bSession\b|\bWire\b|Element|Messenger|[Cc]oncurren|[Cc]ompetitor|100\s*%/;

const noHScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const scene = (page: Page) => page.locator(".stage .scene");

const LANGUES = [
  {
    lang: "fr-FR",
    path: "/",
    h1: "Parlez. Puis ça s'efface.",
    h2: ["Un pseudo, pas un numéro.", "Chaque message a une fin.", "Ce que notre serveur voit.", "Fichiers et appels aussi.", "Ne nous croyez pas sur parole.", "Gardez votre numéro."],
    voir: "Voir ce que reçoit le serveur",
    boite: "Boîte b1c9…e04a",
    titre: "Shhgone · Messagerie chiffrée, sans numéro",
  },
  {
    lang: "en-US",
    path: "/en",
    h1: "Talk. Then it's gone.",
    h2: ["A username, not a number.", "Every message has an end.", "What our server sees.", "Files and calls too.", "Don't take our word for it.", "Keep your number."],
    voir: "See what the server receives",
    boite: "Box b1c9…e04a",
    titre: "Shhgone · Encrypted messenger, no phone number",
  },
] as const;

for (const l of LANGUES)
  test.describe(l.lang, () => {
    test.use({ locale: l.lang });

    test("textes clés, titres, aucun concurrent ; rien d'un autre domaine, ni moteur, ni compte, ni salon ; axe ; capture", async ({ page, shh, isMobile }) => {
      const requetes: string[] = [];
      page.on("request", (r) => requetes.push(r.url()));
      await page.goto(shh.origin + l.path);
      await expect(page).toHaveTitle(l.titre);
      await expect(page.locator("html")).toHaveAttribute("lang", l.lang.slice(0, 2));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(l.h1);
      await expect(page.locator("main h2")).toHaveText([...l.h2]);
      await expect(page.getByRole("button", { name: l.voir })).toBeVisible();
      expect(await page.locator("main").innerText()).not.toMatch(CONCURRENTS);
      expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(/^https:\/\/shhgone\.com\//);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForLoadState("networkidle");
      const ailleurs = requetes.filter((u) => !u.startsWith(shh.origin + "/") && !/^(data|blob):/.test(u));
      expect(ailleurs).toEqual([]);
      expect(requetes.filter((u) => /\.wasm$|\/api\/account|salon/i.test(u))).toEqual([]);
      expect(await noHScroll(page)).toBe(true);
      expect(await axe(page)).toEqual([]);
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(600);
      await capture(page, `accueil-${l.lang}-${isMobile ? "telephone" : "ordinateur"}`);
    });

    test("« Voir ce que reçoit le serveur » : la scène bascule, et revient", async ({ page, shh }) => {
      await page.goto(shh.origin + l.path);
      const b = page.getByRole("button", { name: l.voir });
      await expect(scene(page)).toHaveAttribute("data-vue", "vous");
      await b.click();
      await expect(b).toHaveAttribute("aria-pressed", "true");
      await expect(scene(page)).toHaveAttribute("data-vue", "serveur");
      await expect(scene(page).getByText(l.boite)).toBeVisible();
      await expect(scene(page)).toBeInViewport();
      await b.click();
      await expect(scene(page)).toHaveAttribute("data-vue", "vous");
    });
  });

test.describe("ordinateur", () => {
  test.use({ locale: "fr-FR" });
  test.skip(({ isMobile }) => isMobile, "téléphone : une copie fixe de la scène par section");

  test("au défilement, la scène suit la section ; le minuteur se choisit dans la feuille", async ({ page, shh }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shh.origin + "/");
    for (const [id, etat, vue] of [["pseudo", "demande", "vous"], ["minuteur", "minuteur", "vous"], ["serveur", "serveur", "serveur"], ["fichiers", "joindre", "vous"]] as const) {
      await page.locator("#" + id).evaluate((e) => e.scrollIntoView({ block: "center" }));
      await expect(scene(page), id).toHaveAttribute("data-etat", etat);
      await expect(scene(page), id).toHaveAttribute("data-vue", vue);
      await expect(scene(page)).toBeInViewport({ ratio: 0.9 });
    }
    await page.locator("#minuteur").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await expect(scene(page).locator('[data-feuille="minuteur"]')).toBeVisible();
    await scene(page).locator("label").filter({ hasText: "1 jour" }).click();
    await expect(scene(page)).toContainText("Minuteur 1 jour");
    await expect(scene(page).locator('[data-feuille="minuteur"] label')).toHaveText(["Dès lu", "1 h", "1 jour", "7 jours"]);
  });

  test("au défilement jusqu'aux bandes du bas, la scène ne recouvre jamais « Ne nous croyez pas sur parole »", async ({ page, shh }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shh.origin + "/");
    const dl = page.locator("#verifier dl");
    for (const block of ["end", "center", "start"] as const) {
      await dl.evaluate((e, b) => e.scrollIntoView({ block: b }), block);
      const [a, b] = await Promise.all([scene(page).boundingBox(), dl.boundingBox()]);
      const croise = a!.x < b!.x + b!.width && b!.x < a!.x + a!.width && a!.y < b!.y + b!.height && b!.y < a!.y + a!.height;
      expect(croise, block).toBe(false);
    }
  });

  test("menus : Sécurité › Ce que voit le serveur et Vérifier par vous-même descendent à leur section ; depuis une autre page aussi", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    const sec = page.getByRole("button", { name: "Sécurité" });
    await sec.click();
    await page.locator("[data-nav-item]").filter({ hasText: "Ce que voit le serveur" }).click();
    await expect(page.locator("#accueil-serveur")).toBeFocused();
    await expect(page.locator("#accueil-serveur")).toBeInViewport();
    await sec.click();
    await page.locator("[data-nav-item]").filter({ hasText: "Vérifier par vous-même" }).click();
    await expect(page.locator("#accueil-verifier")).toBeFocused();
    await page.goto(shh.origin + "/security");
    await page.getByRole("button", { name: "Sécurité" }).click();
    await page.locator("[data-nav-item]").filter({ hasText: "Ce que voit le serveur" }).click();
    await expect(page).toHaveURL(shh.origin + "/");
    await expect(page.locator("#accueil-serveur")).toBeFocused();
    expect(page.url()).not.toContain("#");
  });

  test("clavier : le bouton de la scène, le lien d'envoi, la vérification ; focus visible", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    const voir = page.getByRole("button", { name: "Voir ce que reçoit le serveur" });
    await voir.focus();
    expect(await voir.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(voir).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Space");
    await expect(voir).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".stage .scene [tabindex], .stage .scene a")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Vérifier cette version", exact: true })).toHaveAttribute("href", "/verify");
    await expect(page.getByRole("link", { name: "Voir le code" })).toHaveAttribute("rel", "noopener noreferrer");
    const envoyer = page.getByRole("link", { name: "Envoyer un fichier" });
    await envoyer.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(shh.origin + "/send");
    await expect(page.getByRole("heading", { level: 2, name: "Votre partage" })).toBeVisible();
  });
});

test.describe("téléphone", () => {
  test.use({ locale: "fr-FR" });
  test.skip(({ isMobile }) => !isMobile, "projets téléphone seulement");

  test("une scène fixe sous chaque section, cachée aux lecteurs d'écran et hors du clavier ; aucun débordement à 320 px", async ({ page, shh }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shh.origin + "/");
    const copies = page.locator(".copie .scene");
    await expect(copies).toHaveCount(4);
    for (const [i, etat] of ["demande", "minuteur", "serveur", "joindre"].entries()) await expect(copies.nth(i)).toHaveAttribute("data-etat", etat);
    for (const c of await copies.all()) {
      await expect(c).toHaveAttribute("aria-hidden", "true");
      expect(await c.evaluate((e) => (e as HTMLElement).inert)).toBe(true);
    }
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Voir ce que reçoit le serveur" })).toBeInViewport();
    await page.setViewportSize({ width: 320, height: 720 });
    expect(await noHScroll(page)).toBe(true);
  });
});

test("texte à 200 % sur 320 px : aucun débordement", async ({ page, shh }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(shh.origin + "/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  const deborde = await page.evaluate(() =>
    [...document.querySelectorAll(".accueil section *")]
      .filter((e) => getComputedStyle(e).overflowX === "visible" && !e.closest(".scene, .sr-only, svg"))
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
      .map((e) => `${e.tagName}.${(e as HTMLElement).className} ${e.scrollWidth} > ${e.clientWidth}`),
  );
  expect(deborde).toEqual([]);
});

test("mouvement réduit : aucune animation, ni au chargement, ni au défilement, ni à la bascule", async ({ page, shh }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(shh.origin + "/");
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.getByRole("button", { name: "Voir ce que reçoit le serveur" }).click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(200);
  expect(
    await page.evaluate(() =>
      document.getAnimations().filter((a) => !(a instanceof CSSTransition) || /transform|translate|scale|rotate|filter/.test(a.transitionProperty)).length,
    ),
  ).toBe(0);
});

test("contraste forcé : ambiance retirée, bouton et scène lisibles ; capture", async ({ page, shh, browserName, isMobile }) => {
  test.skip(browserName !== "chromium", "forcedColors : Chromium seulement");
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(shh.origin + "/");
  for (const sel of [".aurora", ".grain"]) expect(await page.locator(sel).first().evaluate((e) => getComputedStyle(e).display), sel).toBe("none");
  expect(await page.getByRole("button", { name: "Voir ce que reçoit le serveur" }).evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe("solid");
  await page.waitForTimeout(600);
  await capture(page, `accueil-contraste-${isMobile ? "telephone" : "ordinateur"}`);
});

test("rien n'a l'air d'une commande sans en être une", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main *")]
      .filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).cursor === "pointer")
      .filter((e) => !e.closest("a[href], button, summary, label, input, [role=button], [role=radio]"))
      .map((e) => `${e.tagName}.${e.className}`),
  );
  expect(bad).toEqual([]);
});
