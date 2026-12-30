import { svelte } from "@sveltejs/vite-plugin-svelte";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, defineConfig, type Plugin } from "vite";
import { addSri, sha384 } from "./scripts/sri.mjs";
import { esc, seoHead, SITE_ORIGIN } from "./scripts/seo-head.mjs";

/**
 * Intégrité des sous-ressources (spec §28.3) : une empreinte SHA-384 sur chaque script et
 * feuille de style de index.html, calculée sur les fichiers écrits. Le navigateur refuse
 * alors tout script ou style dont les octets ne correspondent pas ; l'empreinte de
 * index.html fixe tout ce qu'il charge. Contrôle : scripts/check-dist.mjs. precompress
 * passe après (closeBundle).
 */
export function sri(): Plugin {
  let outDir = "";
  return {
    name: "shh-sri",
    apply: "build",
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
    },
    // Toutes les pages de la racine (index.html et les pages séparées, écrites juste avant).
    writeBundle: {
      sequential: true,
      handler() {
        const read = (rel: string) => {
          try {
            return readFileSync(join(outDir, rel));
          } catch {
            return null;
          }
        };
        for (const f of readdirSync(outDir)) {
          if (!f.endsWith(".html")) continue;
          const page = join(outDir, f);
          writeFileSync(page, addSri(readFileSync(page, "utf8"), read, "/"));
        }
      },
    },
  };
}

/**
 * Colle de wasm-bindgen : sans argument, son initialisation lirait le .wasm voisin
 * (`new URL('shhdrop_wasm_bg.wasm', import.meta.url)`), que Vite émettrait ou intégrerait sans
 * empreinte. Nos appels donnent toujours le module compilé : ce chemin est remplacé par une
 * erreur. Le build échoue si la colle change de forme (contrôle : scripts/check-dist.mjs).
 */
export function engineGlue(): Plugin {
  const DEFAULT = "new URL('shhdrop_wasm_bg.wasm', import.meta.url)";
  return {
    name: "shh-engine-glue",
    enforce: "pre",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("/src/engine/pkg/shhdrop_wasm.js")) return null;
      if (code.split(DEFAULT).length !== 2) this.error("shh-engine : colle de wasm-bindgen inattendue (chemin par défaut du .wasm)");
      return { code: code.replace(DEFAULT, '(() => { throw new Error("moteur_sans_source"); })()'), map: null };
    },
  };
}

/**
 * Moteur WebAssembly (spec moteur §7). ./source, importé par un module de src/engine/, est
 * remplacé par source.verified.ts ; tout autre chemin vers src/engine/source.ts arrête le build
 * (le .wasm y serait lu sans empreinte). Le .wasm est écrit sous assets/engine-EMPREINTE.wasm ;
 * son adresse et son empreinte SHA-384 vont dans le module virtuel virtual:shh-engine, donc dans
 * le script, jamais ses octets.
 */
export function engineWasm(): Plugin {
  const VIRTUAL = "virtual:shh-engine";
  const here = fileURLToPath(new URL(".", import.meta.url));
  let code = "";
  return {
    ...engineGlue(),
    name: "shh-engine",
    apply: "build",
    enforce: "pre", // avant la résolution de Vite, pour remplacer ./source
    buildStart() {
      const wasm = readFileSync(join(here, "src/engine/pkg/shhdrop_wasm_bg.wasm"));
      const fileName = `assets/engine-${createHash("sha256").update(wasm).digest("base64url").slice(0, 8)}.wasm`;
      this.emitFile({ type: "asset", fileName, source: wasm });
      code = `export const src = ${JSON.stringify("/" + fileName)}; export const integrity = ${JSON.stringify(sha384(wasm))};`;
    },
    resolveId(source, importer) {
      if (source === VIRTUAL) return "\0" + VIRTUAL;
      const from = importer?.replace(/\\/g, "/") ?? "";
      if (/^\.\/source(?:\.ts)?$/.test(source) && from.includes("/src/engine/")) return join(here, "src/engine/source.verified.ts");
      return null;
    },
    load(id) {
      if (id.replace(/\\/g, "/").endsWith("/src/engine/source.ts")) this.error(`shh-engine : src/engine/source.ts (lecture sans empreinte) n'entre jamais dans un build`);
      return id === "\0" + VIRTUAL ? code : null;
    },
  };
}

