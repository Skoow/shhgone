// Pages du compte sur téléphone (9 décembre) :
// - point C : le fond continu (.deux) va jusqu'au bas de <main>, sans bande du fond de nuit au
//   défilement (plus de pied de page sur les écrans de l'app depuis le 12 décembre) ;
// - point B : le formulaire commence à --haut-carte, comme les fenêtres et les cartes de message.
// Chromium et WebKit téléphone, thème sombre et clair. Captures test-results/captures/compte/.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { decodePng } from "./png";
import { allerSansRecharger, creerSalonInvitez, inscrireVite, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR" });
const SHOTS = fileURLToPath(new URL("../test-results/captures/compte/", import.meta.url));

test.describe("panneaux", () => {
  test.skip(({ isMobile }) => !isMobile, "téléphone seulement");
  for (const theme of ["dark", "light"] as const) {
    test(`fond continu jusqu'en bas et formulaire à --haut-carte (${theme})`, async ({ page, shh, browserName }) => {
      mkdirSync(SHOTS, { recursive: true });
      await page.emulateMedia({ colorScheme: theme });
      for (const chemin of ["/account/sign-up", "/account/sign-in"]) {
        await page.goto(shh.origin + chemin);
        await expect(page.locator("[data-panneaux]")).toBeVisible();
        const m = await page.evaluate(() => {
          const sonde = document.createElement("div");
          sonde.style.cssText = "position:fixed;top:0;height:var(--haut-carte)";
          document.body.append(sonde);
          const attendu = sonde.getBoundingClientRect().height;
          sonde.remove();
          const fond = document.querySelector("[data-panneaux]")!.getBoundingClientRect();
          const main = document.querySelector("main")!.getBoundingClientRect();
          const entete = document.querySelector(".top")!.getBoundingClientRect();
          const col = document.querySelector(".panneau .col")!.getBoundingClientRect();
          return { attendu, col: col.top, ecartBas: main.bottom - fond.bottom, ecartHaut: fond.top - entete.bottom };
        });
        expect(m.ecartBas, `${chemin} : bande sous le fond ${JSON.stringify(m)}`).toBe(0);
        expect(m.ecartHaut, `${chemin} : bande entre l'en-tête et le fond`).toBeLessThanOrEqual(0);
        expect(Math.abs(m.col - m.attendu), `${chemin} : formulaire à ${m.col}, attendu ${m.attendu}`).toBeLessThanOrEqual(1);
        // Capture prise au bas de la page défilée.
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.screenshot({ path: `${SHOTS}defile${chemin.replace(/\W+/g, "-")}-${theme}-${browserName}.png` });
      }
    });
  }
});

// Compte et cadre (audit visuel du 15 décembre : M6, M9, B11, B13, B16, focus d'une ligne de
// discussion), sur Chromium (authentificateur virtuel), téléphone (iPhone 13) et ordinateur
// (1440 × 900). Captures clair et sombre : test-results/captures/compte-cadre/.
const CADRE = fileURLToPath(new URL("../test-results/captures/compte-cadre/", import.meta.url));
const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
const APPAREILS = [
  { nom: "telephone", mobile: true, use: { ...iphone, deviceScaleFactor: 1 } },
  { nom: "ordinateur", mobile: false, use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false } },
];

