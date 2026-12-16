// « Mes capacités » (D42-82, simplifiées par D42-87 et D42-89, décisions du 3 décembre) contre le
// vrai serveur (site à compte, paiement activé) : des barres de quota (9 décembre ; avant, deux cadrans) qui montrent ce qui est utilisé
// (partages du jour de la connexion en Gratuit, lus sans session ; Go du mois en Pro, estimés sur
// l'appareil ; salons ouverts, lus dans GET /api/account), les limites fixes en pastilles et
// plus de comparatif des offres (5 décembre) ; plus aucun compteur retiré (données du jour,
// nouveaux salons par jour ou par mois). Aussi le petit cadran de la page d'envoi et celui de la
// page Salons. Captures à 390 px de large : test-results/captures/capacites/.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { axe, captureOf, expect, test as base } from "./fixtures";
import { siteComptes } from "./comptes-site";
import { allerSansRecharger, confirmerSalons, inscrireVite, quitterCompteCree } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: { width: 390, height: 844 } });
test.setTimeout(240_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "passkey par l'authentificateur virtuel de Chromium (CDP) ; largeur de téléphone posée par le test");

const SHOTS = fileURLToPath(new URL("../test-results/captures/capacites/", import.meta.url));
const val = (page: Page, id: string) => page.locator(`[data-cap="${id}"] [data-cap-val]`);
const quota = (page: Page, id: string) => page.locator(`[data-capacites] [data-quota="${id}"]`);
const qval = (page: Page, id: string) => quota(page, id).locator("[data-quota-val]");
const barre = (page: Page, id: string) => quota(page, id).getByRole("progressbar");