/**
 * Worker de la preuve de travail anti-robot (spec §28.3) : new Worker(url)
 * n'a pas de contrôle d'intégrité. ./pow-source, importé par un module de src/captcha/, est
 * remplacé par pow-source.verified.ts ; tout autre chemin vers src/captcha/pow-source.ts arrête le build (son Worker
 * serait lancé sans empreinte). Au premier import de virtual:shh-pow, pow.worker.ts
 * est construit à part en script classique et écrit sous assets/pow-worker-EMPREINTE.js ; son
 * adresse et son empreinte SHA-384 vont dans le script (lu par fetch avec `integrity`, puis Worker
 * depuis un Blob). Contrôle : scripts/check-dist.mjs (cité avec son empreinte, jamais orphelin).
 */
export function powWorker(): Plugin {
  const VIRTUAL = "virtual:shh-pow";
  const here = fileURLToPath(new URL(".", import.meta.url));
  return {
    name: "shh-pow",
    apply: "build",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === VIRTUAL) return "\0" + VIRTUAL;
      const from = importer?.replace(/\\/g, "/") ?? "";
      if (/^\.\/pow-source(?:\.ts)?$/.test(source) && from.includes("/src/captcha/")) return join(here, "src/captcha/pow-source.verified.ts");
      return null;
    },
    async load(id) {
      if (id.replace(/\\/g, "/").endsWith("/src/captcha/pow-source.ts")) this.error("shh-pow : src/captcha/pow-source.ts (Worker sans empreinte) n'entre jamais dans un build");
      if (id !== "\0" + VIRTUAL) return null;
      const out = await build({
        configFile: false,
        root: here,
        logLevel: "warn",
        build: { write: false, sourcemap: false, lib: { entry: join(here, "src/captcha/pow.worker.ts"), name: "shhPow", formats: ["iife"], fileName: () => "pow.js" } },
      });
      const outputs = (Array.isArray(out) ? out : [out]).flatMap((o) => ("output" in o ? o.output : []));
      const chunk = outputs.find((c) => c.type === "chunk");
      if (!chunk || chunk.type !== "chunk" || outputs.length !== 1) this.error("shh-pow : build du Worker inattendu");
      const worker = Buffer.from(chunk.code);
      const fileName = `assets/pow-worker-${createHash("sha256").update(worker).digest("base64url").slice(0, 8)}.js`;
      this.emitFile({ type: "asset", fileName, source: worker });
      return `export const src = ${JSON.stringify("/" + fileName)}; export const integrity = ${JSON.stringify(sha384(worker))};`;
    },
  };
}

/**
 * Une seule langue au démarrage (rapport de performance, D4) : ./en-source, importé par
 * src/i18n/, est remplacé par en-source.verified.ts en production : le dictionnaire anglais est écrit en
 * JSON sous assets/locale-en-EMPREINTE.js (extension .js : cache immuable et compression du
 * serveur Go, sans le changer) ; son adresse et son empreinte SHA-384 vont dans le script, jamais
 * ses textes. Contrôle : scripts/check-dist.mjs.
 */
export function langAsset(): Plugin {
  const VIRTUAL = "virtual:shh-lang";
  const here = fileURLToPath(new URL(".", import.meta.url));
  let code = "";
  return {
    name: "shh-lang",
    apply: "build",
    enforce: "pre",
    async buildStart() {
      // Type stripping de Node (en.ts n'a que des types effaçables) : mêmes textes que le source.
      const { en } = (await import(pathToFileURL(join(here, "src/i18n/en.ts")).href)) as { en: Record<string, string> };
      const data = Buffer.from(JSON.stringify(en));
      const fileName = `assets/locale-en-${createHash("sha256").update(data).digest("base64url").slice(0, 8)}.js`;
      this.emitFile({ type: "asset", fileName, source: data });
      code = `export const src = ${JSON.stringify("/" + fileName)}; export const integrity = ${JSON.stringify(sha384(data))};`;
    },
    resolveId(source, importer) {
      if (source === VIRTUAL) return "\0" + VIRTUAL;
      const from = importer?.replace(/\\/g, "/") ?? "";
      if (/^\.\/en-source(?:\.ts)?$/.test(source) && from.includes("/src/i18n/")) return join(here, "src/i18n/en-source.verified.ts");
      return null;
    },
    load(id) {
      return id === "\0" + VIRTUAL ? code : null;
    },
  };
}

