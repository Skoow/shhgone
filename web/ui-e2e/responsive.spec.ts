// Mise en page des pages publiques aux largeurs de téléphone courantes (audit responsive du
// 3 décembre 2026) : 320 (petit Android), 375 (iPhone SE et mini), 402 (iPhone Pro récent),
// 430 (iPhone Pro Max) et le téléphone en paysage (844 × 390), en français et en anglais (les
// textes anglais ont d'autres longueurs). Pour chaque page : aucun défilement horizontal, aucun
// élément visible qui sort de l'écran sans être dans une zone qui défile ou rogne (carrousel
// des offres, tableau comparatif), aucun texte coupé par des points de suspension ni qui déborde
// de sa boîte. Rapide : aucune capture, une seule fenêtre par taille et par langue.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SIZES = [
  { w: 320, h: 640 },
  { w: 375, h: 667 },
  { w: 402, h: 874 },
  { w: 430, h: 932 },
  { w: 844, h: 390 },
] as const;
/** Pages publiques bilingues (app/langues.ts) et la page d'envoi. */
const PAGES = ["/", "/send", "/pricing", "/security", "/privacy", "/terms", "/legal", "/report", "/contact", "/status"] as const;
const url = (lang: "fr" | "en", p: string) => (lang === "fr" || p === "/send" ? p : p === "/" ? "/en" : "/en" + p);

/** Défauts de mise en page visibles dans la page affichée (liste vide : aucun). */
const defauts = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    const nom = (e: Element) => {
      const c = [...e.classList]
        .filter((x) => !x.startsWith("svelte-"))
        .slice(0, 2)
        .join(".");
      return `${e.tagName.toLowerCase()}${c ? "." + c : ""} « ${(e.textContent ?? "").trim().slice(0, 40)} »`;
    };
    if (document.documentElement.scrollWidth > vw) out.push(`défilement horizontal : ${document.documentElement.scrollWidth} > ${vw}`);
    // Zone qui défile ou rogne en largeur, entre l'élément et <body> : ce qui en sort n'élargit pas la page.
    const rogne = (e: Element) => {
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    for (const e of document.querySelectorAll("body *")) {
      if (e.closest("svg, [aria-hidden=true], [inert], [hidden], .sr-only")) continue;
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || s.position === "fixed") continue;
      // Libellé masqué visuellement pour les lecteurs d'écran (motif sr-only par clip-path, ex. pastilles « Créer » du composeur en liste étroite).
      if (s.clipPath !== "none" || (e.parentElement && getComputedStyle(e.parentElement).clipPath !== "none")) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if ((r.right > vw + 1 || r.left < -1) && !rogne(e)) out.push(`hors de l'écran (${Math.round(r.left)} → ${Math.round(r.right)}) : ${nom(e)}`);
      const texte = [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "");
      // Texte rendu invisible exprès (pastille « bientôt » réduite à un point en tablette, TopNav) : rien à lire, rien de coupé.
      if (!texte || s.display === "inline" || e.clientWidth === 0 || s.color === "rgba(0, 0, 0, 0)") continue;
      if (s.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1) out.push(`texte tronqué : ${nom(e)}`);
      else if (e.scrollWidth > e.clientWidth + 4) out.push(`texte qui déborde (${e.scrollWidth} > ${e.clientWidth}) : ${nom(e)}`);
    }
    return out;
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
  });
}
