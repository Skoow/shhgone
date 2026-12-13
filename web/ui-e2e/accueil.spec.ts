// Refonte de l'accueil (UI §) : barre du haut et ses menus au clavier, bouton
// « Choisir des fichiers » qui ouvre le sélecteur du composeur, premier écran, infographie
// (pause, survol, hors écran, mouvement réduit), accessibilité.
import { STEP_MS } from "../src/ui/demo-steps";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { axe, expect, test } from "./fixtures";
import { file } from "./open-helpers";

test.use({ locale: "fr-FR" });

const step = (page: Page) => page.locator("[data-demo]").getAttribute("data-step");
const inView = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight && r.width > 0;
  });

test("premier écran : « Choisir des fichiers » et « Créer sur place » visibles ; plus de carte de dépôt", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  await expect(page.getByRole("button", { name: "Choisir des fichiers" })).toBeVisible();
  expect(await inView(page, "[data-pick]")).toBe(true);
  expect(await inView(page, '[data-make="room"]')).toBe(true);
  await expect(page.locator('[data-slot="compose"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("« Choisir des fichiers » ouvre directement le sélecteur et mène à la page d'envoi (zone de dépôt en avant) ; les fichiers vont au composeur", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choisir des fichiers" }).click();
  const fc = await chooser;
  expect(fc.isMultiple()).toBe(true);
  await fc.setFiles({ name: "foret-brume.jpg", mimeType: "image/jpeg", buffer: readFileSync(file("foret-brume.jpg")) });
  await expect(page.locator("[data-row]").filter({ hasText: "foret-brume" }).first()).toBeVisible();
  await expect(page).toHaveURL(shh.origin + "/send");
});

test.describe("barre du haut (ordinateur)", () => {
  test.skip(({ isMobile }) => isMobile, "téléphone : barre d'onglets");

  test("menus au clavier : Entrée, flèches, Échap ; focus visible ; un seul ouvert ; clic extérieur ; axe", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    const share = page.getByRole("navigation", { name: "Menu principal" }).getByRole("button", { name: "Envoyer", exact: true });
    const sec = page.getByRole("button", { name: "Sécurité" });
    await share.focus();
    await page.keyboard.press("Enter");
    await expect(share).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowDown");
    const first = page.getByRole("button", { name: /^Fichiers / });
    await expect(first).toBeFocused();
    expect(await first.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe("none");
    await page.keyboard.press("ArrowDown");
    // Plus de Note ni de Vocal dans les partages (13 décembre) : Fichiers, puis Photo ou vidéo.
    await expect(page.getByRole("button", { name: /^Photo ou vidéo / })).toBeFocused();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(share).toHaveAttribute("aria-expanded", "false");
    await expect(share).toBeFocused();
    await share.click();
    await sec.click();
    await expect(share).toHaveAttribute("aria-expanded", "false");
    await expect(sec).toHaveAttribute("aria-expanded", "true");
    await page.mouse.click(700, 860);
    await expect(sec).toHaveAttribute("aria-expanded", "false");
    // Tab hors du menu : fermé.
    await sec.focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("[data-nav-item]").filter({ hasText: "Signaler un abus" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(sec).toHaveAttribute("aria-expanded", "false");
  });

  // Plus de Note ni de Vocal dans les partages (13 décembre) : « Envoyer › Fichiers » à la place de
  // « Envoyer › Note » (l'éditeur de note n'existe plus).
  test("Envoyer › Fichiers ouvre le sélecteur ; Sécurité › Ce que voit le serveur descend à la carte du serveur ; Offres", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    await page.getByRole("navigation", { name: "Menu principal" }).getByRole("button", { name: "Envoyer", exact: true }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Fichiers / }).click();
    await chooser;
    await page.getByRole("button", { name: "Sécurité" }).click();
    await page.locator("[data-nav-item]").filter({ hasText: "Ce que voit le serveur" }).click();
    await expect(page.locator("#priv-title")).toBeFocused();
    await expect(page.locator("#serveur [data-key-note]")).toBeAttached();
    await page.getByRole("link", { name: "Offres", exact: true }).click();
    await expect(page).toHaveURL(shh.origin + "/pricing");
    // Ailleurs que sur l'accueil : « Envoyer › Fichiers » mène à la page d'envoi (le sélecteur,
    // ouvert après le chargement, n'a plus le geste de la personne : il n'est pas attendu ici).
    await page.getByRole("navigation", { name: "Menu principal" }).getByRole("button", { name: "Envoyer", exact: true }).click();
    await page.getByRole("button", { name: /^Fichiers / }).click();
    await expect(page).toHaveURL(shh.origin + "/send");
    await expect(page.getByRole("heading", { level: 2, name: "Votre partage" })).toBeVisible();
  });
});

test("infographie : la boucle démarre seule, le bouton pause l'arrête, le survol à la souris aussi ; hors écran, arrêtée", async ({ page, shh }) => {
  test.setTimeout(120_000); // une étape dure jusqu'à STEP_MS (5,5 s, selon son texte :)
  await page.goto(shh.origin + "/");
  const demo = page.locator("[data-demo]");
  await demo.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  const s0 = await step(page);
  await expect.poll(() => step(page), { timeout: STEP_MS + 2500 }).not.toBe(s0);
  await page.locator("[data-demo-toggle]").click();
  await expect(page.locator("[data-demo-toggle]")).toHaveAttribute("aria-label", "Lire l'animation");
  await page.mouse.move(1, 1);
  const frozen = await step(page);
  await page.waitForTimeout(STEP_MS + 600);
  expect(await step(page)).toBe(frozen);
  await page.locator("[data-demo-toggle]").click();
  await page.mouse.move(1, 1);
  await expect.poll(() => step(page), { timeout: STEP_MS + 2500 }).not.toBe(frozen);
  // Survol de la scène : arrêt.
  await page.locator("[data-demo-view]").hover();
  const held = await step(page);
  await page.waitForTimeout(STEP_MS + 600);
  expect(await step(page)).toBe(held);
  // Hors écran : arrêt.
  await page.mouse.move(1, 1);
  await page.locator("footer[data-foot]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const away = await step(page);
  await page.waitForTimeout(STEP_MS + 600);
  expect(await step(page)).toBe(away);
  expect(await demo.evaluate((e) => e.classList.contains("paused"))).toBe(true);
});

test("mouvement réduit : storyboard statique, aucune animation dans l'infographie", async ({ page, shh }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(shh.origin + "/");
  const demo = page.locator("[data-demo]");
  await expect(demo).toHaveClass(/board/);
  await expect(page.locator("[data-demo-steps] li")).toHaveCount(7);
  await expect(page.locator("[data-demo-steps] li").first()).toBeVisible();
  await page.waitForTimeout(2200);
  const running = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running" && ((a.effect as KeyframeEffect).target as Element | null)?.closest("[data-demo]")).length,
  );
  expect(running).toBe(0);
  expect(await axe(page)).toEqual([]);
});

test("rien n'a l'air d'une commande sans en être une : tout ce qui montre une main est un lien, un bouton ou une question", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).cursor === "pointer")
      .filter((e) => !e.closest("a[href], button, summary, label, input, [role=button], [role=switch], [role=radio]"))
      .map((e) => `${e.tagName}.${e.className}`),
  );
  expect(bad).toEqual([]);
  // Aucune rangée de pastilles ou de tirets façon carrousel : l'infographie dit son étape par son journal.
  await expect(page.locator("[data-demo] .dots")).toHaveCount(0);
});