/**
 * Pages séparées : chaque page d'information a son propre fichier
 * HTML (security.html, terms.html…), copié du gabarit page.html, avec son titre, sa description,
 * son adresse canonique et son contenu déjà écrits (rendu Svelte côté serveur, en français, par
 * src/pages/prerender.ts). Le script de ces pages (src/pages/main.ts) ne contient ni moteur
 * ni compte. Les attributs style du rendu sont retirés (la CSP n'admet aucun style en
 * ligne ; le script les pose au montage), les images importées pointent vers leurs fichiers
 * construits. À placer AVANT sri : chaque page reçoit ensuite ses empreintes.
 */
export { SITE_ORIGIN };
export const PAGE_PATHS = ["/security", "/privacy", "/terms", "/legal", "/report", "/verify", "/contact", "/status"] as const;
export function infoPages(): Plugin {
  const here = fileURLToPath(new URL(".", import.meta.url));
  let outDir = "";
  let configFile: string | undefined;
  let mode = "";
  return {
    name: "shh-info-pages",
    config: () => ({ build: { rollupOptions: { input: { index: join(here, "index.html"), accueil: join(here, "accueil.html"), page: join(here, "page.html") } } } }),
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
      configFile = c.configFile;
      mode = c.mode;
    },
    // Développement : « /security » sert le gabarit, rempli par le script.
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const p = (req.url ?? "").split("?")[0]!;
        const sansEn = p === "/en" ? "/" : p.startsWith("/en/") ? p.slice(3) : p;
        if ((PAGE_PATHS as readonly string[]).includes(sansEn.replace(/\.html$/, ""))) req.url = "/page.html";
        // Accueil : sa propre page (src/accueil/main.ts).
        else if (sansEn === "/") req.url = "/accueil.html";
        next();
      });
    },
    writeBundle: {
      order: "pre",
      sequential: true,
      async handler(_opts, bundle) {
        const template = readFileSync(join(outDir, "page.html"), "utf8");
        // Images importées par les composants : adresse de développement → fichier construit.
        const assets = new Map<string, string>();
        for (const f of Object.values(bundle)) {
          if (f.type !== "asset") continue;
          for (const o of (f as { originalFileNames?: string[] }).originalFileNames ?? []) assets.set("/" + o.replace(/\\/g, "/"), "/" + f.fileName);
        }
        const { createServer } = await import("vite");
        const vite = await createServer({ configFile, mode, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
        try {
          const { renderPage, renderHome, renderShell, PAGE_FILES } = (await vite.ssrLoadModule("/src/pages/prerender.ts")) as {
            renderPage: (n: string, lang?: "fr" | "en") => { body: string; title: string; description: string; path: string | undefined };
            renderHome: (lang?: "fr" | "en") => { body: string; title: string; description: string; path: string | undefined };
            renderShell: () => string;
            PAGE_FILES: Record<string, string>;
          };
          const clean = (raw: string, file: string) => {
            const body = raw
              .replace(/\sstyle="[^"]*"/g, "")
              .replace(/\ssrc="([^"]*?\/src\/[^"]+)"/g, (_m, u: string) => {
                const to = assets.get(u);
                if (!to) throw new Error(`pages séparées : ${u} sans fichier construit`);
                return ` src="${to}"`;
              });
            if (/\b(?:href|src)="[^"]*\/src\//.test(body)) throw new Error(`pages séparées : ${file} cite encore /src/`);
            return body;
          };
          // Pages bilingues (app/langues.ts) : chaque page indexée a sa
          // version anglaise « /en… » ; les deux se citent (hreflang fr, en, x-default = fr), avec
          // leur aperçu de lien (Open Graph) et, pour l'accueil, le JSON-LD (scripts/seo-head.mjs).
          const robots = (path: string | undefined, lang: "fr" | "en" = "fr", title = "", description = "") => seoHead({ path, lang, title, description });
          // Rapidité (28 novembre) : une page dont le contenu ou le squelette est déjà écrit au build
          // s'affiche sans script ; ses scripts sont demandés en priorité basse, après les feuilles
          // de style, l'image d'ambiance et les polices qui font le premier affichage.
          const basse = (html: string) => {
            const out = html.replace(/<script type="module" crossorigin src=/g, '<script type="module" fetchpriority="low" crossorigin src=').replace(/<link rel="modulepreload" crossorigin href=/g, '<link rel="modulepreload" fetchpriority="low" crossorigin href=');
            if (!out.includes('fetchpriority="low"')) throw new Error("pages séparées : script de la page introuvable (priorité basse)");
            return out;
          };
          const inLang = (html: string, lang: "fr" | "en", title: string, description: string) => {
            const out = html
              .replace('<html lang="fr"', `<html lang="${lang}"`)
              .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
              .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, (_m, a: string, b: string) => a + esc(description) + b);
            if (!out.includes(`<html lang="${lang}"`)) throw new Error("pages séparées : <html lang> introuvable");
            return out;
          };
          // Accueil (référencement) : sa page (accueil.html, script src/accueil/main.ts) devient
          // index.html et en.html, son contenu écrit entre deux repères. L'application (index.html
          // construit) devient app.html.
          {
            const indexFile = join(outDir, "index.html");
            const accueilFile = join(outDir, "accueil.html");
            // app.html : servie pour les adresses de l'application (« /account », « /login »…) et le
            // 404 (serveur Go, static.go). « noindex » : ce ne sont pas des pages à indexer. Squelette (U13) : la coque sans contenu (ambiance et logo
            // visibles, le reste caché par base.css tant que #app porte data-squelette), au lieu
            // d'un écran vide avant le script.
            const appHtml = readFileSync(indexFile, "utf8");
            const vide = '<div id="app"><!--shh-home--></div>';
            if (!appHtml.includes(vide)) throw new Error(`index.html sans ${vide}`);
            const squelette = `<div id="app" data-squelette><!--shh-shell-->${clean(renderShell(), "app.html")}<!--/shh-shell--></div>`;
            writeFileSync(join(outDir, "app.html"), basse(appHtml).replace("</head>", robots(undefined) + "</head>").replace(vide, squelette));
            const html = readFileSync(accueilFile, "utf8");
            if (!html.includes(vide)) throw new Error(`accueil.html sans ${vide}`);
            const r = renderHome();
            // Titre d'onglet : celui d'accueil.html ; description de la page.
            const desc = (h: string, d: string) => h.replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, (_m, a: string, b: string) => a + esc(d) + b);
            writeFileSync(indexFile, basse(desc(html, r.description)).replace("</head>", robots(r.path, "fr", r.title, r.description) + "</head>").replace("<!--shh-home-->", `<!--shh-home-->${clean(r.body, "index.html")}<!--/shh-home-->`));
            // Version anglaise de l'accueil : en.html, servie sous « /en » (static.go).
            const e = renderHome("en");
            writeFileSync(
              join(outDir, "en.html"),
              basse(inLang(html, "en", e.title, e.description))
                .replace("</head>", robots(e.path, "en", e.title, e.description) + "</head>")
                .replace("<!--shh-home-->", `<!--shh-home-->${clean(e.body, "en.html")}<!--/shh-home-->`),
            );
            rmSync(accueilFile);
          }
          // Version anglaise : « en-<fichier> » (en-security.html…), servie sous « /en/<page> ».
          for (const lang of ["fr", "en"] as const)
            for (const [name, frFile] of Object.entries(PAGE_FILES)) {
              const file = lang === "en" ? "en-" + frFile : frFile;
              const r = renderPage(name, lang);
              const body = clean(r.body, file);
              const html = basse(inLang(template, lang, r.title, r.description))
                .replace("</head>", robots(r.path, lang, r.title, r.description) + "</head>")
                .replace("<!--shh-page-->", body);
              if (!html.includes(body)) throw new Error(`pages séparées : ${file} sans contenu`);
              writeFileSync(join(outDir, file), html);
            }
        } finally {
          await vite.close();
        }
        rmSync(join(outDir, "page.html"));
      },
    },
  };
}