/** Capture d'un bloc à 390 px, sans débordement horizontal. */
async function capture(l: Locator, nom: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  expect(await l.page().evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await l.scrollIntoViewIfNeeded();
  await l.page().waitForTimeout(300);
  await captureOf(l, { path: `${SHOTS}${nom}-390.png` });
}

test("Gratuit : barres de quota (Envois du jour, Discussions créées aujourd'hui, Fichiers des discussions ; 9 décembre), pastilles ; page d'envoi et création d'un salon ; captures", async ({ page, shh }) => {
  await inscrireVite(page, shh.origin, false);
  await quitterCompteCree(page);
  const jour: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/shares/day-left" && jour.push(JSON.stringify(r.headers()))));
  await allerSansRecharger(page, "/account");
  await page.locator('[data-onglet="sec-capacites"]').click(); // téléphone : la liste des sections d'abord (12 décembre)
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "free");
  await expect(page.locator("[data-capacites] [data-quota]")).toHaveCount(3);
  await expect(page.locator("[data-cadran]")).toHaveCount(0);
  // Plafond réel du jour dit par le serveur (campagne d'essais du 6 décembre, ENVOI-1, COMPTE-4) :
  // le serveur d'essai a 4 Gio de stockage (e2e/server.ts), sa part équitable est 4 Gio / 8 =
  // 0,5 Go ; rien n'a été envoyé : barre de l'utilisé à 0 sur 0,5 Go.
  await expect(qval(page, "jour")).toHaveText(/^0\sGo sur 0,5\sGo$/u);
  await expect(barre(page, "jour")).toHaveAttribute("aria-valuenow", "0");
  await expect(barre(page, "jour")).toHaveAttribute("aria-valuemax", "0.5");
  // Aucun salon créé aujourd'hui : 0 sur 1 ; fichiers des salons : la limite seule.
  await expect(qval(page, "salons")).toHaveText("0 sur 1");
  await expect(qval(page, "pieces")).toHaveText(/^2\sGo au total$/u);
  await expect(barre(page, "pieces")).toHaveCount(0);
  // Plus de pastille « Ouvertures » (identiques dans toutes les offres, retirée le 5 décembre) ;
  // plus de ligne « Salons » en Basique (10 décembre : la barre « Discussions créées aujourd'hui » le dit).
  await expect(page.locator("[data-cap]")).toHaveCount(4);
  await expect(val(page, "salons")).toHaveCount(0);
  await expect(val(page, "ouvertures")).toHaveCount(0);
  await expect(val(page, "taille")).toHaveText(/^2\sGo$/u);
  await expect(val(page, "duree")).toHaveText(/^24\sh$/u);
  // OFFRES-20 (campagne d'essais du 6 décembre) : 20 places par salon pour toutes les offres (SALONS).
  await expect(val(page, "places")).toHaveText("20");
  await expect(val(page, "appels")).toHaveText(/^2\smin$/u);
  const sec = page.locator('section[aria-labelledby="sec-capacites"]');
  await expect(sec).not.toContainText(/Données du jour|salons du mois|nouveaux salons/iu);
  await expect(page.locator("[data-cap-cmp]")).toHaveCount(0); // plus de comparatif (5 décembre)
  // Reste du jour demandé sans session (aucun lien entre le compte et cette lecture).
  expect(jour.length).toBeGreaterThan(0);
  for (const h of jour) expect(h.toLowerCase()).not.toContain("x-shh-session");
  expect(await axe(page)).toEqual([]);
  await capture(sec, "capacites-gratuit");

  // Page d'envoi : barre fine « Envois du jour » dans le cadre « Votre offre » (style A).
  await allerSansRecharger(page, "/send");
  const offre = page.locator("[data-current-offer]").filter({ visible: true });
  const mEnvoi = offre.locator("[data-envoi-quotas] [data-quota=jour]").getByRole("progressbar", { name: "Envois du jour" });
  await expect(mEnvoi).toHaveAttribute("aria-valuenow", "0");
  await expect(mEnvoi).toHaveAttribute("aria-valuetext", /^0\sGo sur 0,5\sGo$/u);
  await expect(offre.locator("[data-quota=mois]")).toHaveCount(0);
  await expect(offre.locator(".lim")).toHaveText("2 Go · 24 h · 10 ouvertures");
  expect(await axe(page)).toEqual([]);
  await capture(offre, "envoi-cadran");

  // Création d'un salon (gratuit seulement) : barres « Discussions créés aujourd'hui » et « Fichiers des salons ».
  await allerSansRecharger(page, "/rooms");
  await confirmerSalons(page);
  await page.getByRole("link", { name: "Nouvelle discussion", exact: true }).click();
  const qs = page.locator("[data-salon-quotas]");
  await expect(qs.locator("[data-quota]")).toHaveCount(2);
  await expect(qs.getByRole("progressbar", { name: "Discussions créées aujourd'hui" })).toHaveAttribute("aria-valuetext", "0 sur 1");
  await expect(page.locator("main")).not.toContainText("Discussion disponible");
  expect(await axe(page)).toEqual([]);
  await capture(qs, "salon-quotas");
});

test("Pro (accès offert) : Envois du mois estimés sur l'appareil, du jour, fichiers des salons ; limites Pro ; capture", async ({ page, shh }) => {
  await passOffert(page, shh, 30720, 365); // 300 Go (jetons de 10 Mo, D42-97)
  await inscrireVite(page, shh.origin, false);
  await quitterCompteCree(page);
  const statut: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/payment/status" && statut.push(r.method())));
  await allerSansRecharger(page, "/account");
  await page.locator('[data-onglet="sec-capacites"]').click(); // téléphone : la liste des sections d'abord (12 décembre)
  await expect(page.locator("[data-capacites]")).toHaveAttribute("data-capacites", "pro");
  await expect(page.locator("[data-capacites] [data-quota]")).toHaveCount(3);
  await expect(barre(page, "mois")).toHaveAttribute("aria-valuemax", "300");
  await expect(barre(page, "mois")).toHaveAttribute("aria-valuenow", "0");
  await expect(qval(page, "mois")).toHaveText(/^0\sGo sur 300\sGo$/u);
  await expect(quota(page, "mois")).toContainText("Rechargé le ");
  await expect(qval(page, "jour")).toHaveText(/^30\sGo par jour$/u);
  await expect(qval(page, "pieces")).toHaveText(/^10\sGo au total$/u);
  await expect(val(page, "salons")).toHaveText("Illimité");
  await expect(val(page, "taille")).toHaveText(/^20\sGo$/u);
  await expect(val(page, "duree")).toHaveText(/^7\sjours$/u);
  await expect(val(page, "ouvertures")).toHaveCount(0);
  // OFFRES-20 (campagne d'essais du 6 décembre) : 20 places par salon pour toutes les offres (SALONS).
  await expect(val(page, "places")).toHaveText("20");
  await expect(val(page, "appels")).toHaveText("Illimité"); // D42-111 : appels sans limite avec Plus et Pro
  await expect(page.locator("[data-cap-go-note]")).toHaveText("Go restants estimés sur cet appareil.");
  expect(statut).toEqual([]); // jamais d'état du pass demandé depuis la page Compte
  expect(await axe(page)).toEqual([]);
  await capture(page.locator('section[aria-labelledby="sec-capacites"]'), "capacites-pro");
});

