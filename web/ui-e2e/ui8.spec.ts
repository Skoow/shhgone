// Retours UI8, sur le vrai serveur : fond sobre de « Comment ça marche », pied de
// page sans aucun soulignement (couleur et anneau de focus), pastilles qui rentrent dans l'icône
// de format (découpe de la couleur du fond), bouclier de nettoyage avec sa bulle, nettoyage dit au
// destinataire par le manifeste chiffré, icônes maison. Captures fr-FR ×2 à 390 et 1440 px.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { axe, captureOf, expect, test } from "./fixtures";
import { file, freshPage, sendShare, settle, unlock } from "./open-helpers";
import { cleanAll, openFilePicker } from "./send-helpers";
import type { Locator, Page } from "@playwright/test";

const SHOTS = fileURLToPath(new URL("../test-results/captures/UI8/", import.meta.url));
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", deviceScaleFactor: 2 });
const w = (isMobile: boolean) => (isMobile ? 390 : 1440);

async function openTip(page: Page, btn: Locator, isMobile: boolean) {
  await btn.scrollIntoViewIfNeeded();
  if (isMobile) await btn.tap();
  else await btn.hover();
  await expect(page.getByRole("tooltip").filter({ visible: true })).toHaveCount(1);
  await page.waitForTimeout(250);
}

/** La pastille (18 px) rentre dans le coin de la feuille : son centre est DANS l'icône de format. */
async function insideIcon(row: Locator, pill: string) {
  const [p, fi] = [await row.locator(pill).boundingBox(), await row.locator("svg.fi").boundingBox()];
  const [cx, cy] = [p!.x + p!.width / 2, p!.y + p!.height / 2];
  expect(cx).toBeGreaterThan(fi!.x);
  expect(cx).toBeLessThan(fi!.x + fi!.width);
  expect(cy).toBeGreaterThan(fi!.y);
  expect(cy).toBeLessThan(fi!.y + fi!.height);
  // Découpe de 2 px de la couleur du fond ; 18 px (à l'échelle près du composeur de l'accueil).
  expect(await row.locator(pill).evaluate((e) => getComputedStyle(e).boxShadow)).toMatch(/0px 0px 0px 2px/);
  expect(p!.width).toBeCloseTo(18, 0);
  expect(p!.height).toBeCloseTo(18, 0);
}

test("accueil : « Comment ça marche » sur un fond sobre (ni biais, ni réglure, ni motif) ; capture", async ({ page, shh, isMobile }) => {
  await page.setViewportSize({ width: w(isMobile), height: isMobile ? 844 : 1000 });
  await page.goto(shh.origin + "/");
  const how = page.locator("#comment");
  await how.scrollIntoViewIfNeeded();
  // Plus de fond propre à la section, seul le fond de page (nuit, trame).
  const st = await how.evaluate((e) => ({ clip: getComputedStyle(e).clipPath, tex: getComputedStyle(e).backgroundImage }));
  expect(st.clip).toBe("none");
  expect(st.tex).toBe("none");
  await settle(page);
  await captureOf(how, { path: `${SHOTS}accueil-comment-${w(isMobile)}.png`, animations: "disabled" });
});

test("pied de page : aucun soulignement (repos, survol, focus), couleur et anneau de focus au clavier ; capture", async ({ page, shh, isMobile }) => {
  await page.setViewportSize({ width: w(isMobile), height: isMobile ? 844 : 1000 });
  await page.goto(shh.origin + "/");
  const foot = page.locator("footer[data-foot]");
  await foot.scrollIntoViewIfNeeded();
  const links = foot.locator(".fl");
  const deco = (l: Locator) => l.evaluate((e) => [e, ...e.querySelectorAll("*")].map((x) => getComputedStyle(x).textDecorationLine + getComputedStyle(x).backgroundImage).join());
  for (const l of await links.all()) expect(await deco(l)).toMatch(/^(nonenone,?)+$/);
  const link = foot.getByRole("link", { name: /^Signaler un abus/ });
  const color = () => link.evaluate((e) => getComputedStyle(e).color);
  const rest = await color();
  if (!isMobile) {
    await link.hover();
    await expect.poll(color).not.toBe(rest);
    expect(await deco(link)).toMatch(/^(nonenone,?)+$/);
    await page.mouse.move(0, 0);
  }
  // Clavier : anneau visible (2 px), toujours pas de soulignement.
  await link.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  const ring = await link.evaluate((e) => ({ m: e.matches(":focus-visible"), s: getComputedStyle(e).outlineStyle, w: getComputedStyle(e).outlineWidth }));
  expect(ring).toEqual({ m: true, s: "solid", w: "2px" });
  expect(await deco(link)).toMatch(/^(nonenone,?)+$/);
  await settle(page);
  await captureOf(foot, { path: `${SHOTS}pied-${w(isMobile)}.png` });
  await page.emulateMedia({ forcedColors: "active" });
  expect(await deco(link)).toMatch(/^(nonenone,?)+$/);
});

