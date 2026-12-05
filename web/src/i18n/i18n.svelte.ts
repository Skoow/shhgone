import { bundled, fetchEn } from "./en-source";
import { fr } from "./fr";
import { BILINGUE, cheminEn, enAppli, langueDuChemin } from "../app/langues";
import { garderLangue, langueGardee } from "../app/preferences";
import { plural, type Lang } from "./format";

type Dict = Record<keyof typeof fr, string>;
// Une seule langue au démarrage : le français est dans le script (langue par défaut et de repli) ;
// en production, l'anglais est un fichier à part, lu avec son empreinte seulement s'il sert
// (en-source.verified.ts). Tests, `vite dev` et démo : intégré (en-source.ts).
const dicts: Partial<Record<Lang, Dict>> = { fr };
if (bundled !== undefined) dicts.en = bundled as Dict;

/** Dictionnaire lu : exactement les clés du français, toutes des textes ; sinon refusé. */
function checkDict(x: unknown): Dict {
  if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("dictionnaire_invalide");
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(fr).length || !keys.every((k) => Object.hasOwn(fr, k) && typeof (x as Record<string, unknown>)[k] === "string"))
    throw new Error("dictionnaire_invalide");
  return x as Dict;
}

let loading: Promise<boolean> | undefined;
/** Charge une langue (vrai si elle est prête) ; un échec laisse la langue en cours. */
function loadLang(l: Lang): Promise<boolean> {
  if (dicts[l] !== undefined) return Promise.resolve(true);
  loading ??= fetchEn()
    .then((x) => {
      dicts.en = checkDict(x);
      return true;
    })
    .catch(() => {
      loading = undefined; // un nouvel essai reste possible
      return false;
    });
  return loading;
}


// Les clés à pluriel s'écrivent « base.one » / « base.other » ; on appelle t("base", { n }).
type Strip<K> = K extends `${infer B}.${"one" | "other"}` ? B : K;
export type Key = Strip<keyof typeof fr>;

/** UI §10 : la première langue du navigateur dont la langue primaire est fr ou en décide ; sinon français. */
export function detectLang(languages: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages): Lang {
  for (const l of languages) {
    const primary = l.split("-")[0]!.toLowerCase();
    if (primary === "fr" || primary === "en") return primary;
  }
  return "fr";
}

/**
 * Langue fixée par l'adresse d'une page bilingue (app/langues.ts) : « /en… » en
 * anglais, la version française en français ; null ailleurs, dans la démo et sous vitest. Le
 * serveur ne renvoie jamais selon la langue (static.go : aucun renvoi, Caddy retire
 * Accept-Language) : un navigateur anglophone arrive sur la version française d'une page
 * bilingue et passe à l'autre langue par le lien de langue (campagne d'essais, TEXTES-6, n° 16).
 */
export function langueDeLAdresse(pathname: string, base: string = import.meta.env.BASE_URL, bilingue: boolean = BILINGUE): Lang | null {
  if (!bilingue) return null;
  const b = base.replace(/\/$/, "");
  if (b !== "" && pathname !== b && !pathname.startsWith(b + "/")) return null;
  return langueDuChemin(pathname.slice(b.length) || "/")?.lang ?? null;
}

/**
 * Langue de départ (décision du propriétaire du 6 décembre, campagne d'essais, n° 16) :
 * 1. page bilingue : son adresse ; « /en… » garde « en » sur l'appareil ;
 * 2. « /en/send », « /en/s »… (enAppli) : anglais, gardé, et « /en » retiré de l'adresse (le
 *    « # » et le « ? » restent) ;
 * 3. sinon le choix gardé sur l'appareil, sinon la langue du navigateur.
 * Version française d'une page bilingue alors que « en » est gardé : renvoi vers sa version « /en »
 * (`redirection`), pour que le choix vaille toute la visite. Jamais sans choix gardé : un robot
 * d'indexation (sans stockage) voit toujours la page de son adresse.
 */
