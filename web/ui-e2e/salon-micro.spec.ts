// Bouton micro du salon, façon messagerie (demande du 4 décembre, point 21 ; Micro.svelte) :
// vrai binaire Go avec salon et compte (comptes-site.ts, comme salon4.spec.ts), faux micro de
// Chromium. Vérifie : plus de fenêtre « enregistrer un vocal » ; clic simple → enregistrement
// verrouillé dans la ligne de saisie (point rouge, durée qui défile, onde vivante), focus sur
// « Envoyer le message vocal », envoi ; clavier (Entrée démarre, Échap annule, Espace puis Entrée
// envoie) ; maintien à la souris puis relâché → envoyé ; téléphone (touches réelles) : maintien
// avec « Glisser pour annuler », glisser au bout → annulé, toucher une fois → verrouillé (le clic
// qui suit le toucher n'envoie rien), Supprimer ; micro éteint après chaque fin ; refus du micro :
// message clair ; aucun défilement horizontal à 360, 390 et 1440 px. Captures
// test-results/captures/salon-micro-*.png. Chromium seulement (passkey, faux micro).
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { quitterCompteCree } from "./inscription-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const local = process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {};

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
  actionTimeout: 30_000,
  launchOptions: { ...local, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  permissions: ["microphone"],
});
test.setTimeout(300_000);
// Deux gardes : `browserName` (option du worker) est lu avant toute création de contexte ;
// `isMobile` (option du test) fait d'abord monter les fixtures automatiques du test (contexte),
// donc le navigateur : sous WebKit, celui-ci serait lancé avec le chemin et les options de
// Chromium ci-dessus et échouerait avant même le saut.
test.skip(({ browserName }) => browserName !== "chromium", "salon-micro.spec.ts : Chromium seulement (passkey, faux micro)");
test.skip(({ isMobile }) => isMobile, "salon-micro.spec.ts : Chromium ordinateur (les téléphones ouvrent leur propre contexte)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const micro = (page: Page) => zone(page).getByRole("button", { exact: true, name: "Message vocal" });
const panneau = (page: Page) => page.locator("[data-enregistreur]");
const envoyer = (page: Page) => zone(page).getByRole("button", { exact: true, name: "Envoyer le message vocal" });
const vocaux = (page: Page) => page.getByRole("log").locator("audio");

async function photo(page: Page, nom: string): Promise<void> {
  mkdirSync(CAPTURES, { recursive: true });
  await page.screenshot({ path: `${CAPTURES}/salon-micro-${nom}.png` });
}

/** Pistes du micro ouvertes par la page et encore vivantes (getUserMedia espionné). */
async function espion(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __pistes: MediaStreamTrack[] };
    w.__pistes = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await gum(c);
      w.__pistes.push(...s.getTracks());
      return s;
    };
  });
}
const microOuvert = (page: Page) => page.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.filter((t) => t.readyState === "live").length);

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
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

