#!/usr/bin/env node
// Contrôle du site construit (UI §14.3) : empreintes, aucune ressource tierce, aucun reste de
// l'ancien service ni des modules d'essai. Lancé par `make test-web` et la CI après le build.
//   node scripts/check-dist.mjs [dossier]   (défaut : web/dist)
//   --version x.y.z : build d'une Release (SHH_VERSION=x.y.z) : le site affiche ce numéro
// Sortie 0 si tout va bien ; sinon 1, une ligne par problème sur stderr.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { findAnalytics, findErrorListeners } from "./no-analytics.mjs";
import { checkSri, sha384 } from "./sri.mjs";

// Phrase propre au dictionnaire anglais (titre de l'accueil), à garder égale à en.ts (test).
const EN_PROBE = "Speak freely. It disappears.";
/** Appel des passkeys du navigateur (account/navigateur.ts) : exigé, « Mon compte » en dépend. */
const PASSKEY_PROBE = /navigator\??\.credentials/;

/**
 * Poids des modules et du script d'entrée : affichés, jamais bloquants (décision du propriétaire
 * du 9 décembre, D42-112 ; plafond de taille retiré le 14 décembre 2026, décision du propriétaire).
 * `tailles` rend les octets transférés (variante brotli) de chacun, pour la sortie de la commande
 * et le suivi.
 */
const SUIVIS = [
  { motif: /^assets\/engine-[^/]+\.wasm$/, nom: "moteur" },
  { motif: /^assets\/index-[^/]+\.js$/, nom: "script d'entrée" },
];

/** Lignes d'information « fichier : N octets en brotli (nom) » des fichiers suivis (SUIVIS). */
export function tailles(dir) {
  if (!existsSync(dir)) return [];
  const rels = new Set(files(dir).map((p) => relative(dir, p)));
  const lignes = [];
  for (const rel of [...rels].sort()) {
    const suivi = SUIVIS.find((x) => x.motif.test(rel));
    if (suivi && rels.has(rel + ".br")) lignes.push(`${rel} : ${statSync(join(dir, rel + ".br")).size} octets en brotli (${suivi.nom})`);
  }
  return lignes;
}

/**
 * Interdits dans le site : les modules que seuls les essais chargent (conversations, jetons) et les
 * routes de l'ancien service (partages, salons, paiement), arrêté.
 */
const INTERDITS = ["shhdrop_salon_wasm", "shhdrop_jetons_wasm", "/api/shares", "/api/manage", "/api/rooms", "/api/payment"];

/**
 * Adresses absolues admises dans les pages et le CSS : espaces de noms XML
 * (SVG en ligne), de simples identifiants qu'aucun navigateur ne télécharge.
 */
const ALLOWED_URLS = new Set(["http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink", "http://www.w3.org/1999/xhtml"]);

/**
 * Aucune ressource tierce (règles du projet, spec §10) : rend chaque adresse http(s):// absolue, et
 * chaque adresse « //hôte » sans schéma dans un attribut src, href, action ou dans url(…) /
 * @import, hors ALLOWED_URLS. La CSP de production (default-src 'self') les bloquerait, pas
 * celle d'une copie servie ailleurs : le contrôle ne dépend pas d'elle.
 * Une adresse s'arrête aussi à « % » et « & » (xmlns encodé d'une image SVG en ligne du CSS,
 * &quot; du HTML) : l'hôte, lui, reste toujours dans ce qui est rendu.
 */
