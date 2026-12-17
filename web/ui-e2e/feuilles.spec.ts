// Fenêtres de confirmation sur téléphone (bogue du 9 décembre, capture iPhone : titre
// « Détruire le salon » en colonne, une lettre par ligne). Le titre d'une feuille tient sur une
// ligne, dans la couche du dessus comme dans le pire cas : fenêtre ouverte hors de la couche du
// dessus, dans une grille étroite (ui/Sheet.svelte : largeurs en vw, titre en flex 1).
// Chromium et WebKit téléphone. Captures test-results/captures/feuilles/.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { addText, enterComposer, readyHeading, sendButton } from "./send-helpers";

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
  await page.goto(shh.origin + "/send");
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

/** Haut de la fenêtre, --haut-carte attendu, et écart entre le centre du titre et celui de la fenêtre. */
async function position(dlg: Locator): Promise<{ haut: number; attendu: number; ecart: number }> {
  return dlg.evaluate((d) => {
    const r = d.getBoundingClientRect();
    const h = d.querySelector("h2")!;
    const rg = document.createRange();
    rg.selectNodeContents(h);
    const t = rg.getBoundingClientRect();
    const sonde = document.createElement("div");
    sonde.style.cssText = "position:fixed;top:0;height:var(--haut-carte)";
    document.body.append(sonde);
    const attendu = sonde.getBoundingClientRect().height;
    sonde.remove();
    return { haut: r.top, attendu, ecart: Math.abs(t.left + t.width / 2 - (r.left + r.width / 2)) };
  });
}

// Point B (9 décembre) : sur téléphone, toutes les fenêtres s'ouvrent à la même hauteur
// (--haut-carte, comme les cartes de message), titre centré : liste d'ajout, options, confirmation.
// Plus de Note ni de Vocal dans les partages (13 décembre) : plus d'éditeur de texte à vérifier ; le
// contenu est un fichier texte choisi par « Fichiers ».
test("fenêtres du téléphone : même hauteur (--haut-carte), titre centré", async ({ page, shh, browserName }) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.goto(shh.origin + "/send");
  await enterComposer(page);
  const vues: string[] = [];
  const verifier = async (nom: string, dlg: Locator) => {
    await expect(dlg).toBeVisible();
    await page.waitForTimeout(450); // fin de l'entrée (16 px de montée)
    const { haut, attendu, ecart } = await position(dlg);
    expect(Math.abs(haut - attendu), `${nom} : haut ${haut}, attendu ${attendu}`).toBeLessThanOrEqual(1);
    expect(ecart, `${nom} : titre décentré de ${ecart} px`).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `${SHOTS}${nom}-${browserName}-390.png` });
    vues.push(nom);
  };
  await page.getByRole("button", { name: /^Ajouter/ }).filter({ visible: true }).first().click();
  const ajout = page.getByRole("dialog", { name: "Ajouter" });
  await verifier("ajout", ajout);
  const chooser = page.waitForEvent("filechooser");
  await ajout.getByRole("button", { name: /^Fichiers/ }).click();
  await (await chooser).setFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("Note", "utf8") });
  await expect(page.locator("[data-row]")).toHaveCount(1);
  await page.getByRole("button", { name: /^Options/ }).click();
  const options = page.getByRole("dialog", { name: "Options" });
  await verifier("options", options);
  await page.keyboard.press("Escape");
  await expect(options).toBeHidden();
  await (await sendButton(page)).click();
  await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
  const done = page.locator(".ready .done").getByRole("button", { name: "Nouveau partage", exact: true });
  await done.scrollIntoViewIfNeeded();
  await done.click();
  await verifier("confirmation", page.getByRole("dialog", { name: "Nouveau partage" }));
  expect(vues).toEqual(["ajout", "options", "confirmation"]);
});