export function langueDeDepart(
  loc: Pick<Location, "pathname" | "search" | "hash"> | null,
  gardee: Lang | null,
  navigateur: readonly string[],
  base: string = import.meta.env.BASE_URL,
  bilingue: boolean = BILINGUE,
): { lang: Lang; garder: boolean; adresse: string | null; redirection: string | null } {
  const rien = { garder: false, adresse: null, redirection: null };
  if (loc === null) return { lang: gardee ?? detectLang(navigateur), ...rien };
  const adr = langueDeLAdresse(loc.pathname, base, bilingue);
  if (adr === "en") return { lang: "en", ...rien, garder: true };
  const b = base.replace(/\/$/, "");
  const dansBase = b === "" || loc.pathname === b || loc.pathname.startsWith(b + "/");
  const p = dansBase ? loc.pathname.slice(b.length) || "/" : loc.pathname;
  if (adr === "fr") {
    const fr = langueDuChemin(p);
    return { lang: "fr", ...rien, redirection: gardee === "en" && fr ? b + cheminEn("en", fr.chemin) + loc.search : null };
  }
  const app = bilingue && dansBase ? enAppli(p) : null;
  if (app !== null) return { lang: "en", garder: true, adresse: b + app + loc.search + loc.hash, redirection: null };
  return { lang: gardee ?? detectLang(navigateur), ...rien };
}

const depart = langueDeDepart(
  typeof location === "undefined" ? null : location,
  langueGardee(),
  typeof navigator === "undefined" ? [] : navigator.languages,
);
// Ouverture déverrouillée rechargée sous « / » (router.svelte.ts, REOPEN_MARK « shhOg ») : jamais
// de renvoi, la page doit repartir vers « /s ».
const rouvre = typeof history !== "undefined" && (history.state as Record<string, unknown> | null)?.shhOg === true;
const redirige = depart.redirection !== null && !rouvre;
if (depart.garder) garderLangue(depart.lang);
if (depart.adresse !== null && typeof history !== "undefined") history.replaceState(history.state, "", depart.adresse);
if (redirige) location.replace(depart.redirection!);
const wanted = depart.lang;
let lang = $state<Lang>(dicts[wanted] !== undefined ? wanted : "fr");

function applyHtmlLang(l: Lang): void {
  if (typeof document !== "undefined") document.documentElement.lang = l;
}
// Langue voulue pas encore chargée (accueil anglais « /en ») : la page écrite au build porte déjà le
// bon lang ; ne pas le remettre à « fr » le temps du dictionnaire (le titre reprenait un instant sa
// taille française : décalage de l'accueil, et lecteurs d'écran dans la mauvaise langue).
if (lang === wanted) applyHtmlLang(lang);

export function getLang(): Lang {
  return lang;
}

/** Change de langue ; si elle n'est pas encore là, elle est lue d'abord (sinon : inchangée). */
export function setLang(l: Lang): Promise<void> {
  if (dicts[l] !== undefined) {
    lang = l;
    applyHtmlLang(l);
    return Promise.resolve();
  }
  return loadLang(l).then((ok) => {
    if (ok) setLang(l);
  });
}

/** Langue du navigateur prête (main.ts l'attend avant l'affichage : aucun texte ne change sous les yeux). */
// getLang() et non `lang` : lecture voulue de la valeur de départ, hors de toute dépendance réactive.
// Dictionnaire introuvable : on reste en français, et le lang de la page le dit.
// Renvoi vers la version « /en » en cours : rien n'est affiché (la promesse ne se résout pas).
export const langReady: Promise<void> = redirige
  ? new Promise<void>(() => {})
  : wanted === getLang()
    ? Promise.resolve()
    : setLang(wanted).then(() => applyHtmlLang(getLang()));

/**
 * Lien « English / Français » (décision n° 16) : garde le choix sur l'appareil, puis ouvre la
 * version de la page dans l'autre langue (page bilingue) ou change la langue sur place.
 */
export function choisirLangue(l: Lang, loc: Pick<Location, "pathname" | "search" | "assign"> = location, base: string = import.meta.env.BASE_URL, bilingue: boolean = BILINGUE): Promise<void> {
  garderLangue(l);
  const b = base.replace(/\/$/, "");
  const p = b !== "" && loc.pathname.startsWith(b) ? loc.pathname.slice(b.length) || "/" : loc.pathname;
  const page = bilingue ? langueDuChemin(p) : null;
  if (page !== null && page.lang !== l) {
    loc.assign(b + cheminEn(l, page.chemin) + loc.search);
    return new Promise<void>(() => {});
  }
  return setLang(l);
}

export function t(key: Key, params?: Record<string, string | number>): string {
  const d = dicts[lang] ?? fr;
  let k: string = key;
  if (typeof params?.n === "number" && Object.hasOwn(d, `${key}.${plural(lang, params.n)}`)) k = `${key}.${plural(lang, params.n)}`;
  if (!Object.hasOwn(d, k)) return key; // jamais « constructor », « __proto__ »…
  const raw = (d as Record<string, string>)[k]!;
  // Un seul passage : une valeur (nom de fichier) n'est jamais réinterprétée comme paramètre.
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (params && Object.hasOwn(params, name) ? String(params[name]) : m));
}
