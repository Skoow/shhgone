// Verrou d'ouverture (décision du propriétaire du 16 décembre ; app/verrou.svelte.ts) : il remplace
// l'effacement de la clé des Salons après 60 min. Vrai binaire Go, site avec compte (comptes-site.ts),
// passkey de l'authentificateur virtuel de Chromium (CDP), avec PRF. Prouve, sur téléphone (iPhone 13)
// et sur ordinateur (1440×900) :
// - inscription : ni écran verrouillé ni seconde demande de passkey, la liste de Salons est ouverte (M4) ;
// - réglage dans le compte : interrupteur et cinq délais, actif et 5 min par défaut ;
// - page rechargée : écran verrouillé, un seul bouton « Déverrouiller », « Se déconnecter » dans le
//   « i », la phrase « Sur ordinateur… » seulement sur ordinateur ; au geste, seulement reauth/finish ;
// - arrière-plan : 5 min moins 10 s, rien ; 5 min, verrouillé ;
// - désactiver demande la passkey, et le verrou ne revient plus au rechargement.
// Captures clair et sombre : test-results/captures/verrou/.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { inscrireVite, quitterCompteCree } from "./inscription-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures/verrou/", import.meta.url));
const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
// Une fois, sur Chromium (authentificateur virtuel) ; les deux appareils sont posés ici.
test.beforeEach(() => test.skip(test.info().project.name !== "chromium-desktop", "projet chromium-desktop seulement"));

const ecran = (page: Page) => page.locator("[data-verrou]");
/** Page cachée ou revenue (événement du navigateur simulé). */
const cacher = (page: Page, cachee: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, cachee);
const aller = (page: Page, chemin: string) =>
  page.evaluate((c) => {
    history.pushState(null, "", c);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);

async function captures(page: Page, nom: string): Promise<void> {
  mkdirSync(CAPTURES, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.screenshot({ path: `${CAPTURES}${nom}-${theme}.png` });
  }
  await page.emulateMedia({ colorScheme: null });
}

const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
const APPAREILS = [
  { nom: "telephone", mobile: true, use: { ...iphone, deviceScaleFactor: 1 } },
  { nom: "ordinateur", mobile: false, use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false } },
];

for (const a of APPAREILS) {
  test.describe(a.nom, () => {
    test.use(a.use);

    test(`verrou d'ouverture : inscription sans seconde passkey, réglage, écran verrouillé, retour après 5 min (${a.nom})`, async ({ page, shh }) => {
      const requetes: string[] = [];
      page.on("request", (q) => {
        if (q.url().startsWith(shh.origin + "/api/")) requetes.push(`${q.method()} ${new URL(q.url()).pathname} ${q.postData() ?? ""}`);
      });
      const reauth = () => requetes.filter((r) => r.includes("/api/account/reauth/"));

      // --- Inscription : la passkey vient de servir, rien n'est redemandé (M4) --------------------
      await inscrireVite(page, shh.origin, a.mobile);
      await quitterCompteCree(page);
      requetes.length = 0;
      await aller(page, "/rooms");
      await expect(page.locator("[data-shares-page=salon] [data-shares-empty], [data-shares-page=salon] [data-share-card]").first()).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("[data-rooms-confirm]")).toHaveCount(0);
      await expect(ecran(page)).toHaveCount(0);
      expect(reauth()).toEqual([]);

      // --- Réglage dans le compte : interrupteur et cinq délais ------------------------------------
      await aller(page, "/account");
      await page.locator('[data-onglet="sec-passkeys"]').click();
      const reglage = page.locator("[data-verrou-reglage]");
      await expect(reglage).toBeVisible({ timeout: 30_000 });
      const inter = reglage.getByRole("switch", { name: "Verrouiller l'app" });
      await expect(inter).toHaveAttribute("aria-checked", "true");
      const delais = reglage.getByRole("radiogroup", { name: "Verrouiller après" }).getByRole("radio");
      await expect(delais).toHaveCount(5);
      expect(await reglage.locator("label").allInnerTexts()).toEqual(["Immédiat", "1\u00a0min", "5\u00a0min", "15\u00a0min", "1\u00a0h"]);
      await expect(reglage.getByRole("radio", { name: /^5\s+min$/ })).toBeChecked();
      await reglage.scrollIntoViewIfNeeded();
      await captures(page, `reglage-${a.nom}`);

      // --- Page rechargée : écran verrouillé ---------------------------------------------------------
      // Horloge de la page simulée (elle avance normalement) pour l'arrière-plan plus bas.
      await page.clock.install({ time: Date.now() });
      await page.goto(shh.origin + "/rooms");
      await expect(ecran(page)).toBeVisible({ timeout: 30_000 });
      await expect(ecran(page).getByRole("heading", { level: 1 })).toHaveText("Shhgone est verrouillé");
      const go = page.locator("button[data-verrou-go]");
      await expect(go).toHaveText("Déverrouiller");
      await expect(go).toBeEnabled({ timeout: 30_000 });
      // Un seul bouton ; « Se déconnecter » dans le « i ».
      await expect(ecran(page).locator("button:not([data-verrou-sortir])").filter({ visible: true })).toHaveCount(1);
      const info = ecran(page).locator("[data-verrou-info]");
      await expect(info.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
      if (a.mobile) await expect(info).not.toContainText("Sur ordinateur");
      else await expect(info).toContainText("Sur ordinateur");
      expect(await axe(page)).toEqual([]);
      await captures(page, `verrouille-${a.nom}`);
      // « Se déconnecter » demande confirmation ; annulé, l'écran reste.
      await info.getByRole("button", { name: "Se déconnecter" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Annuler" }).click();
      await expect(go).toBeVisible();

      // --- Un geste : seulement reauth/finish, sans sortie PRF ---------------------------------------
      requetes.length = 0;
      await go.click();
      await expect(ecran(page)).toHaveCount(0, { timeout: 30_000 });
      expect(requetes[0]).toContain("/api/account/reauth/finish");
      for (const r of requetes) expect(r).not.toMatch(/"results"|hmacGetSecret/);
      await expect(page.locator("[data-rooms-confirm]")).toHaveCount(0);

      // --- Arrière-plan : 5 min moins 10 s, rien ; 5 min, verrouillé ------------------------------------
      await cacher(page, true);
      await page.clock.fastForward("04:50");
      await cacher(page, false);
      await expect(ecran(page)).toHaveCount(0);
      await cacher(page, true);
      await page.clock.fastForward("05:00");
      await cacher(page, false);
      await expect(ecran(page)).toBeVisible();
      await expect(go).toBeEnabled({ timeout: 30_000 });
      await go.click();
      await expect(ecran(page)).toHaveCount(0, { timeout: 30_000 });

      // --- Désactiver demande la passkey ; le verrou ne revient plus -----------------------------------
      await aller(page, "/account");
      await page.locator('[data-onglet="sec-passkeys"]').click();
      requetes.length = 0;
      await inter.click();
      await expect(inter).toHaveAttribute("aria-checked", "false", { timeout: 30_000 });
      await expect.poll(() => reauth().some((r) => r.startsWith("POST /api/account/reauth/finish"))).toBe(true);
      await expect(reglage.getByRole("radio", { name: /^5\s+min$/ })).toBeDisabled();
      await page.goto(shh.origin + "/rooms");
      await expect(page.locator("[data-shares-page=salon] [data-shares-empty], [data-shares-page=salon] [data-share-card]").first()).toBeVisible({ timeout: 30_000 });
      await expect(ecran(page)).toHaveCount(0);
    });
  });
}
