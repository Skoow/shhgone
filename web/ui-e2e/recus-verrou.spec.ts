// Verrou des listes étendu à « Reçus » (D42-79, décision du propriétaire du 3 décembre) : réglage
// séparé, désactivé par défaut ; depuis « Reçus », « Activer » pose le verrou (même code que
// « Salons ») et masque aussi « Reçus » ; verrouillé : ni cartes, ni « Rouvrir », ni nombre ;
// rechargement : toujours verrouillé ; un seul déverrouillage vaut pour Salons et Reçus ; mauvais
// code refusé. Rien n'est envoyé au serveur. Vrai binaire Go, site avec compte (comptes-site.ts),
// passkey de l'authentificateur virtuel de Chromium. Captures téléphone 390×844 :
// test-results/captures/recus-verrou-*.png.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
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

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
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
}

test("Reçus verrouillés (D42-79) : activé depuis Reçus, masqués sans le code, rechargement, un seul déverrouillage pour Salons et Reçus ; captures 390×844", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  page.on("dialog", (d) => void d.accept());
  const sans = await sendShare(page, shh.origin + "/send", { text: "Adresse.", title: `Adresse ${r}`, opens: 2, protect: false });

  const ctx = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 390, height: 844 } });
  try {
    const p = await ctx.newPage();
    const requetes: string[] = [];
    await inscrire(p, shh.origin, `Verr${r.slice(0, 3)}`);
    await p.goto(sans.link);
    await openButton(p).click();
    await expect(contenu(p)).toBeVisible({ timeout: 30_000 });

    // --- Désactivé par défaut : la liste est visible, le réglage proposé -------------------------
    await p.goto(shh.origin + "/shares");
    await p.locator("[data-vue=recu]").click();
    await expect(cartes(p)).toHaveCount(1);
    const rangee = p.locator("[data-lock-recus]");
    await expect(rangee).toHaveAttribute("data-lock-recus", "off");
    await expect(rangee).toContainText("Verrouiller la liste des reçus");
    mkdirSync(CAPTURES, { recursive: true });
    await p.screenshot({ path: `${CAPTURES}/recus-verrou-1-desactive-390.png`, fullPage: true });

    // --- Activer depuis Reçus : même code que Salons ; Reçus verrouillés aussi --------------------
    p.on("request", (q) => {
      if (q.url().startsWith(shh.origin + "/api/")) requetes.push(q.url());
    });
    await rangee.getByRole("button", { name: "Activer", exact: true }).click();
    await expect(p.locator("[data-lock-recus-note]")).toHaveText("Le même code verrouille aussi la liste « Salons ».");
    await p.locator("input[data-lock-new]").fill("4826");
    await p.locator("input[data-lock-new2]").fill("4826");
    await p.screenshot({ path: `${CAPTURES}/recus-verrou-2-choix-390.png`, fullPage: true });
    await bouton(p, "Activer le verrou").click();
    await expect(p.locator("[data-lock-recus]")).toHaveAttribute("data-lock-recus", "on");
    await expect(cartes(p)).toHaveCount(1);
    await expect(p.locator("[data-vue=recu]")).toHaveText("Reçus (1)");
    expect(await axe(p)).toEqual([]);
    await p.screenshot({ path: `${CAPTURES}/recus-verrou-3-ouvert-390.png`, fullPage: true });

    // --- Verrouiller maintenant : ni cartes, ni « Rouvrir », ni nombre -----------------------------
    await bouton(p, "Verrouiller maintenant").click();
    await expect(p.locator("[data-recus-locked]")).toBeVisible();
    await expect(p.getByRole("heading", { name: "La liste des reçus est verrouillée" })).toBeVisible();
    await expect(cartes(p)).toHaveCount(0);
    await expect(p.locator("[data-recu-open]")).toHaveCount(0);
    await expect(p.locator("[data-vue=recu]")).toHaveText("Reçus");
    expect(await p.locator("main").innerText()).not.toContain(`Adresse ${r}`);
    expect(await p.locator("main").innerHTML()).not.toContain(sans.link.slice(sans.link.indexOf("#")));
    expect(await axe(p)).toEqual([]);
    await p.screenshot({ path: `${CAPTURES}/recus-verrou-4-verrouille-390.png`, fullPage: true });
    // « Envoyés » reste visible.
    await p.locator("[data-vue=envoi]").click();
    await expect(p.locator("[data-recus-locked]")).toHaveCount(0);

    // --- Rechargement : toujours verrouillé ; Salons aussi -----------------------------------------
    await p.reload();
    await p.locator("[data-vue=recu]").click();
    await expect(p.locator("[data-recus-locked]")).toBeVisible();
    await expect(cartes(p)).toHaveCount(0);
    await aller(p, "/rooms");
    await expect(p.locator("[data-rooms-locked]")).toBeVisible();
    await aller(p, "/shares");
    await p.locator("[data-vue=recu]").click();

    // --- Mauvais code refusé ; bon code : Reçus, puis Salons sans le redemander --------------------
    await p.locator("[data-recus-locked] input[data-lock-code]").fill("1111");
    await bouton(p, "Déverrouiller").click();
    await expect(p.locator("[data-recus-locked]")).toContainText("Code incorrect");
    await expect(cartes(p)).toHaveCount(0);
    await p.screenshot({ path: `${CAPTURES}/recus-verrou-5-mauvais-code-390.png`, fullPage: true });
    await p.locator("[data-recus-locked] input[data-lock-code]").fill("4826");
    await bouton(p, "Déverrouiller").click();
    await expect(cartes(p)).toHaveCount(1);
    await expect(cartes(p).locator("[data-recu-open]")).toBeVisible();
    await aller(p, "/rooms");
    await expect(p.locator("[data-rooms-locked]")).toHaveCount(0);
    await expect(p.locator("[data-shares-empty]")).toBeVisible();

    // Rien n'a été demandé au serveur pour le verrou (aucune route du verrou n'existe).
    expect(requetes.filter((u) => /lock|verrou/i.test(u))).toEqual([]);
  } finally {
    await ctx.close();
  }
});