async function rejoindre(page: Page, lien: string, mdp: string, pseudo: string): Promise<void> {
  await page.goto(lien);
  await champ(page, "Mot de passe de la discussion").fill(mdp);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await expect(titre(page, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(page, "Pseudonyme pour cette discussion").fill(pseudo);
  await bouton(page, "Entrer dans la discussion").click();
  await expect(page.getByRole("log")).toBeVisible();
}

async function sansDefilementHorizontal(page: Page, w: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
}

test("bouton micro façon messagerie : maintenir, toucher, glisser, clavier, refus", async ({ page, shh, browser }) => {
  await espion(page);
  await inscrire(page, shh.origin, `Camille${randomBytes(1).toString("hex")}`);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(page.getByRole("log")).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);

  // --- Ordinateur, 1440 px : clic simple → verrouillé dans la ligne, plus de fenêtre ---------------
  await micro(page).click();
  await expect(panneau(page)).toHaveAttribute("data-enregistreur", "enregistre");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("[data-recorder]")).toHaveCount(0);
  await expect(envoyer(page)).toBeFocused();
  await expect(page.locator("[data-duree]")).toHaveText(/^0:0[1-9]$/u, { timeout: 5_000 }); // la durée défile
  await expect(page.locator("[data-onde] .b")).not.toHaveCount(0);
  await expect(page.locator("[role=timer]")).toHaveAttribute("aria-label", /^Durée : 0:\d\d$/u);
  await sansDefilementHorizontal(page, 1440);
  // I1 (9 décembre) : pilule du chrono et de l'onde, puis Supprimer, Pause et Envoyer dessous ;
  // la pause arrête le chrono, la reprise le relance. Aucun bouton « vue unique ».
  const pause = panneau(page).getByRole("button", { exact: true, name: "Mettre l'enregistrement en pause" });
  await expect(panneau(page).locator(".commandes button")).toHaveCount(3);
  await pause.click();
  await expect(panneau(page)).toHaveAttribute("data-enregistreur", "pause");
  const fige = await page.locator("[data-duree]").textContent();
  await page.waitForTimeout(1_200);
  await expect(page.locator("[data-duree]")).toHaveText(fige!);
  await panneau(page).getByRole("button", { exact: true, name: "Reprendre l'enregistrement" }).click();
  await expect(panneau(page)).toHaveAttribute("data-enregistreur", "enregistre");
  await photo(page, "1440-verrouille");
  await envoyer(page).click();
  await expect(panneau(page)).toHaveCount(0);
  await expect(vocaux(page)).toHaveCount(1, { timeout: 30_000 });
  await expect(micro(page)).toBeFocused();
  await expect.poll(() => microOuvert(page)).toBe(0);
  // I2, I3 : la bulle du vocal (pastille, ▶, onde à curseur, durée) ; l'écoute change la pastille
  // en bouton de vitesse et ▶ en ⏸ ; le curseur a le rôle slider et se règle aux flèches.
  const bv = page.getByRole("log").locator("[data-vocal]").first();
  const curseur = bv.getByRole("slider", { name: "Position dans le message vocal" });
  await expect(curseur).toHaveAttribute("aria-valuetext", /^0:00 sur 0:0[1-9]$/u, { timeout: 30_000 });
  await expect(bv.locator("[data-vocal-duree]")).toHaveText(/^0:0[1-9]$/u);
  await expect(bv.locator(".auteur")).toBeVisible();
  await bv.getByRole("button", { exact: true, name: "Écouter le message vocal" }).click();
  await expect(bv.getByRole("button", { exact: true, name: "Mettre le message vocal en pause" })).toBeVisible();
  await expect(bv.locator("[data-vocal-vitesse]")).toHaveText("1×");
  await bv.locator("[data-vocal-vitesse]").click();
  await expect(bv.locator("[data-vocal-vitesse]")).toHaveText("1,5×");
  await bv.getByRole("button", { exact: true, name: "Mettre le message vocal en pause" }).click();
  await curseur.focus();
  await page.keyboard.press("ArrowRight");
  await expect(curseur).not.toHaveAttribute("aria-valuenow", "0");
  await bv.scrollIntoViewIfNeeded();
  await photo(page, "1440-bulle-vocal");

  // --- Clavier : Entrée démarre, Échap annule (rien n'est envoyé), Espace puis Entrée envoie ------
  await micro(page).focus();
  await page.keyboard.press("Enter");
  await expect(panneau(page)).toHaveAttribute("data-enregistreur", "enregistre");
  await expect(envoyer(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panneau(page)).toHaveCount(0);
  await expect(micro(page)).toBeFocused();
  await expect.poll(() => microOuvert(page)).toBe(0);
  await page.keyboard.press("Space");
  await expect(envoyer(page)).toBeFocused();
  await page.waitForTimeout(1_000);
  await page.keyboard.press("Enter");
  await expect(panneau(page)).toHaveCount(0);
  await expect(page.getByRole("log").locator("li").filter({ has: page.locator("audio") })).toHaveCount(2, { timeout: 30_000 });

  // --- Maintien à la souris, relâché → envoyé ------------------------------------------------------
  const b = (await micro(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(micro(page)).toHaveAttribute("data-micro", "maintien");
  await expect(panneau(page).getByText("Glisser pour annuler")).toBeVisible();
  await page.waitForTimeout(1_500);
  await photo(page, "1440-maintien");
  await page.mouse.up();
  await expect(panneau(page)).toHaveCount(0);
  // Trois vocaux dans le fil.
  await expect(page.getByRole("log").locator("li").filter({ has: page.locator("audio") })).toHaveCount(3, { timeout: 30_000 });
  await expect.poll(() => microOuvert(page)).toBe(0);

  // --- Téléphones : maintien, glisser pour annuler, toucher une fois -------------------------------
  for (const w of [390, 360]) {
    const ctx = await (browser as Browser).newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["microphone"] });
    const p = await ctx.newPage();
    try {
      await espion(p);
      await rejoindre(p, lien, mdp, `Noe${w}`);
      const avant = await vocaux(p).count();
      const cdp = await ctx.newCDPSession(p);
      const doigt = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
      const m = (await micro(p).boundingBox())!;
      const [cx, cy] = [m.x + m.width / 2, m.y + m.height / 2];

      // Maintien : l'invite tient en entier sur la ligne.
      await doigt("touchStart", cx, cy);
      await expect(panneau(p)).toHaveAttribute("data-enregistreur", "enregistre");
      const invite = await p.evaluate(() => [document.querySelector(".invite")!.getBoundingClientRect().width, document.querySelector(".glisser")!.getBoundingClientRect().width]);
      expect(invite[0]).toBeLessThanOrEqual(invite[1]! + 0.5);
      await sansDefilementHorizontal(p, w);
      await photo(p, `${w}-maintien`);
      // Glisser vers la gauche jusqu'au bout : annulé, rien d'envoyé, micro éteint.
      for (let i = 1; i <= 20; i++) await doigt("touchMove", cx - i * 12, cy);
      await expect(panneau(p)).toHaveCount(0);
      await doigt("touchEnd");
      await expect.poll(() => microOuvert(p)).toBe(0);
      await p.waitForTimeout(1_000);
      await expect(vocaux(p)).toHaveCount(avant);

      // Toucher une fois : verrouillé ; le clic qui suit le toucher ne déclenche pas « Envoyer ».
      await doigt("touchStart", cx, cy);
      await doigt("touchEnd");
      await expect(panneau(p)).toHaveAttribute("data-enregistreur", "enregistre");
      await expect(envoyer(p)).toBeVisible();
      await p.waitForTimeout(1_500);
      await expect(panneau(p)).toHaveAttribute("data-enregistreur", "enregistre");
      await sansDefilementHorizontal(p, w);
      await photo(p, `${w}-verrouille`);
      await zone(p).getByRole("button", { exact: true, name: "Supprimer l'enregistrement" }).tap();
      await expect(panneau(p)).toHaveCount(0);
      await expect.poll(() => microOuvert(p)).toBe(0);
      await expect(vocaux(p)).toHaveCount(avant);
    } finally {
      await ctx.close();
    }
  }

  // --- Refus du micro (360 px) : message clair, puis fermé ----------------------------------------
  const ctxR = await (browser as Browser).newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    await ctxR.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("refus", "NotAllowedError"));
    });
    const pr = await ctxR.newPage();
    await rejoindre(pr, lien, mdp, "Ines");
    await micro(pr).tap();
    const alerte = panneau(pr).getByRole("alert");
    await expect(alerte).toContainText("L'accès au micro a été refusé.");
    await expect(alerte).toContainText("autorisez le micro dans les réglages du site");
    await expect(panneau(pr)).toHaveAttribute("data-enregistreur", "erreur");
    await sansDefilementHorizontal(pr, 360);
    await photo(pr, "360-refus");
    await panneau(pr).getByRole("button", { name: "Fermer", exact: true }).tap();
    await expect(panneau(pr)).toHaveCount(0);
  } finally {
    await ctxR.close();
  }
});