/**
 * Version du site affichée dans le pied de page : hash court du commit, sans
 * secret. SHH_BUILD_ID (CI, image Docker) sinon `git rev-parse --short=7 HEAD` ; 7 à 40 chiffres
 * hexadécimaux, ramenés à 7. Même commit, même valeur : la construction reste reproductible
 * (spec §28).
 * Build (`vite build`) : sans identifiant valide, le build ÉCHOUE (une image marquée « dev » ne pourrait jamais correspondre au build public).
 * « dev » seulement pour `vite dev` et les tests (command « serve »).
 */
export function buildId(command: "build" | "serve"): string {
  let id = process.env.SHH_BUILD_ID ?? "";
  if (id === "") {
    try {
      id = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      id = "";
    }
  }
  if (/^[0-9a-f]{7,40}$/.test(id)) return id.slice(0, 7);
  if (command === "serve") return "dev";
  throw new Error(
    `identifiant de build absent ou invalide (« ${id} ») : donner SHH_BUILD_ID=$(git rev-parse --short=7 HEAD), 7 à 40 chiffres hexadécimaux minuscules, ou construire depuis un dépôt git`,
  );
}

/**
 * Numéro de version publié (« 1.0.1 »), affiché dans le pied de page à la place du commit
 * (demande du propriétaire du 4 décembre). Le numéro est choisi à l'étiquette web-v<x.y.z>, après
 * le commit : il ne peut venir que de l'environnement, SHH_VERSION, donné par la Release
 * (release.yml, et ci.yml qu'elle appelle : job repro et image comparée) et par qui refait le build
 * d'une version (README du déploiement §3.3, deploy/construire-image.sh). Même forme que
 * l'étiquette (version_valide, deploy/provenance.sh).
 * Absent ou vide : null (CI ordinaire, préproduction) ; le pied de page montre alors le
 * commit. Présent mais hors format : le build ÉCHOUE (jamais un numéro faux ni un repli
 * silencieux, qui casserait la reproductibilité de la Release sans le dire).
 * Le numéro entre dans les octets du site : un build de la même étiquette sans le même
 * SHH_VERSION ne donne pas le même site (la Release le vérifie, job manifeste et image).
 */