async function captures(page: Page, nom: string): Promise<void> {
  mkdirSync(CADRE, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${CADRE}${nom}-${theme}.png` });
  }
  await page.emulateMedia({ colorScheme: null });
}

test.describe("compte et cadre", () => {
  test.use({ timezoneId: "Europe/Paris", actionTimeout: 30_000 });
  test.setTimeout(300_000);
  test.beforeEach(() => test.skip(test.info().project.name !== "chromium-desktop", "projet chromium-desktop seulement"));

  for (const a of APPAREILS) {
    test.describe(a.nom, () => {
      test.use(a.use);

      test(`fond_continu_page_longue, deconnexion_hors_barre_du_bas, titre sans carte, thème (${a.nom})`, async ({ page, shh }) => {
        await inscrireVite(page, shh.origin, a.mobile);
        await quitterCompteCree(page);
        await allerSansRecharger(page, "/account");
        await expect(page.locator("[data-profil]")).toBeVisible({ timeout: 30_000 });

        // B16 : plus de carte de titre ; « Compte » reste le titre lu (h1), sans être redit à l'écran.
        const h1 = page.getByRole("heading", { level: 1, name: "Compte", exact: true });
        await expect(h1).toHaveCount(1);
        await expect(page.locator("main .titre-bandeau")).toHaveCount(0);
        expect(await h1.evaluate((e) => e.parentElement!.getBoundingClientRect().height)).toBeLessThanOrEqual(1);

        // B13 : « Se déconnecter » dans le compte (téléphone), plus dans la barre du bas ; sur
        // ordinateur, le menu du pseudo le garde (une seule place par appareil).
        const sortie = page.locator("[data-compte-sortie]");
        await expect(page.locator("[data-tab-logout]")).toHaveCount(0);
        if (a.mobile) {
          await expect(page.locator("[data-tabbar]")).toBeVisible();
          await expect(page.locator("[data-tabbar]")).not.toContainText(/Déconnexion|Quitter/u);
          await expect(sortie).toBeVisible();
          await expect(sortie).toHaveText("Se déconnecter");
        } else await expect(sortie).toHaveCount(0);

        mkdirSync(CADRE, { recursive: true });
        // B11 : libellé « Thème » fixe, l'interrupteur dit l'état (pied de page ; l'accueil est une
        // page à part et les écrans de l'app n'ont pas de pied : page introuvable de l'app).
        await allerSansRecharger(page, "/page-inconnue");
        const theme = page.locator("footer[data-foot] [data-theme-toggle]");
        await expect(theme).toHaveRole("switch");
        await expect(theme.locator(".lib")).toHaveText("Thème");
        await page.emulateMedia({ colorScheme: "dark" });
        await expect(theme).toHaveAttribute("aria-checked", "true");
        await expect(theme.locator(".lib")).toHaveText("Thème");
        await page.emulateMedia({ colorScheme: "light" });
        await expect(theme).toHaveAttribute("aria-checked", "false");
        await theme.scrollIntoViewIfNeeded();
        for (const c of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: c });
          const b = (await theme.boundingBox())!;
          await page.screenshot({ path: `${CADRE}theme-${a.nom}-${c}.png`, clip: { x: b.x - 16, y: b.y - 16, width: b.width + 32, height: b.height + 32 } });
        }
        await page.emulateMedia({ colorScheme: null });
        await allerSansRecharger(page, "/account");

        // M6 : page plus haute que l'écran, défilée jusqu'au bas de <main> : le fond (nuit et aurore)
        // couvre encore tout l'écran.
        await page.locator('[data-onglet="sec-passkeys"]').click();
        await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 });
        const fond = await page.evaluate(() => {
          const main = document.querySelector("main")!;
          scrollTo(0, main.getBoundingClientRect().bottom + scrollY - innerHeight);
          const couvre = (s: string) => {
            const r = document.querySelector(s)!.getBoundingClientRect();
            return r.top <= 0 && r.left <= 0 && r.bottom >= innerHeight && r.right >= innerWidth;
          };
          return { defile: scrollY, night: couvre(".night"), aurora: couvre(".aurora") };
        });
        expect(fond.defile, "page plus haute que l'écran").toBeGreaterThan(200);
        expect(fond, "fond sous le bas de l'écran").toMatchObject({ night: true, aurora: true });
        await captures(page, `compte-bas-${a.nom}`);
        await page.setViewportSize(a.use.viewport);
        await page.evaluate(() => scrollTo(0, 0));
        await (a.mobile ? page.locator("[data-compte-retour]") : page.locator('[data-onglet="sec-capacites"]')).click();
        if (a.mobile) await expect(sortie).toBeVisible();
        await captures(page, `compte-${a.nom}`);
        if (a.mobile) {
          await page.locator('[data-onglet="sec-capacites"]').click();
          await captures(page, "capacites-telephone");
          await page.locator("[data-compte-retour]").click();
        }

        if (a.mobile) {
          await sortie.click();
          await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter", exact: true }).click();
          await expect(page).toHaveURL(/\/account\/sign-in$/u, { timeout: 30_000 });
          await expect(page.locator("[data-tabbar]")).toHaveCount(0);
        }
        expect(await axe(page)).toEqual([]);
      });

      test(`focus_visible_ligne_discussion et ligne sans aperçu sur une ligne (${a.nom})`, async ({ page, shh }) => {
        await inscrireVite(page, shh.origin, a.mobile);
        await quitterCompteCree(page);
        await allerSansRecharger(page, "/room/new");
        await creerSalonInvitez(page);
        if (a.mobile) await allerSansRecharger(page, "/rooms");
        const ligne = page.locator("[data-share-card]").first();
        await expect(ligne).toBeVisible({ timeout: 30_000 });

        // Aucun message : pas de deuxième ligne vide, le nom au milieu de la pastille.
        await expect(ligne.locator("[data-salon-apercu]")).toHaveCount(0);
        const m = await ligne.evaluate((li) => {
          const c = (s: string) => {
            const r = li.querySelector(s)!.getBoundingClientRect();
            return r.top + r.height / 2;
          };
          return c(".nom") - c(".pastille");
        });
        expect(Math.abs(m)).toBeLessThanOrEqual(2);

        // Focus clavier : l'anneau de l'accent se voit tout autour de la ligne (rien ne le couvre).
        const ouvrir = ligne.locator("[data-room-open]");
        await ouvrir.focus();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Tab");
        await expect(ouvrir).toBeFocused();
        // L'anneau s'accroche en 180 ms (base.css, focus-snap) : mesuré une fois posé.
        await ouvrir.evaluate((b) => Promise.all(b.getAnimations().map((x) => x.finished)));
        // Pixels de la capture : la couleur de l'anneau au milieu de chacun des quatre côtés.
        const r = (await ouvrir.boundingBox())!;
        const couleur = (await ouvrir.evaluate((b) => getComputedStyle(b).outlineColor)).match(/\d+/gu)!.map(Number);
        const img = decodePng(await page.screenshot({ clip: { x: r.x - 6, y: r.y - 6, width: r.width + 12, height: r.height + 12 } }));
        const proche = (x: number, y: number) => {
          const i = (Math.round(y) * img.w + Math.round(x)) * img.ch;
          return Math.abs(img.px[i]! - couleur[0]!) + Math.abs(img.px[i + 1]! - couleur[1]!) + Math.abs(img.px[i + 2]! - couleur[2]!) < 60;
        };
        const bande = (x: (d: number) => number, y: (d: number) => number) => [...Array(13).keys()].some((d) => proche(x(d), y(d)));
        const cx = img.w / 2;
        const cy = img.h / 2;
        expect({
          haut: bande(() => cx, (d) => d),
          bas: bande(() => cx, (d) => img.h - 1 - d),
          gauche: bande((d) => d, () => cy),
          droite: bande((d) => img.w - 1 - d, () => cy),
        }).toEqual({ haut: true, bas: true, gauche: true, droite: true });
        await captures(page, `ligne-focus-${a.nom}`);
      });
    });
  }
});
