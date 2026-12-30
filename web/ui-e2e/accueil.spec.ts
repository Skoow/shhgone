// Page d'accueil (D42-222), sur téléphone et sur ordinateur, en français et en anglais. Aucun
// concurrent ni comparaison, aucune requête vers un autre domaine, ni moteur, ni compte chargés ;
// dessin de points ; menus et clavier ; mouvement réduit ; captures.
import { axe, capture, expect, test } from "./fixtures";
import { horsEcran } from "./mise-en-page";

const CONCURRENTS = /WhatsApp|Signal|Telegram|iMessage|Threema|Olvid|SimpleX|\bSession\b|\bWire\b|Element|Messenger|[Cc]oncurren|[Cc]ompetitor|100\s*%/;

const LANGUES = [
  {
    lang: "fr-FR",
    path: "/",
    h1: "Parle librement. Ça s'efface.",
    h2: ["Ce que tu pourras faire", "Ce que nous voyons, et ce que nous ne voyons pas", "Trois étapes, et c'est prêt", "Tes questions"],
    voir: "Voir les fonctions",
    arrive: "L'app arrive sur iPhone et Android.",
    titre: "Shhgone · Messagerie chiffrée, sans numéro",
  },
  {
    lang: "en-US",
    path: "/en",
    h1: "Speak freely. It disappears.",
    h2: ["What you'll be able to do", "What we see, and what we don't", "Three steps and you're ready", "Your questions"],
    voir: "See the features",
    arrive: "The app is coming to iPhone and Android.",
    titre: "Shhgone · Encrypted messenger, no phone number",
  },
] as const;

for (const l of LANGUES)
  test.describe(l.lang, () => {
    test.use({ locale: l.lang });

    test("textes clés, titres, aucun concurrent ; rien d'un autre domaine, ni moteur, ni compte ; axe ; capture", async ({ page, shh, isMobile }) => {
      const requetes: string[] = [];
      page.on("request", (r) => requetes.push(r.url()));
      await page.goto(shh.origin + l.path);
      await expect(page).toHaveTitle(l.titre);
      await expect(page.locator("html")).toHaveAttribute("lang", l.lang.slice(0, 2));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(l.h1);
      await expect(page.locator("main h2")).toHaveText([...l.h2]);
      await expect(page.getByText(l.arrive, { exact: true })).toBeVisible();
      expect(await page.locator("main").innerText()).not.toMatch(CONCURRENTS);
      expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(/^https:\/\/shhgone\.com\//);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForLoadState("networkidle");
      const ailleurs = requetes.filter((u) => !u.startsWith(shh.origin + "/") && !/^(data|blob):/.test(u));
      expect(ailleurs).toEqual([]);
      expect(requetes.filter((u) => /\.wasm$|\/api\/account/i.test(u))).toEqual([]);
      expect(await horsEcran(page)).toEqual([]);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        expect(await axe(page), colorScheme).toEqual([]);
      }
      await page.evaluate(() => scrollTo(0, 0));
      await capture(page, `accueil-${l.lang}-${isMobile ? "telephone" : "ordinateur"}`);
    });

    test("« Voir les fonctions » descend aux fonctions, sans « # » ; une question s'ouvre et se ferme au clavier", async ({ page, shh }) => {
      await page.goto(shh.origin + l.path);
      await page.getByRole("button", { name: l.voir }).click();
      await expect(page.locator("#accueil-fonctions")).toBeFocused();
      await expect(page.locator("#accueil-fonctions")).toBeInViewport();
      expect(page.url()).toBe(shh.origin + l.path);
      const q = page.locator("#questions details").first();
      await q.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(q.locator("p")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(q.locator("p")).toBeHidden();
    });
  });

test("dessin : dessiné, caché aux lecteurs d'écran, puis immobile", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  const toile = page.locator("main canvas");
  await expect(toile).toHaveAttribute("aria-hidden", "true");
  const image = () => toile.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const vide = await toile.evaluate((c) => Object.assign(document.createElement("canvas"), { width: (c as HTMLCanvasElement).width, height: (c as HTMLCanvasElement).height }).toDataURL());
  await page.waitForTimeout(4500);
  const fin = await image();
  expect(fin).not.toBe(vide);
  await page.waitForTimeout(500);
  expect(await image()).toBe(fin);
});

test.describe("ordinateur", () => {
  test.use({ locale: "fr-FR" });
  test.skip(({ isMobile }) => isMobile, "menus de la barre du haut");

  test("menu Sécurité : « Ce que voit le serveur » descend à sa section, depuis une autre page aussi ; « Vérifier par toi-même » mène à /verify", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    const sec = page.getByRole("button", { name: "Sécurité" });
    const serveur = page.locator("[data-nav-item]").filter({ hasText: "Ce que voit le serveur" });
    await sec.click();
    await serveur.click();
    await expect(page.locator("#accueil-serveur")).toBeFocused();
    await expect(page.locator("#accueil-serveur")).toBeInViewport();
    await sec.click();
    await page.locator("[data-nav-item]").filter({ hasText: "Vérifier par toi-même" }).click();
    await expect(page).toHaveURL(shh.origin + "/verify");
    await sec.click();
    await serveur.click();
    await expect(page).toHaveURL(shh.origin + "/");
    await expect(page.locator("#accueil-serveur")).toBeFocused();
    expect(page.url()).not.toContain("#");
  });
});

test("texte à 200 % sur 320 px, toutes les questions ouvertes : aucun débordement", async ({ page, shh }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(shh.origin + "/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    for (const d of document.querySelectorAll("details")) d.open = true;
  });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await horsEcran(page)).toEqual([]);
  const deborde = await page.evaluate(() =>
    [...document.querySelectorAll(".accueil section *")]
      .filter((e) => getComputedStyle(e).overflowX === "visible" && !e.closest(".sr-only, svg"))
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
      .map((e) => `${e.tagName}.${(e as HTMLElement).className} ${e.scrollWidth} > ${e.clientWidth}`),
  );
  expect(deborde).toEqual([]);
});

test("mouvement réduit : dessin fixe dès l'arrivée, aucune animation, ni au chargement, ni au défilement", async ({ page, shh }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(shh.origin + "/");
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  const image = () => page.locator("main canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const debut = await image();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1500);
  expect(await image()).toBe(debut);
  expect(
    await page.evaluate(() =>
      document.getAnimations().filter((a) => !(a instanceof CSSTransition) || /transform|translate|scale|rotate|filter/.test(a.transitionProperty)).length,
    ),
  ).toBe(0);
});

test("contraste forcé : bouton bordé ; capture", async ({ page, shh, browserName, isMobile }) => {
  test.skip(browserName !== "chromium", "forcedColors : Chromium seulement");
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(shh.origin + "/");
  expect(await page.getByRole("button", { name: "Voir les fonctions" }).evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe("solid");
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