export function buildVersion(): string | null {
  const v = process.env.SHH_VERSION ?? "";
  if (v === "") return null;
  if (VERSION_RE.test(v)) return v;
  throw new Error(`numéro de version invalide (SHH_VERSION=« ${v} ») : x.y.z attendu, comme l'étiquette web-v<x.y.z>, ou rien`);
}

/** Forme d'un numéro de version publié : celle des étiquettes web-v<x.y.z> (deploy/provenance.sh, version_valide). */
export const VERSION_RE = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;

/** Types précompressés : texte, et le moteur WebAssembly (spec moteur §7 ; les images et polices le
 * sont déjà) ; mêmes extensions que static.go. */
export const COMPRESSIBLE = /\.(js|css|html|svg|webmanifest|xml|txt|wasm)$/;

/**
 * Vitesse (retours CLEAN2) : à côté de chaque fichier texte (ou .wasm) de plus de 1 Kio, une variante
 * brotli (.br, qualité 11) et gzip (.gz, niveau 9, sans date : reproductible), servies par le
 * serveur Go selon Accept-Encoding. Les octets décompressés sont identiques (SRI inchangée ;
 * contrôle : scripts/check-dist.mjs).
 */
export function precompress(): Plugin {
  let outDir = "";
  return {
    name: "shh-precompress",
    apply: "build",
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
    },
    closeBundle() {
      // Build raté : dist/ peut manquer ; ne pas masquer l'erreur d'origine par un ENOENT.
      if (!existsSync(outDir)) return;
      const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
      for (const f of walk(outDir)) {
        if (!COMPRESSIBLE.test(f)) continue;
        const data = readFileSync(f);
        if (data.length < 1024) continue;
        writeFileSync(f + ".br", brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }));
        writeFileSync(f + ".gz", gzipSync(data, { level: 9 }));
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [svelte(), infoPages(), sri(), engineWasm(), powWorker(), langAsset(), precompress()],
  define: { __SHH_BUILD__: JSON.stringify(buildId(command)), __SHH_VERSION__: JSON.stringify(buildVersion()), __BILINGUE__: "true" },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    sourcemap: false,
  },
}));