test("composeur : bouclier de nettoyage avant le nom avec sa bulle, pastille cadenas dans l'icône ; capture", async ({ page, shh, isMobile }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: w(isMobile), height: isMobile ? 844 : 1000 });
  await page.goto(shh.origin + "/");
  const jpg = readFileSync(file("plage-nuit.jpg"));
  await (await openFilePicker(page)).setFiles([
    { name: "plage-nuit.jpg", mimeType: "image/jpeg", buffer: jpg },
    { name: "abime.jpg", mimeType: "image/jpeg", buffer: jpg.subarray(0, jpg.length >> 2) },
    { name: "archive.zip", mimeType: "application/zip", buffer: readFileSync(file("archive.zip")) },
  ]);
  const row = (n: string) => page.locator("[data-row]").filter({ hasText: n });
  await expect(page.locator("[data-row]")).toHaveCount(3);
  await cleanAll(page);
  const done = row("plage-nuit.jpg").locator('[data-clean="nettoye"]');
  const fail = row("abime.jpg").locator('[data-clean="echec"]');
  await expect(done).toBeVisible();
  await expect(fail).toBeVisible();
  await expect(row("archive.zip").locator("[data-clean]")).toHaveCount(0);
  // Bouclier : 15 px, juste AVANT le nom (retours CLEAN2), centré sur le texte ; bouton nommé par sa bulle.
  // Bouclier et nom mesurés dans la même image, la ligne immobile (après son entrée animée) :
  // deux mesures séparées tombaient à des instants différents (CI).
  const plage = row("plage-nuit.jpg");
  // Ligne immobile : deux images de suite avec la même position du nom.
  await expect
    .poll(() => plage.evaluate((r) => new Promise<boolean>((res) => { const y = r.querySelector(".nm")!.getBoundingClientRect().y; requestAnimationFrame(() => requestAnimationFrame(() => res(r.querySelector(".nm")!.getBoundingClientRect().y === y))); })), { timeout: 10_000 })
    .toBe(true);
  const [sh, sz] = await plage.evaluate((r) => {
    const box = (e: Element | null) => { const b = e!.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
    return [box(r.querySelector('[data-clean="nettoye"] svg')), box(r.querySelector(".nm"))];
  });
  expect(sh.width).toBeCloseTo(15, 0);
  expect(sh.x + sh.width).toBeLessThanOrEqual(sz.x);
  expect(Math.abs(sh.y + sh.height / 2 - (sz.y + sz.height / 2))).toBeLessThanOrEqual(1.5);
  await expect(done.getByRole("button")).toHaveAccessibleName(/^Nettoyé\s: position, appareil et dates retirés, vignette d'aperçu gardée$/);
  await expect(fail.getByRole("button")).toHaveAccessibleName(/^Nettoyage impossible\s: structure du fichier inattendue$/);
  expect(await done.locator(".sh").evaluate((e) => getComputedStyle(e).fill)).not.toBe(await fail.locator(".sh").evaluate((e) => getComputedStyle(e).fill));
  await expect(page.locator('[data-up]:not([data-up="pret"])')).toHaveCount(0, { timeout: 30_000 });
  await settle(page);
  await page.mouse.move(0, 0);
  for (const n of ["plage-nuit.jpg", "abime.jpg", "archive.zip"]) await insideIcon(row(n), "[data-lock] .pill");
  expect(await axe(page)).toEqual([]);
  // Le bouclier reste atteignable : au point central de sa cible, c'est lui qui reçoit le pointeur.
  expect(await done.getByRole("button").evaluate((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await openTip(page, done.getByRole("button"), isMobile);
  await expect(page.getByRole("tooltip").filter({ visible: true })).toHaveText(/^Nettoyé\s: position, appareil et dates retirés, vignette d'aperçu gardée$/);
  await page.screenshot({ path: `${SHOTS}composeur-${w(isMobile)}.png` });
});

test("destinataire : nettoyage dit par le manifeste (2ᵉ ligne du cadenas, bouclier), pastilles dans l'icône ; capture", async ({ page, shh, browser, isMobile }) => {
  test.setTimeout(150_000);
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/", { text: "Code de la porte : 4512B", files: [file("foret-brume.jpg"), file("archive.zip")], opens: 2, clean: true });
  await s.ctx.close();
  await page.setViewportSize({ width: w(isMobile), height: isMobile ? 844 : 1000 });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async () => undefined, close: async () => undefined, abort: async () => undefined }) });
  });
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const row = (n: string) => page.locator("li.row").filter({ hasText: n });
  const jpg = row("foret-brume.jpg");
  await expect(jpg).toBeVisible();
  await expect(jpg.locator("[data-lock] button")).toHaveAccessibleName(/\. Nettoyé avant l'envoi\s: position, appareil et dates retirés, vignette d'aperçu gardée$/);
  await expect(jpg.locator('[data-clean="nettoye"] button')).toHaveAccessibleName(/^Nettoyé avant l'envoi\s: position, appareil et dates retirés, vignette d'aperçu gardée$/);
  await expect(row("archive.zip").locator("[data-lock] button")).toHaveAccessibleName(/\. Fichier tel quel$/);
  await expect(row("archive.zip").locator("[data-clean]")).toHaveCount(0);
  // Plus de Note ni de Vocal dans les partages (13 décembre) : le texte est un fichier « note.txt »,
  // que rien ne nettoie : ni bouclier ni « Nettoyé ».
  await expect(row("note.txt").locator("[data-clean]")).toHaveCount(0);
  await expect(row("note.txt").locator("[data-lock] button")).not.toHaveAccessibleName(/Nettoyé/);
  await jpg.getByRole("button", { name: "Télécharger foret-brume.jpg" }).click();
  await expect(jpg.locator("[data-downloaded] button")).toHaveAccessibleName("Téléchargé", { timeout: 30_000 });
  await settle(page);
  await page.mouse.move(0, 0);
  await insideIcon(jpg, "[data-lock] .pill");
  await insideIcon(jpg, ".got-pill");
  expect(await axe(page)).toEqual([]);
  await openTip(page, jpg.locator("[data-lock] button"), isMobile);
  const tip = page.getByRole("tooltip").filter({ visible: true });
  await expect(tip.locator(".l2")).toHaveText(/^Nettoyé avant l'envoi\s: position, appareil et dates retirés, vignette d'aperçu gardée$/);
  await page.screenshot({ path: `${SHOTS}destinataire-${w(isMobile)}.png` });
});
