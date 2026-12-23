// Mesures de mise en page communes aux tests : ce qui sort de l'écran, ce qui est coupé.
import type { Page } from "@playwright/test";

const mesurer = (page: Page, textes: boolean) =>
  page.evaluate((textes) => {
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
    // Zone qui défile ou rogne en largeur dans la page. Pas #app : il rogne tout (base.css), donc
    // la largeur du document ne dit rien d'un élément qui en sort.
    const rogne = (e: Element) => {
      for (let p = e.parentElement; p && p.id !== "app" && p !== document.body; p = p.parentElement) if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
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
      if (!textes) continue;
      const texte = [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "");
      // Texte rendu invisible exprès (pastille « bientôt » réduite à un point en tablette, TopNav) : rien à lire, rien de coupé.
      if (!texte || s.display === "inline" || e.clientWidth === 0 || s.color === "rgba(0, 0, 0, 0)") continue;
      if (s.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1) out.push(`texte tronqué : ${nom(e)}`);
      else if (e.scrollWidth > e.clientWidth + 4) out.push(`texte qui déborde (${e.scrollWidth} > ${e.clientWidth}) : ${nom(e)}`);
    }
    return out;
  }, textes);

/** Éléments visibles hors de l'écran en largeur (liste vide : aucun). */
export const horsEcran = (page: Page) => mesurer(page, false);
/** Les mêmes, et les textes coupés ou qui débordent de leur boîte. */
export const defauts = (page: Page) => mesurer(page, true);
