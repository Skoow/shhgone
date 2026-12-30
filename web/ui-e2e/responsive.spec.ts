// Mise en page des pages publiques aux largeurs de téléphone courantes (audit responsive du
// 3 décembre 2026) : 320 (petit Android), 375 (iPhone SE et mini), 402 (iPhone Pro récent),
// 430 (iPhone Pro Max) et le téléphone en paysage (844 × 390), en français et en anglais (les
// textes anglais ont d'autres longueurs). Pour chaque page : aucun défilement horizontal, aucun
// élément visible qui sort de l'écran sans être dans une zone qui défile ou rogne,
// aucun texte coupé par des points de suspension ni qui déborde de sa boîte. Rapide : aucune capture, une seule fenêtre par taille et par langue.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { defauts, horsEcran } from "./mise-en-page";

const SIZES = [
  { w: 320, h: 640 },
  { w: 375, h: 667 },
  { w: 402, h: 874 },
  { w: 430, h: 932 },
  { w: 844, h: 390 },
] as const;
/** Pages publiques bilingues (app/langues.ts) et la page introuvable. */
const PAGES = ["/", "/unknown", "/security", "/privacy", "/terms", "/legal", "/report", "/contact", "/status"] as const;
const url = (lang: "fr" | "en", p: string) => (lang === "fr" || p === "/unknown" ? p : p === "/" ? "/en" : "/en" + p);

test("témoin : un bouton trop large dans la page est signalé", async ({ page, shh }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(shh.origin + "/contact");
  await expect(page.locator("main h1")).toBeVisible();
  expect(await horsEcran(page)).toEqual([]);
  await page.evaluate(() => {
    const b = document.createElement("button");
    b.textContent = "témoin";
    b.style.width = "400px";
    document.querySelector("main")!.append(b);
  });
  expect(await horsEcran(page)).toEqual([expect.stringContaining("témoin")]);
});

for (const lang of ["fr", "en"] as const) {
  test.describe(lang, () => {
    test.use({ locale: lang === "fr" ? "fr-FR" : "en-US" });
    for (const { w, h } of SIZES) {
      test(`${lang} ${w} × ${h} : pages publiques sans défilement horizontal ni texte coupé`, async ({ page, shh }) => {
        await page.setViewportSize({ width: w, height: h });
        const trouves: string[] = [];
        for (const p of PAGES) {
          await page.goto(shh.origin + url(lang, p));
          await expect(page.locator("main h1, main h2").first()).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          for (const d of await defauts(page)) trouves.push(`${url(lang, p)} : ${d}`);
        }
        expect(trouves).toEqual([]);
      });
    }
    test(`${lang} : texte à 200 %, 320 et 900 px, rien hors de l'écran`, async ({ page, shh }) => {
      const trouves: string[] = [];
      for (const width of [320, 900]) {
        await page.setViewportSize({ width, height: 800 });
        for (const p of [...PAGES, "/account/recovery"] as const) {
          await page.goto(shh.origin + (p === "/account/recovery" ? p : url(lang, p)));
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
            return document.fonts.ready;
          });
          for (const d of await defauts(page)) trouves.push(`${width} ${p} : ${d}`);
        }
      }
      expect(trouves).toEqual([]);
    });
  });
}

// Point 8 (9 décembre) : sur téléphone, un libellé court tient sur une ligne. Lignes comptées sur
// les boîtes du texte (pas la hauteur de l'élément, que la marge intérieure gonfle).
const lignes = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => {
    const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const ys: number[] = [];
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (!n.textContent!.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const x of rg.getClientRects()) if (x.width > 1) ys.push(x.top + x.height / 2);
    }
    ys.sort((a, b) => a - b);
    let n = 0;
    let der = -1e9;
    for (const y of ys) if (y - der > lh * 0.6) (n++, (der = y));
    return n;
  });

test.describe("libellés courts sur une ligne (téléphone, point 8)", () => {
  test.use({ locale: "fr-FR" });
  test("390 et 320 px", async ({ page, shh }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(shh.origin + "/security");
    await page.evaluate(() => document.fonts.ready);
    expect(await lignes(page, ".tech summary")).toBe(1);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(shh.origin + "/report");
    await page.evaluate(() => document.fonts.ready);
    expect(await lignes(page, "main h1")).toBe(1);
  });
});