// Audit visuel M5 et M9 (15 décembre) : une seule grille, libellé à gauche, valeur alignée à
// droite, barre pleine largeur sous la ligne ; « Appels » au même format que « Places », la
// précision dans le « i » ; bord droit de la section aligné sur la carte du profil (ordinateur).
test("capacites_valeurs_alignees", async ({ page, shh }) => {
  await inscrireVite(page, shh.origin, false);
  await quitterCompteCree(page);
  await allerSansRecharger(page, "/account");
  await page.locator('[data-onglet="sec-capacites"]').click(); // téléphone : la liste des sections d'abord (12 décembre)
  await expect(qval(page, "jour")).toHaveText(/Go sur/u, { timeout: 30_000 });
  for (const largeur of [390, 1440]) {
    await page.setViewportSize({ width: largeur, height: 900 });
    const m = await page.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect();
      const sec = document.querySelector('section[aria-labelledby="sec-capacites"]')!;
      const lignes = [...sec.querySelectorAll("[data-quota], [data-cap]")];
      return {
        valeurs: [...sec.querySelectorAll("[data-quota-val], [data-cap-val]")].map((v) => Math.round(r(v).right)),
        libelles: lignes.map((l) => Math.round(r(l.querySelector(".lib, .pl")!).left)),
        barres: [...sec.querySelectorAll("[role=progressbar]")].map((b) => [Math.round(r(b).left), Math.round(r(b).right)]),
        appels: Math.round(r(sec.querySelector('[data-cap="appels"]')!).height),
        places: Math.round(r(sec.querySelector('[data-cap="places"]')!).height),
        sec: Math.round(r(sec).right),
        largeur: Math.round(r(sec).width),
        profil: Math.round(r(document.querySelector("[data-profil]")!).right),
      };
    });
    expect(m.largeur, "section affichée").toBeGreaterThan(300);
    const [droite] = m.valeurs;
    const [gauche] = m.libelles;
    for (const v of m.valeurs) expect(Math.abs(v - droite!), `valeurs ${largeur} ${JSON.stringify(m)}`).toBeLessThanOrEqual(1);
    for (const l of m.libelles) expect(Math.abs(l - gauche!), `libellés ${largeur} ${JSON.stringify(m)}`).toBeLessThanOrEqual(1);
    expect(m.barres.length).toBeGreaterThan(0);
    for (const [g, d] of m.barres) expect([Math.abs(g! - gauche!) <= 1, Math.abs(d! - droite!) <= 1], `barres ${largeur} ${JSON.stringify(m)}`).toEqual([true, true]);
    expect(m.appels, "Appels sur une ligne, comme Places").toBe(m.places);
    if (largeur === 1440) expect(Math.abs(m.sec - m.profil), `bord droit ${JSON.stringify(m)}`).toBeLessThanOrEqual(1);
  }
  await expect(val(page, "appels")).toHaveText(/^2\smin$/u);
  await expect(page.locator("[data-cap-appels-info]")).toHaveText(/^Par discussion, partagées entre les membres, puis 30\smin d'attente après leur fin\.$/u);
});
