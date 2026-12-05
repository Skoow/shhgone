// Typographie des pages d'information (TEXTES-15, campagne d'essais du 6 décembre) : appliquée
// au rendu (InfoPage.svelte), sur tout le texte lu, jamais sur les lignes de commande à recopier
// (`code`), les liens ni l'adresse. Les textes de content.ts restent écrits avec des espaces
// ordinaires ; ce qui s'affiche suit les règles du reste du site (fr.ts, test de i18n.test.ts) :
//   - français : espace fine insécable avant « ; : ! ? » et à l'intérieur des guillemets « » ;
//   - français et anglais : espace insécable entre un nombre et son unité (« 24 h », « 10 Mo »).
// Un signe ou une unité ne peut plus passer seul en début de ligne sur téléphone.
import type { Lang } from "../../i18n/format";
import type { Block, InfoPage, Sub, Tech } from "./content";

const FINE = "\u202f";
const INSECABLE = "\u00a0";
const UNITES_FR = "h|min|s|j|Ko|Mo|Go|To|Kio|Mio|Gio|€|%";
const UNITES_EN = "h|min|s|KB|MB|GB|TB|KiB|MiB|GiB|%";

/** Une chaîne, selon la langue ; idempotente (une chaîne déjà corrigée ne change plus). */
export function typo(t: string, lang: Lang): string {
  const u = lang === "fr" ? UNITES_FR : UNITES_EN;
  let s = t.replace(new RegExp(`(\\d) (${u})(?=$|[\\s.,;:!?)»”'’/])`, "gu"), `$1${INSECABLE}$2`);
  if (lang === "fr") {
    s = s
      .replace(/[ \u00a0]([;:!?])/gu, `${FINE}$1`)
      .replace(/«[ \u00a0]/gu, `«${FINE}`)
      .replace(/[ \u00a0]»/gu, `${FINE}»`);
  }
  return s;
}

const liste = (l: string[] | undefined, lang: Lang) => l?.map((x) => typo(x, lang));

function partie<T extends Sub | Block>(b: T, lang: Lang): T {
  return { ...b, h: typo(b.h, lang), p: liste(b.p, lang), list: liste(b.list, lang), after: liste(b.after, lang) };
}

/** La page entière, à l'affichage : titres, chapeau, paragraphes, listes ; `code` intact. */
export function typoPage(page: InfoPage, lang: Lang): InfoPage {
  const tech: Tech | undefined = page.tech && { ...page.tech, h: typo(page.tech.h, lang), p: liste(page.tech.p, lang), list: liste(page.tech.list, lang) };
  return {
    ...page,
    title: typo(page.title, lang),
    lede: typo(page.lede, lang),
    blocks: page.blocks.map((b) => {
      const c = partie(b, lang);
      return {
        ...c,
        sub: b.sub?.map((s) => partie(s, lang)),
        link: b.link && { ...b.link, label: typo(b.link.label, lang) },
      };
    }),
    tech,
  };
}
