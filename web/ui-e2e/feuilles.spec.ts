// Fenêtres de confirmation sur téléphone (bogue du 9 décembre, capture iPhone : titre
// « Détruire le salon » en colonne, une lettre par ligne). Le titre d'une feuille tient sur une
// ligne, dans la couche du dessus comme dans le pire cas : fenêtre ouverte hors de la couche du
// dessus, dans une grille étroite (ui/Sheet.svelte : largeurs en vw, titre en flex 1).
// Chromium et WebKit téléphone. Captures test-results/captures/feuilles/.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { addText, readyHeading, sendButton } from "./send-helpers";

test.use({ locale: "fr-FR" });
test.skip(({ isMobile }) => !isMobile, "téléphone seulement");
const SHOTS = fileURLToPath(new URL("../test-results/captures/feuilles/", import.meta.url));

/** Hauteur du titre comparée à sa hauteur de ligne : une ligne, pas une colonne de lettres. */
async function surUneLigne(h2: Locator): Promise<void> {
  const { haut, ligne, large } = await h2.evaluate((e) => {
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    const lh = cs.lineHeight === "normal" ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight);
    return { haut: r.height, ligne: lh, large: r.width };
  });
  expect(haut).toBeLessThan(2 * ligne);
  expect(large).toBeGreaterThan(100);
}

test("le titre d'une feuille de confirmation tient sur une ligne, même hors de la couche du dessus", async ({ page, shh, browserName }) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.goto(shh.origin + "/");
  await addText(page, "Note");
  await (await sendButton(page)).click();
  await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
  const done = page.locator(".ready .done").getByRole("button", { name: "Nouveau partage", exact: true });
  await done.scrollIntoViewIfNeeded();
  await done.click();
  const conf = page.getByRole("dialog", { name: "Nouveau partage" });
  await expect(conf).toBeVisible();
  const h2 = conf.getByRole("heading", { level: 2 });
  await surUneLigne(h2);
  // Pire cas : la même fenêtre, rouverte sans showModal() dans une grille de 60 px de large et
  // positionnée (ancêtre transformé ou fenêtre imbriquée que le navigateur ne place pas dans la
  // couche du dessus) : avant le correctif, sa largeur en % tombait à quelques pixels.
  await page.evaluate(() => {
    const d = [...document.querySelectorAll("dialog")].find((x) => x.open)!;
    const copie = d.cloneNode(true) as HTMLDialogElement;
    copie.removeAttribute("open");
    copie.setAttribute("data-piege", "");
    const piege = document.createElement("div");
    piege.style.cssText = "position:relative;display:grid;justify-items:start;width:60px;transform:translateZ(0)";
    document.body.append(piege);
    piege.append(copie);
    copie.show();
  });
  await surUneLigne(page.locator("dialog[data-piege] h2"));
  await page.screenshot({ path: `${SHOTS}confirmation-${browserName}-390.png` });
});