export function findExternalUrls(text) {
  const out = [];
  for (const [url] of text.matchAll(/https?:\/\/[^\s"'`()<>\\%&]*/gi)) if (!ALLOWED_URLS.has(url)) out.push(url);
  for (const [, url] of text.matchAll(/(?:\b(?:src|href|action|srcset|poster|data)\s*=\s*["']?|url\(\s*["']?|@import\s+["'])(\/\/[^\s"'`()<>\\%&]*)/gi)) out.push(url);
  return out;
}

/** Squelette (U13) écrit au build dans app.html : la coque sans contenu, ou undefined. */
const squeletteDe = (html) => /<div id="app" data-squelette><!--shh-shell-->([\s\S]*?)<!--\/shh-shell--><\/div>/.exec(html)?.[1];

function checkSquelette(page, shell) {
  const problems = [];
  if (/<h1[^>]*>/.test(shell) || !/<main\b[^>]*>\s*(?:<!--[^>]*-->\s*)*<\/main>/.test(shell)) problems.push(`${page} : squelette avec du contenu (titre ou contenu principal)`);
  if (/\sstyle="/.test(shell)) problems.push(`${page} : attribut style dans le squelette (CSP)`);
  if (/\/src\//.test(shell)) problems.push(`${page} : adresse de développement (/src/) dans le squelette`);
  return problems;
}

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else out.push(p);
  }
  return out;
}

/** Forme d'un numéro publié, celle des étiquettes web-v<x.y.z> (vite.config.ts, VERSION_RE ; deploy/provenance.sh, version_valide). */
const VERSION_FORM = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;

/**
 * Numéro de version publié (--version x.y.z, Release : release.yml) : le site construit l'affiche
 * (demande du 4 décembre). Les scripts contiennent le numéro (__SHH_VERSION__, vite.config.ts),
 * et le pied de page écrit au build (app.html, et les pages d'information présentes) dit
 * « Version x.y.z ». Prouve que le build signé a bien reçu SHH_VERSION, et le numéro de
 * l'étiquette. Rend la liste des problèmes.
 */
export function checkVersion(dir, version) {
  if (!VERSION_FORM.test(version)) return [`--version « ${version} » : x.y.z attendu (étiquette web-v<x.y.z>)`];
  const problems = [];
  const quoted = new RegExp("[\"'`]" + version.replaceAll(".", "\\.") + "[\"'`]");
  const assets = join(dir, "assets");
  const js = existsSync(assets) ? readdirSync(assets).filter((n) => n.endsWith(".js")) : [];
  if (!js.some((n) => quoted.test(readFileSync(join(assets, n), "utf8")))) problems.push(`numéro ${version} absent des scripts (build fait sans SHH_VERSION=${version} ?)`);
  for (const page of ["app.html", ...INFO_PAGES]) {
    const f = join(dir, page);
    if (!existsSync(f)) continue;
    if (!readFileSync(f, "utf8").includes(`>Version ${version}<`)) problems.push(`${page} : pied de page sans « Version ${version} »`);
  }
  return problems;
}

/** Pages d'information servies par leur propre fichier (vite.config.ts, PAGE_PATHS). */
export const INFO_PAGES = ["security.html", "privacy.html", "terms.html", "legal.html", "report.html", "verify.html", "contact.html", "status.html"];
/** Versions anglaises (pages bilingues, src/app/langues.ts) : accueil et pages d'information. */
export const EN_PAGES = ["en.html", ...INFO_PAGES.map((p) => "en-" + p)];

/** Bloc JSON-LD des accueils (scripts/seo-head.mjs) : la balise exacte, sans « < » dedans. */
const JSON_LD = /<script type="application\/ld\+json">([^<]*)<\/script>/g;
/** Pages indexées (src/app/seo.ts, INDEXED) : fichier → chemin public français. */
export const INDEXED_FILES = { "index.html": "/", "security.html": "/security", "privacy.html": "/privacy", "terms.html": "/terms", "legal.html": "/legal", "contact.html": "/contact" };

/** Largeur et hauteur d'un PNG (en-tête IHDR), null si ce n'en est pas un. */
function pngSize(data) {
  if (!data || data.length < 24 || data.toString("latin1", 1, 4) !== "PNG" || data.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

/**
 * Référencement du build de production (audit du 28 novembre) : chaque page indexée, française et
 * anglaise, a sa canonique, ses trois hreflang, son aperçu de lien complet (og:url = canonique,
 * image du site de 1200 × 630) ; toute autre page HTML porte « noindex », sans aperçu de lien ; le
 * JSON-LD n'est que sur les deux accueils, du JSON valide qui ne cite que notre domaine et
 * schema.org.
 */
export function checkSeo(byRel) {
  const problems = [];
  const indexed = new Map();
  for (const [f, p] of Object.entries(INDEXED_FILES)) {
    indexed.set(f, { path: p, lang: "fr" });
    indexed.set(f === "index.html" ? "en.html" : "en-" + f, { path: p, lang: "en" });
  }
  for (const [rel, data] of byRel) {
    if (!rel.endsWith(".html") || rel.includes("/")) continue;
    const html = data.toString("utf8");
    const page = indexed.get(rel);
    const og = html.match(/<meta property="og:/g)?.length ?? 0;
    const ld = [...html.matchAll(JSON_LD)];
    if ((html.match(/<script type="application\/ld\+json"/g)?.length ?? 0) !== ld.length) problems.push(`${rel} : bloc JSON-LD mal formé`);
    if (page === undefined) {
      if (!/<meta name="robots" content="noindex"/.test(html)) problems.push(`${rel} : page non indexée sans « noindex »`);
      if (og > 0 || /rel="canonical"/.test(html) || ld.length > 0) problems.push(`${rel} : page non indexée avec canonique, aperçu de lien ou JSON-LD`);
      continue;
    }
    const self = "https://shhgone.com" + (page.lang === "en" ? (page.path === "/" ? "/en" : "/en" + page.path) : page.path);
    const one = (re, what) => {
      const n = html.match(re)?.length ?? 0;
      if (n !== 1) problems.push(`${rel} : ${what} (${n} fois au lieu d'une)`);
    };
    one(/<meta name="robots" content="index, follow" \/>/g, "« index, follow »");
    const re = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    one(new RegExp(`<link rel="canonical" href="${re(self)}" />`, "g"), `canonique ${self}`);
    for (const hl of ["fr", "en", "x-default"]) one(new RegExp(`<link rel="alternate" hreflang="${hl}" href="https://shhgone\\.com[a-z/-]*" />`, "g"), `hreflang ${hl}`);
    one(new RegExp(`<meta property="og:url" content="${re(self)}" />`, "g"), "og:url égale à la canonique");
    for (const p of ["og:type", "og:site_name", "og:title", "og:description", "og:locale", "og:image", "og:image:width", "og:image:height", "og:image:alt"]) one(new RegExp(`<meta property="${p}" content="[^"]+" />`, "g"), p);
    one(/<meta name="twitter:card" content="summary_large_image" \/>/g, "twitter:card");
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
    if (!html.includes(`<meta property="og:title" content="${title}" />`)) problems.push(`${rel} : og:title différent du titre de la page`);
    const desc = /<meta\s+name="description"\s+content="([^"]*)"/.exec(html)?.[1];
    if (!desc || !html.includes(`<meta property="og:description" content="${desc}" />`)) problems.push(`${rel} : og:description différente de la description`);
    const img = /<meta property="og:image" content="https:\/\/shhgone\.com\/([^"]+)" \/>/.exec(html)?.[1];
    const size = img === undefined ? null : pngSize(byRel.get(img));
    const w = /<meta property="og:image:width" content="(\d+)"/.exec(html)?.[1];
    const h = /<meta property="og:image:height" content="(\d+)"/.exec(html)?.[1];
    if (!size || String(size.width) !== w || String(size.height) !== h) problems.push(`${rel} : image d'aperçu absente du site ou de dimensions différentes de og:image:width/height`);
    if ((page.path === "/") !== (ld.length === 1) || ld.length > 1) problems.push(`${rel} : JSON-LD attendu sur l'accueil seulement, une fois`);
    for (const [, json] of ld) {
      try {
        const d = JSON.parse(json);
        const urls = JSON.stringify(d).match(/https?:\/\/[^"]*/g) ?? [];
        for (const u of urls) if (u !== "https://schema.org" && !u.startsWith("https://shhgone.com/")) problems.push(`${rel} : JSON-LD cite « ${u} »`);
        if (d["@context"] !== "https://schema.org" || d.url !== self) problems.push(`${rel} : JSON-LD sans @context schema.org ou d'une autre adresse que la page`);
      } catch {
        problems.push(`${rel} : JSON-LD illisible (JSON invalide)`);
      }
    }
  }
  return problems;
}

/**
 * Rend la liste des problèmes (vide si tout va bien). `pages` : pages d'information exigées (le
 * vrai build : INFO_PAGES et EN_PAGES ; les petits sites des tests : aucune) ; `seo` : référencement.
 */
export function checkDist(dir, pages = [], seo = false) {
  const problems = [];
  if (!existsSync(join(dir, "index.html"))) return [`${dir} : index.html absent (build manquant ?)`];
  const raw = files(dir).map((p) => ({ rel: relative(dir, p), data: readFileSync(p) }));
  // Variantes précompressées (.br, .gz) : chacune doit redonner exactement son fichier source ;
  // elles ne sont pas relues comme du texte (le source l'est déjà).
  const byRel = new Map(raw.map((f) => [f.rel, f.data]));
  for (const f of raw) {
    const m = /^(.*)\.(br|gz)$/.exec(f.rel);
    if (!m) continue;
    const src = byRel.get(m[1]);
    let out = null;
    try {
      out = m[2] === "br" ? brotliDecompressSync(f.data) : gunzipSync(f.data);
    } catch {
      out = null;
    }
    if (!src || !out || !out.equals(src)) problems.push(`${f.rel} : ne redonne pas ${m[1]}`);
  }
  const all = raw.filter((f) => !/\.(br|gz)$/.test(f.rel));
  const index = readFileSync(join(dir, "index.html"), "utf8");

  // Spec §28.3 : chaque script et feuille de style de index.html porte une empreinte exacte.
  problems.push(...checkSri("index.html", index, (rel) => byRel.get(rel) ?? null, "/"));
  // Pages séparées : chaque page d'information a son fichier, ses
  // empreintes SRI, son contenu déjà écrit (titre h1) avant tout script, son titre d'onglet, et
  // ne charge pas le moteur (aucun script qu'elle cite ne le cite). L'accueil (index.html, en.html)
  // non plus (tâche 18, 16 décembre).
  const sansMoteur = (page, html) => {
    const scripts = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="\/?([^"]+\.js)"/g)].map((m) => m[1]);
    for (const rel of scripts) {
      const text = byRel.get(rel)?.toString("utf8") ?? "";
      if (/assets\/(?:engine-[^"'\s]+|[^"'\s/]+\.wasm)/.test(text)) problems.push(`${page} : ${rel} cite le moteur de chiffrement`);
    }
  };
  if (pages.length > 0) sansMoteur("index.html", index);
  for (const page of pages) {
    const html = byRel.get(page)?.toString("utf8");
    if (html === undefined) {
      problems.push(`${page} : page d'information absente`);
      continue;
    }
    problems.push(...checkSri(page, html, (rel) => byRel.get(rel) ?? null, "/"));
    // Version anglaise : <html lang="en"> ; l'accueil anglais (en.html) entre ses repères.
    if (page.startsWith("en") && !/<html lang="en"/.test(html)) problems.push(`${page} : version anglaise sans <html lang="en">`);
    if (page === "en.html" && !/<!--shh-home-->[\s\S]*?<h1[^>]*>[\s\S]*?<!--\/shh-home-->/.test(html)) problems.push("en.html : accueil anglais non écrit (sans titre h1)");
    sansMoteur(page, html);
    const app = /<div id="app">([\s\S]*?)<\/body>/.exec(html)?.[1] ?? "";
    if (!/<h1[^>]*>[^<]+/.test(app)) problems.push(`${page} : contenu non écrit dans le HTML (aucun titre h1 avant le script)`);
    if (/<!--shh-page-->/.test(html)) problems.push(`${page} : gabarit non rempli`);
    if (/\/src\//.test(app)) problems.push(`${page} : adresse de développement (/src/) dans le contenu`);
    if (/\sstyle="/.test(app)) problems.push(`${page} : attribut style dans le contenu (la CSP n'admet aucun style en ligne)`);
  }

  // Accueil écrit au build (référencement) : index.html porte le contenu de
  // l'accueil (titre h1) avant le script, sans attribut style ni adresse de développement ;
  // app.html (autres adresses de l'application, 404) est la même page sans ce contenu : au plus
  // le squelette (U13, coque sans contenu entre <!--shh-shell--> et <!--/shh-shell-->, sous
  // #app[data-squelette]), sans titre ni contenu principal, sans attribut style ni adresse de
  // développement.
  if (pages.length > 0) {
    const home = /<!--shh-home-->([\s\S]*?)<!--\/shh-home-->/.exec(index)?.[1];
    if (home === undefined) problems.push("index.html : accueil non écrit (repères <!--shh-home--> absents)");
    else {
      if (!/<h1[^>]*>/.test(home)) problems.push("index.html : accueil écrit sans titre h1");
      if (/\sstyle="/.test(home)) problems.push("index.html : attribut style dans l'accueil écrit (CSP)");
      if (/\/src\//.test(home)) problems.push("index.html : adresse de développement (/src/) dans l'accueil écrit");
    }
    const appHtml = byRel.get("app.html")?.toString("utf8");
    if (appHtml === undefined) problems.push("app.html : page de l'application sans accueil écrit absente");
    else {
      problems.push(...checkSri("app.html", appHtml, (rel) => byRel.get(rel) ?? null, "/"));
      const shell = squeletteDe(appHtml);
      if (appHtml.includes("<!--/shh-home-->") || (shell === undefined && !appHtml.includes('<div id="app"><!--shh-home--></div>')))
        problems.push("app.html : contient l'accueil écrit (il ne doit pas s'afficher sur les autres adresses)");
      else if (shell !== undefined) problems.push(...checkSquelette("app.html", shell));
    }
  }

  // Référencement : le vrai build (la ligne de commande) ; les petits sites des tests
  // appellent checkSeo à part.
  if (seo) problems.push(...checkSeo(byRel));

  // Aucune ressource tierce (règles du projet) : ni dans les pages, ni dans les
  // feuilles de style (polices, images).
  for (const f of all) {
    if (!/\.html$|\.css$/.test(f.rel)) continue;
    // Pages d'information : leur contenu écrit cite des liens sortants (<a href>, ouverts par la
    // personne, jamais chargés par la page) ; seuls ces liens-là sont admis. Même chose pour le
    // pied de page du squelette d'app.html (U13).
    let text = f.data.toString("utf8");
    if (INFO_PAGES.includes(f.rel) || EN_PAGES.includes(f.rel) || f.rel === "index.html" || f.rel === "app.html")
      text = text
        .replace(/<a\b[^>]*\shref="https:\/\/[^"]*"[^>]*>/g, "<a>")
        // Page « Vérifier cette version » (spec §28.4) : les commandes à recopier citent des
        // adresses en texte, dans <pre data-cmd><code>…</code></pre>. Seul un texte sans aucune
        // balise est admis (rien ne s'y charge) ; une balise dedans laisse tout le bloc contrôlé.
        .replace(/<pre\b[^>]*\sdata-cmd(?:="")?(?:\s[^>]*)?><code>[^<]*<\/code><\/pre>/g, "<pre></pre>")
        .replace(/<link rel="(?:canonical|alternate" hreflang="(?:fr|en|x-default))" href="https:\/\/shhgone\.com\/[a-z/-]*" \/>/g, "")
        // Aperçu de lien (scripts/seo-head.mjs) : adresse de la page et de son image, sur notre
        // domaine ; lues par les robots d'aperçu, jamais chargées par la page.
        .replace(/<meta property="og:(?:url|image)" content="https:\/\/shhgone\.com\/[a-z/.-]*" \/>/g, "")
        // JSON-LD des accueils : contrôlé à part (checkSeo) ; ses adresses (schema.org, la nôtre)
        // sont des identifiants, jamais chargés.
        .replace(JSON_LD, "");
    for (const url of findExternalUrls(text)) problems.push(`${f.rel} : adresse externe « ${url} » (aucune ressource tierce)`);
  }

  // Spec §35.1 : aucune statistique, aucun écouteur global d'erreurs, dans tout build.
  for (const f of all) {
    if (/\.(woff2?|png|jpe?g|gif|ico|webp|avif|wasm)$/i.test(f.rel)) continue;
    const text = f.data.toString("utf8");
    for (const w of findAnalytics(text)) problems.push(`${f.rel} : statistique « ${w} » (spec §35.1)`);
    for (const m of findErrorListeners(text)) problems.push(`${f.rel} : écouteur global d'erreurs « ${m} » (spec §35.1)`);
  }

  // « Mon compte » : ses routes et l'appel des passkeys sont là.
  if (pages.length > 0) {
    const scripts = all.filter((f) => /\.js$/.test(f.rel)).map((f) => f.data.toString("utf8"));
    if (!scripts.some((t) => t.includes("/api/account"))) problems.push("module de compte absent");
    if (!scripts.some((t) => PASSKEY_PROBE.test(t))) problems.push("appel des passkeys (navigator.credentials) absent");
  }

  for (const f of all)
    for (const x of INTERDITS) if (f.data.includes(x)) problems.push(`${f.rel} : « ${x} » (ancien service ou module d'essai)`);
  for (const f of all) if (/\.wasm$/i.test(f.rel) && !/^assets\/engine-[^/]+\.wasm$/.test(f.rel)) problems.push(`${f.rel} : seul le moteur (assets/engine-*.wasm) entre dans le site`);
  // Spec §28.3 : aucun import() dynamique, que l'empreinte SRI de index.html ne
  // couvrirait pas.
  for (const f of all) {
    if (!/\.m?js$/.test(f.rel)) continue;
    const n = f.data.toString("utf8").match(/(?<![\w$.])import\s*\(/g)?.length ?? 0;
    if (n > 0) problems.push(`${f.rel} : import() dynamique (${n} fois), interdit en production`);
  }
  // Moteur WebAssembly (spec moteur §7) : le .wasm vit dans son propre fichier, chargé à la demande avec
  // contrôle d'intégrité (fetch + integrity). Le script principal ne
  // contient aucun octet .wasm (magie « \0asm » version 1, en base64 ou en tableau de
  // nombres), ne cite aucun de ces fichiers sans son empreinte SHA-384, et aucun n'est orphelin.
  // Scripts du site (points d'entrée et morceaux partagés des pages séparées) : tout script
  // sous assets/ sauf les scripts lus avec leur empreinte : dictionnaire
  // anglais (données lues par fetch), et tout script de Worker
  // (« worker » dans le nom : le Worker anti-robot, assets/pow-worker-*.js, ; ou un Worker émis par Vite, ?worker). new Worker(url) n'ayant pas de contrôle
  // d'intégrité, chacun doit être cité avec son empreinte SHA-384 (lu par fetch avec
  // `integrity`, puis lancé depuis un Blob).
  const WORKER = /^assets\/[^/]*worker[^/]*\.js$/i;
  const mains = all.filter((f) => /^assets\/(?!locale-)[^/]+\.js$/.test(f.rel) && !WORKER.test(f.rel)).map((f) => ({ rel: f.rel, text: f.data.toString("utf8") }));
  for (const m of mains) {
    if (m.text.includes("AGFzbQEAAAA") || /\b0,\s*97,\s*115,\s*109,\s*1,\s*0,\s*0,\s*0\b/.test(m.text))
      problems.push(`${m.rel} : octets WebAssembly en ligne dans le script principal : le moteur doit rester dans assets/engine-*.wasm, lu avec son empreinte`);
    const cited = new Set([...m.text.matchAll(/\/(assets\/(?:locale-[A-Za-z0-9_-]+\.js|[A-Za-z0-9._-]*worker[A-Za-z0-9._-]*\.js|[A-Za-z0-9._-]+\.wasm))/gi)].map((x) => x[1]));
    for (const rel of cited) {
      const data = byRel.get(rel);
      if (!data) problems.push(`${rel} : cité par le script principal, absent du site`);
      else if (!m.text.includes(sha384(data))) problems.push(`${rel} : son empreinte SHA-384 n'est pas inscrite dans le script principal (chargement sans contrôle d'intégrité)`);
    }
  }
  // Fichier du moteur qu'aucun script principal ne cite : orphelin
  // (chargé d'ailleurs, sans contrôle d'intégrité, ou inutile). Cité sans empreinte : ci-dessus.
  for (const f of all)
    if ((/^assets\/(?:[^/]+\.wasm|locale-[^/]+\.js)$/i.test(f.rel) || WORKER.test(f.rel)) && !mains.some((m) => m.text.includes(`/${f.rel}`)))
      problems.push(`${f.rel} : orphelin, aucun script principal ne le cite avec son empreinte SHA-384`);
  // Une seule langue au démarrage (D4) : le dictionnaire anglais (assets/locale-en-*.js, cité avec
  // son empreinte ci-dessus) n'est pas aussi dans le script principal.
  if (all.some((f) => /^assets\/locale-en-[^/]+\.js$/.test(f.rel)))
    for (const m of mains) if (m.text.includes(EN_PROBE)) problems.push(`${m.rel} : dictionnaire anglais dans le script principal (il doit rester dans assets/locale-en-*.js)`);
  // Moteur WebAssembly : précompressé comme le texte (vite.config.ts, COMPRESSIBLE ; servi par
  // static.go avec Content-Encoding).
  for (const f of all) {
    if (!/\.wasm$/i.test(f.rel) || f.data.length < 1024) continue;
    const missing = [".br", ".gz"].filter((e) => !byRel.has(f.rel + e));
    if (missing.length) problems.push(`${f.rel} : sans variante ${missing.join(" ni ")} : le moteur serait téléchargé sans compression`);
  }
  // A7 : polices et images du site sous assets/, nom à empreinte (Vite) : cache d'un an chez le
  // serveur Go (static.go, immutableAsset). Seuls les fichiers publics d'adresse fixe (icônes,
  // logo, manifeste) restent à la racine, en no-store.
  for (const f of all) {
    const font = /\.woff2?$/i.test(f.rel);
    const image = /\.(png|svg|webp|jpe?g|gif|avif)$/i.test(f.rel) && f.rel.includes("/");
    if ((font || image) && !/^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(f.rel)) problems.push(`${f.rel} : police ou image sans empreinte hors de assets/ (A7 : pas de cache long)`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  // --version x.y.z : numéro publié attendu (Release) ; la valeur suit l'option.
  const iv = args.indexOf("--version");
  const version = iv >= 0 ? (args[iv + 1] ?? "") : undefined;
  // --comptes : ancienne option, sans effet (le compte est toujours dans le site), encore donnée par des scripts de déploiement.
  const rest = args.filter((a, i) => a !== "--comptes" && a !== "--essai" && (iv < 0 || (i !== iv && i !== iv + 1)));
  const dir = rest[0] ?? join(fileURLToPath(new URL("..", import.meta.url)), "dist");
  // Pages d'information exigées et référencement contrôlé (checkSeo) ; --essai : petits sites des tests, qui n'en ont pas.
  const problems = args.includes("--essai") ? checkDist(dir) : checkDist(dir, [...INFO_PAGES, ...EN_PAGES], true);
  if (version !== undefined) problems.push(...checkVersion(dir, version));
  if (problems.length > 0) {
    for (const p of problems) console.error(`check-dist : ${p}`);
    process.exit(1);
  }
  // Information seulement (D42-112) : jamais un échec.
  for (const t of tailles(dir)) console.log(`check-dist : ${t}`);
  console.log(`check-dist : ${dir} conforme`);
}
