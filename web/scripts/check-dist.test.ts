// check-dist.mjs (UI §14.3, A41) : le site construit, sans reste de l'ancien service.
import { execFileSync } from "node:child_process";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { checkDist, checkSeo, checkVersion, findExternalUrls, INDEXED_FILES, tailles } from "./check-dist.mjs";
import { addSri, checkSri, sha384 } from "./sri.mjs";
import { seoHead } from "./seo-head.mjs";

const SCRIPT = fileURLToPath(new URL("./check-dist.mjs", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const PROD_INDEX = `<!doctype html><html><head>\n<meta charset="utf-8" />\n<script type="module" crossorigin src="/assets/index-a.js"></script>\n</head><body></body></html>`;
/** Site d'essai ; `sri` (défaut) : index.html reçoit les empreintes comme au build (spec §28.3). */
function site(input: Record<string, string>, sri = true): string {
  const d = mkdtempSync(join(tmpdir(), "check-dist-"));
  dirs.push(d);
  const files: Record<string, string> = { ...input };
  if (sri) files["assets/index-a.js"] ??= "console.info(1)"; // le script que charge PROD_INDEX
  for (const page of Object.keys(files).filter((f) => !f.includes("/") && f.endsWith(".html"))) {
    if (!sri || files[page] === undefined) continue;
    try {
      files[page] = addSri(files[page]!, (rel: string) => (files[rel] === undefined ? null : Buffer.from(files[rel]!)));
    } catch {
      // ressource absente du site d'essai : la page reste telle quelle (le test porte sur autre chose)
    }
  }
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(d, name, ".."), { recursive: true });
    writeFileSync(join(d, name), text);
  }
  return d;
}

/** Lance le script comme en CI ; rend le code de sortie et stderr. */
function run(args: string[]): { code: number; err: string } {
  try {
    execFileSync(process.execPath, [SCRIPT, "--essai", ...args], { stdio: "pipe" });
    return { code: 0, err: "" };
  } catch (e) {
    const x = e as { status: number; stderr: Buffer };
    return { code: x.status, err: x.stderr.toString() };
  }
}

describe("check-dist.mjs", () => {
  // Pages séparées : exigées par le vrai build (INFO_PAGES).
  it("pages séparées : chaque page existe, a ses empreintes, son contenu écrit, aucun style en ligne, et ne charge pas le moteur", () => {
    const PAGE = (body: string, js = "page-a.js") =>
      `<!doctype html><html><head>\n<script type="module" crossorigin src="/assets/${js}"></script>\n</head><body><div id="app">${body}</div></body></html>`;
    // Accueil écrit au build : index.html avec son contenu entre repères, app.html sans.
    const HOME = (body: string) => PROD_INDEX.replace("<body></body>", `<body><div id="app"><!--shh-home-->${body}<!--/shh-home--></div></body>`);
    const APP = PROD_INDEX.replace("<body></body>", '<body><div id="app"><!--shh-home--></div></body>');
    const COMPTE = 'fetch(o+"/api/account/signin/begin");globalThis.navigator?.credentials';
    const ok = { "index.html": HOME("<h1>Un lien</h1>"), "app.html": APP, "assets/index-a.js": "console.info(1)", "assets/app-c.js": COMPTE, "security.html": PAGE("<h1>Sécurité</h1><p>…</p>"), "assets/page-a.js": "console.info(2)" };
    expect(checkDist(site(ok), ["security.html"])).toEqual([]);
    expect(checkDist(site({ ...ok, "index.html": PROD_INDEX }), ["security.html"])).toContain("index.html : accueil non écrit (repères <!--shh-home--> absents)");
    expect(checkDist(site({ ...ok, "index.html": HOME("<p>x</p>") }), ["security.html"])).toContain("index.html : accueil écrit sans titre h1");
    expect(checkDist(site({ ...ok, "index.html": HOME('<h1 style="x">U</h1>') }), ["security.html"])).toContain("index.html : attribut style dans l'accueil écrit (CSP)");
    expect(checkDist(site({ ...ok, "index.html": HOME('<h1>U</h1><a href="https://github.com/x">code</a>') }), ["security.html"])).toEqual([]);
    expect(checkDist(site({ ...ok, "index.html": HOME('<h1>U</h1><img src="/src/a.png">') }), ["security.html"])).toContain("index.html : adresse de développement (/src/) dans l'accueil écrit");
    expect(checkDist(site({ ...ok, "security.html": PAGE("<h1>S</h1><!--shh-page-->") }), ["security.html"])).toContain("security.html : gabarit non rempli");
    const { "app.html": _a, ...noApp } = ok;
    expect(checkDist(site(noApp), ["security.html"])).toContain("app.html : page de l'application sans accueil écrit absente");
    expect(checkDist(site({ ...ok, "app.html": HOME("<h1>U</h1>") }), ["security.html"])).toContain("app.html : contient l'accueil écrit (il ne doit pas s'afficher sur les autres adresses)");
    // Squelette (U13) : la coque sans contenu ; ses liens sortants (pied de page) sont admis.
    const SHELL = (inner: string) => PROD_INDEX.replace("<body></body>", `<body><div id="app" data-squelette><!--shh-shell-->${inner}<!--/shh-shell--></div></body>`);
    const coque = '<header><a class="logo" href="/">S</a></header> <main id="contenu"><!----><!----></main> <footer><a href="https://github.com/x">code</a></footer>';
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque) }), ["security.html"])).toEqual([]);
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque.replace("<!----><!---->", "<h1>Se connecter</h1>")) }), ["security.html"])).toContain("app.html : squelette avec du contenu (titre ou contenu principal)");
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque.replace("<!----><!---->", "<p>x</p>")) }), ["security.html"])).toContain("app.html : squelette avec du contenu (titre ou contenu principal)");
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque.replace("<header>", '<header style="x">')) }), ["security.html"])).toContain("app.html : attribut style dans le squelette (CSP)");
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque + '<img src="/src/a.png">') }), ["security.html"])).toContain("app.html : adresse de développement (/src/) dans le squelette");
    expect(checkDist(site({ ...ok, "app.html": SHELL(coque + '<img src="https://pistage.example/p.png">') }), ["security.html"]).join("\n")).toMatch(/app\.html : adresse externe/);
    expect(checkDist(site({ ...ok, "app.html": PROD_INDEX.replace("<body></body>", '<body><div id="app"><p>x</p></div></body>') }), ["security.html"])).toContain("app.html : contient l'accueil écrit (il ne doit pas s'afficher sur les autres adresses)");
    const { "security.html": _p, ...noPage } = ok;
    expect(checkDist(site(noPage), ["security.html"])).toContain("security.html : page d'information absente");
    expect(checkDist(site({ ...ok, "security.html": PAGE("") }), ["security.html"]).join("\n")).toMatch(/contenu non écrit/);
    expect(checkDist(site({ ...ok, "security.html": PAGE('<h1 style="x">S</h1>') }), ["security.html"]).join("\n")).toMatch(/attribut style/);
    expect(checkDist(site({ ...ok, "security.html": PAGE('<h1>S</h1><img src="/src/assets/a.png">') }), ["security.html"]).join("\n")).toMatch(/adresse de développement/);
    expect(checkDist(site({ ...ok, "assets/page-a.js": 'const e="/assets/engine-x.wasm";' }), ["security.html"]).join("\n")).toMatch(/cite le moteur/);
    expect(checkDist(site({ ...ok, "security.html": PAGE('<h1>S</h1><a href="https://github.com/x">code</a>') }), ["security.html"])).toEqual([]);
    // Commandes à recopier (page « Vérifier », spec §28.4) : adresses en texte seul admises ; une
    // balise dans le bloc, ou un bloc hors d'une page d'information, reste contrôlé.
    const cmd = (inner: string) => `<h1>V</h1><pre class="cmd" tabindex="0" data-cmd=""><code>${inner}</code></pre>`;
    expect(checkDist(site({ ...ok, "security.html": PAGE(cmd("curl -fsSLO https://github.com/x/release.json")) }), ["security.html"])).toEqual([]);
    expect(checkDist(site({ ...ok, "security.html": PAGE(cmd('x <img src="https://pistage.example/p.png"> y')) }), ["security.html"]).join("\n")).toMatch(/security\.html : adresse externe « https:\/\/pistage\.example/);
    expect(checkDist(site({ ...ok, "security.html": PAGE('<h1>V</h1><pre class="cmd"><code>https://evil.example/x</code></pre>') }), ["security.html"]).join("\n")).toMatch(/adresse externe « https:\/\/evil\.example/);
    // Versions anglaises : <html lang="en">, accueil anglais écrit.
    const EN_HOME = HOME("<h1>One link</h1>").replace("<html", '<html lang="en"');
    const EN_PAGE = PAGE("<h1>Security</h1>").replace("<html", '<html lang="en"');
    const en = { ...ok, "en.html": EN_HOME, "en-security.html": EN_PAGE };
    const P = ["security.html", "en.html", "en-security.html"];
    expect(checkDist(site(en), P)).toEqual([]);
    expect(checkDist(site({ ...en, "en-security.html": PAGE("<h1>Security</h1>") }), P)).toContain('en-security.html : version anglaise sans <html lang="en">');
    expect(checkDist(site({ ...en, "en.html": APP.replace("<html", '<html lang="en"') }), P)).toContain("en.html : accueil anglais non écrit (sans titre h1)");
    const { "en.html": _e, ...noEn } = en;
    expect(checkDist(site(noEn), P)).toContain("en.html : page d'information absente");
    const alt = '<link rel="alternate" hreflang="en" href="https://shhgone.com/en/security" />';
    expect(checkDist(site({ ...en, "security.html": PAGE("<h1>S</h1>").replace("</head>", alt + "</head>") }), P)).toEqual([]);
    expect(checkDist(site({ ...en, "security.html": PAGE("<h1>S</h1>").replace("</head>", alt.replace("shhgone.com", "evil.example") + "</head>") }), P).join("\n")).toMatch(/adresse externe/);
    // « Mon compte » : ses routes et l'appel des passkeys sont exigés.
    expect(checkDist(site({ ...ok, "assets/app-c.js": "1" }), ["security.html"])).toEqual(["module de compte absent", "appel des passkeys (navigator.credentials) absent"]);
    expect(checkDist(site({ ...ok, "assets/index-a.js": 'const e="/assets/engine-AbCd1234.wasm";' }), ["security.html"]).join("\n")).toMatch(/index\.html : assets\/index-a\.js cite le moteur de chiffrement/);
  });

  it("A7 : police ou image hors de assets/ ou sans empreinte → refus (pas de cache long)", () => {
    const ok = site({ "index.html": PROD_INDEX, "assets/mona-sans-AbCdEf12.woff2": "w", "assets/grain-AbCdEf12.png": "p", "assets/motif-AbCdEf12.svg": "<svg/>" });
    expect(checkDist(ok)).toEqual([]);
    for (const bad of ["fonts/mona-sans.woff2", "assets/grain.png", "assets/motif.svg", "assets/aurora-ink.png"]) {
      const d = site({ "index.html": PROD_INDEX, [bad]: "x" });
      expect(checkDist(d).join("\n")).toContain(`${bad} : police ou image sans empreinte`);
    }
    // Fichiers publics d'adresse fixe (icônes, manifeste) : permis à la racine.
    expect(checkDist(site({ "index.html": PROD_INDEX, "favicon.ico": "i", "icon-192.png": "p", "logo.svg": "<svg/>" }))).toEqual([]);
  });

  it("D4 : fichier de langue cité avec son empreinte, jamais orphelin ; anglais absent du script principal", () => {
    const lang = '{"accueil.h1":"Speak freely. It disappears."}';
    const ok = site({ "index.html": PROD_INDEX, "assets/index-a.js": `const s="/assets/locale-en-AbCdEf12.js",i="${sha384(Buffer.from(lang))}";`, "assets/locale-en-AbCdEf12.js": lang });
    expect(checkDist(ok)).toEqual([]);
    const orphan = site({ "index.html": PROD_INDEX, "assets/locale-en-AbCdEf12.js": lang });
    expect(checkDist(orphan).join("\n")).toContain("assets/locale-en-AbCdEf12.js : orphelin");
    const noSri = site({ "index.html": PROD_INDEX, "assets/index-a.js": 'const s="/assets/locale-en-AbCdEf12.js";', "assets/locale-en-AbCdEf12.js": lang });
    expect(checkDist(noSri).join("\n")).toContain("assets/locale-en-AbCdEf12.js : son empreinte SHA-384");
    const both = site({ "index.html": PROD_INDEX, "assets/index-a.js": `const s="/assets/locale-en-AbCdEf12.js",i="${sha384(Buffer.from(lang))}",t="Speak freely. It disappears.";`, "assets/locale-en-AbCdEf12.js": lang });
    expect(checkDist(both).join("\n")).toContain("dictionnaire anglais dans le script principal");
  });

  it("site sans ses pages d'information : refusé", () => {
    const d = site({ "index.html": PROD_INDEX, "assets/index-a.js": "console.info(1)" });
    expect(() => execFileSync(process.execPath, [SCRIPT, d], { stdio: "pipe" })).toThrow(/privacy/);
  });

  it("passe sans marque", () => {
    const d = site({ "index.html": PROD_INDEX, "assets/index-a.js": "console.info(1)" });
    expect(run([d])).toEqual({ code: 0, err: "" });
  });

  it("reste de l'ancien service ou module d'essai : refusé ; seul le moteur entre en .wasm", () => {
    for (const x of ["shhdrop_salon_wasm", "shhdrop_jetons_wasm", "/api/shares", "/api/rooms", "/api/payment"])
      expect(checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": `f("${x}")` }))).toEqual([`assets/index-a.js : « ${x} » (ancien service ou module d'essai)`]);
    expect(checkDist(site({ "index.html": PROD_INDEX, "assets/salon-AbCd1234.wasm": "\0asm" }))).toContain("assets/salon-AbCd1234.wasm : seul le moteur (assets/engine-*.wasm) entre dans le site");
  });

  it("--comptes (ancienne option des scripts de déploiement) : sans effet", () => {
    expect(run(["--comptes", site({ "index.html": PROD_INDEX })])).toEqual({ code: 0, err: "" });
  });

  it("échoue sur un import() dynamique dans un script (spec §28.3) ; import.meta reste permis", () => {
    const d = site({
      "index.html": PROD_INDEX,
      "assets/index-a.js": "const u=import.meta.url;a(()=>import(`./QrCode-x.js`));b(()=>import ('./y.js'))",
      "assets/w.css": "a{content:'import('}",
    });
    const r = run([d]);
    expect(r.code).toBe(1);
    expect(r.err.trim().split("\n")).toEqual(["check-dist : assets/index-a.js : import() dynamique (2 fois), interdit en production"]);
    expect(run([site({ "index.html": PROD_INDEX, "assets/index-a.js": "const u=import.meta.url;x.reimport(1)" })])).toEqual({ code: 0, err: "" });
  });

  it("aucune ressource tierce : échoue sur une adresse http(s):// ou //hôte dans index.html ou le CSS ; espaces de noms SVG admis", () => {
    const svg = "a{background:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E\")}";
    const svgEnc = "a{background:url(\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27%3E%3C/svg%3E\")}";
    expect(checkDist(site({ "index.html": PROD_INDEX, "assets/a.css": svg + svgEnc }))).toEqual([]);
    const font = "@font-face{src:url(https://fonts.gstatic.com/x.woff2)}";
    const page = PROD_INDEX.replace("</head>", '<link rel="icon" href="//cdn.example/i.png"></head>');
    expect(checkDist(site({ "index.html": page, "assets/a.css": font, "b.css": "@import '//x.example/a.css';" }))).toEqual([
      "assets/a.css : adresse externe « https://fonts.gstatic.com/x.woff2 » (aucune ressource tierce)",
      "b.css : adresse externe « //x.example/a.css » (aucune ressource tierce)",
      "index.html : adresse externe « //cdn.example/i.png » (aucune ressource tierce)",
    ]);
    // Hors des pages et du CSS (scripts : messages) : non concerné par cette règle.
    expect(checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": 'const u="https://example.org/doc"' }))).toEqual([]);
    // Encodé, majuscules, &quot; : l'hôte reste visible.
    expect(findExternalUrls("HTTPS://Evil.example/a")).toEqual(["HTTPS://Evil.example/a"]);
    expect(findExternalUrls("url(&quot;https://evil.example/a&quot;)")).toEqual(["https://evil.example/a"]);
    expect(findExternalUrls("xmlns=%27http://www.w3.org/2000/svg%27 x=%27https://evil.example/b%27")).toEqual(["https://evil.example/b"]);
    expect(findExternalUrls('<a href="/x">//commentaire</a> a{b:c} /* // */')).toEqual([]);
  });

  it("échoue sur une statistique ou un écouteur global d'erreurs (spec §35.1) ; « scrollbar » passe", () => {
    const trap = { "assets/index-a.js": 'const s="x GTAG( y";navigator.sendBeacon(u);window.onerror = f', "assets/a.css": "::-webkit-scrollbar{}" };
    expect(checkDist(site({ "index.html": PROD_INDEX, ...trap }))).toEqual([
      "assets/index-a.js : statistique « gtag( » (spec §35.1)",
      "assets/index-a.js : statistique « sendbeacon » (spec §35.1)",
      "assets/index-a.js : écouteur global d'erreurs « window.onerror = » (spec §35.1)",
    ]);
  });

  it("SRI (spec §28.3) : échoue si un script ou une feuille de style n'a pas d'empreinte, ou une fausse ; passe avec la bonne", () => {
    const js = "console.info(1)";
    const page = (attrs: string) => `<!doctype html><html><head>\n<script type="module" crossorigin src="/assets/index-a.js"${attrs}></script>\n<link rel="stylesheet" crossorigin href="/assets/a.css">\n</head><body></body></html>`;
    const files = { "assets/index-a.js": js, "assets/a.css": "a{}" };
    const none = run([site({ "index.html": page(""), ...files }, false)]);
    expect(none.code).toBe(1);
    expect(none.err.trim().split("\n")).toEqual([
      "check-dist : index.html : /assets/index-a.js sans attribut integrity (spec §28.3)",
      "check-dist : index.html : /assets/a.css sans attribut integrity (spec §28.3)",
    ]);
    const wrong = run([site({ "index.html": page(` integrity="${sha384(Buffer.from("autre"))}"`), ...files }, false)]);
    expect(wrong.err).toContain("index.html : /assets/index-a.js : empreinte integrity différente du fichier");
    const good = addSri(page(""), (rel: string) => Buffer.from((files as Record<string, string>)[rel]!));
    expect(good).toContain(`src="/assets/index-a.js" integrity="${sha384(Buffer.from(js))}"`);
    expect(run([site({ "index.html": good, ...files }, false)])).toEqual({ code: 0, err: "" });
    // Fichier absent du site, script en ligne : refusés.
    expect(run([site({ "index.html": good }, false)]).err).toContain("index.html : /assets/index-a.js absent du site");
    expect(run([site({ "index.html": `<!doctype html><html><head><script>1</script></head></html>` }, false)]).err).toContain("index.html : script en ligne");
  });

  it("moteur WebAssembly (spec moteur §7) : tout .wasm cité par le script principal existe et porte son empreinte", () => {
    // Octets d'un module WebAssembly vide (magie « \0asm », version 1), écrits sans échappement.
    const wasm = String.fromCharCode(0, 97, 115, 109, 1, 0, 0, 0);
    const prod = (main: string, extra: Record<string, string> = {}) => checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": main, ...extra }));
    const cite = 'const s="/assets/engine-AbCd1234.wasm";';
    expect(prod(cite)).toEqual(["assets/engine-AbCd1234.wasm : cité par le script principal, absent du site"]);
    expect(prod(cite, { "assets/engine-AbCd1234.wasm": wasm })).toEqual([
      "assets/engine-AbCd1234.wasm : son empreinte SHA-384 n'est pas inscrite dans le script principal (chargement sans contrôle d'intégrité)",
    ]);
    expect(prod(cite + `const i="${sha384(Buffer.from(wasm, "latin1"))}";`, { "assets/engine-AbCd1234.wasm": wasm })).toEqual([]);
    // Cité deux fois : un seul signalement.
    expect(prod(cite + cite, { "assets/engine-AbCd1234.wasm": wasm })).toHaveLength(1);
  });

  it("W3 : le Worker anti-robot, comme tout script de Worker, est cité avec son empreinte SHA-384, jamais orphelin", () => {
    const prod = (main: string, extra: Record<string, string> = {}) => checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": main, ...extra }));
    const w = "self.onmessage=1";
    const hash = sha384(Buffer.from(w));
    // Script émis par le greffon shh-pow (assets/pow-worker-*.js).
    expect(prod('const w="/assets/pow-worker-AbCd1234.js";', { "assets/pow-worker-AbCd1234.js": w })).toEqual([
      "assets/pow-worker-AbCd1234.js : son empreinte SHA-384 n'est pas inscrite dans le script principal (chargement sans contrôle d'intégrité)",
    ]);
    expect(prod(`const w="/assets/pow-worker-AbCd1234.js",i="${hash}";`, { "assets/pow-worker-AbCd1234.js": w })).toEqual([]);
    // Ancien chemin (new Worker sur le fichier émis par Vite, ?worker&url) : cité sans empreinte, refusé.
    expect(prod('new Worker("/assets/pow.worker-CqXgVHIX.js",{type:"module"});', { "assets/pow.worker-CqXgVHIX.js": w })).toEqual([
      "assets/pow.worker-CqXgVHIX.js : son empreinte SHA-384 n'est pas inscrite dans le script principal (chargement sans contrôle d'intégrité)",
    ]);
    expect(prod('const w="/assets/pow-worker-AbCd1234.js";')).toEqual(["assets/pow-worker-AbCd1234.js : cité par le script principal, absent du site"]);
    // Présent mais cité par aucun script : orphelin.
    expect(prod("console.info(1)", { "assets/pow.worker-CqXgVHIX.js": w })).toEqual([
      "assets/pow.worker-CqXgVHIX.js : orphelin, aucun script principal ne le cite avec son empreinte SHA-384",
    ]);
  });

  it("moteur WebAssembly : en production, tout .wasm de plus de 1 Kio a ses variantes .br et .gz (servies par static.go), qui redonnent le fichier", () => {
    const wasm = String.fromCharCode(0, 97, 115, 109, 1, 0, 0, 0) + "\x01".repeat(2000);
    const w = "assets/engine-AbCd1234.wasm";
    // Le script principal cite les .wasm avec leur empreinte.
    const small = "\0asm";
    const main = `const a="/${w}",i="${sha384(Buffer.from(wasm, "latin1"))}";`;
    const prod = (extra: Record<string, string | Buffer>) => checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": main, [w]: wasm, ...(extra as Record<string, string>) }));
    const br = brotliCompressSync(Buffer.from(wasm));
    const gz = gzipSync(Buffer.from(wasm));
    expect(prod({})).toEqual([`${w} : sans variante .br ni .gz : le moteur serait téléchargé sans compression`]);
    expect(prod({ [w + ".br"]: br })).toEqual([`${w} : sans variante .gz : le moteur serait téléchargé sans compression`]);
    expect(prod({ [w + ".br"]: br, [w + ".gz"]: gz })).toEqual([]);
    expect(prod({ [w + ".br"]: br, [w + ".gz"]: gzipSync(Buffer.from("autre")) })).toEqual([`${w}.gz : ne redonne pas ${w}`]);
    // Tout autre .wasm (modules des essais) est refusé.
    const both = main + `const b="/assets/salon-AbCd1234.wasm",j="${sha384(Buffer.from(small))}";`;
    expect(prod({ "assets/index-a.js": both, "assets/salon-AbCd1234.wasm": small }).filter((p) => p.includes("salon"))).toEqual(["assets/salon-AbCd1234.wasm : seul le moteur (assets/engine-*.wasm) entre dans le site"]);
  });

  it("moteur : assets/engine-*.wasm sans plafond de taille (D42-112), poids affiché", () => {
    const bruit = (n: number) => {
      const b = Buffer.alloc(n);
      let x = 7;
      for (let i = 0; i < n; i++) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        b[i] = x & 0xff;
      }
      return Buffer.concat([Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]), b]);
    };
    const prod = (wasm: Buffer) => {
      const w = "assets/engine-AbCd1234.wasm";
      const d = site({ "index.html": PROD_INDEX, "assets/index-a.js": `const a="/${w}",i="${sha384(wasm)}";` });
      writeFileSync(join(d, w), wasm);
      writeFileSync(join(d, w + ".br"), brotliCompressSync(wasm));
      writeFileSync(join(d, w + ".gz"), gzipSync(wasm));
      return { problemes: checkDist(d), tailles: tailles(d) };
    };
    const gros = prod(bruit(192_000));
    expect(gros.problemes).toEqual([]);
    expect(gros.tailles).toEqual([expect.stringMatching(/^assets\/engine-AbCd1234\.wasm : 19\d{4} octets en brotli \(moteur\)$/)]);
  });

  it("script d'entrée : assets/index-*.js sans plafond de taille (D42-112) ; poids affiché", () => {
    // Texte peu compressible (xorshift32, lettres) : la variante brotli garde l'essentiel de sa taille.
    const bruit = (n: number) => {
      let x = 11;
      let s = "";
      for (let i = 0; i < n; i++) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        s += String.fromCharCode(97 + ((x >>> 0) % 26));
      }
      return `const a="${s}";`;
    };
    const prod = (js: string) => {
      const d = site({ "index.html": PROD_INDEX, "assets/index-a.js": js });
      writeFileSync(join(d, "assets/index-a.js.br"), brotliCompressSync(Buffer.from(js)));
      writeFileSync(join(d, "assets/index-a.js.gz"), gzipSync(Buffer.from(js)));
      return { problemes: checkDist(d).filter((p) => /brotli|script d'entrée/.test(p)), tailles: tailles(d) };
    };
    const gros = prod(bruit(400_000));
    expect(gros.problemes).toEqual([]);
    expect(gros.tailles).toEqual([expect.stringMatching(/^assets\/index-a\.js : \d+ octets en brotli \(script d'entrée\)$/)]);
  });

  it("moteur WebAssembly : aucun octet de .wasm en ligne dans le script principal (base64 ou tableau)", () => {
    const msg = "assets/index-a.js : octets WebAssembly en ligne dans le script principal : le moteur doit rester dans assets/engine-*.wasm, lu avec son empreinte";
    const b64 = Buffer.from(String.fromCharCode(0, 97, 115, 109, 1, 0, 0, 0, 1, 2, 3), "latin1").toString("base64");
    expect(b64.startsWith("AGFzbQEAAAA")).toBe(true);
    const prod = (main: string) => checkDist(site({ "index.html": PROD_INDEX, "assets/index-a.js": main }));
    expect(prod(`const w="${b64}"`)).toEqual([msg]);
    expect(prod(`const w="data:application/wasm;base64,${b64}"`)).toEqual([msg]);
    expect(prod("const w=new Uint8Array([0,97,115,109,1,0,0,0,1])")).toEqual([msg]);
    expect(prod("const w=new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])")).toEqual([msg]);
    // Un texte ordinaire qui contient « asm » passe.
    expect(prod('const s="wasm-unsafe-eval asm.js"')).toEqual([]);
  });

  it("échoue si le build manque", () => {
    expect(run([join(tmpdir(), "absent-check-dist")]).code).toBe(1);
  });
});

describe("check-dist.mjs, référencement (checkSeo)", () => {
  const png = (w: number, h: number) => {
    const b = Buffer.alloc(24);
    b.write("\x89PNG\r\n\x1a\n", 0, "latin1");
    b.writeUInt32BE(13, 8);
    b.write("IHDR", 12, "latin1");
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };
  const page = (path: string | undefined, lang: "fr" | "en", title = "T · Shhgone", description = "D") =>
    `<!doctype html><html lang="${lang}"><head><meta name="description" content="${description}" /><title>${title}</title>${seoHead({ path, lang, title, description })}</head><body></body></html>`;
  function good(): Map<string, Buffer> {
    const m = new Map<string, Buffer>();
    for (const [f, p] of Object.entries(INDEXED_FILES)) {
      m.set(f, Buffer.from(page(p, "fr")));
      m.set(f === "index.html" ? "en.html" : "en-" + f, Buffer.from(page(p, "en")));
    }
    for (const f of ["app.html", "report.html", "en-verify.html"]) m.set(f, Buffer.from(page(undefined, "fr")));
    m.set("og-image.png", png(1200, 630));
    return m;
  }
  const edit = (f: string, from: string | RegExp, to: string) => {
    const m = good();
    m.set(f, Buffer.from(m.get(f)!.toString().replace(from, to)));
    return checkSeo(m);
  };

  it("build conforme : aucun problème", () => {
    expect(checkSeo(good())).toEqual([]);
  });
  it("page indexée incomplète, canonique d'une autre langue, image absente ou mal dimensionnée", () => {
    expect(edit("security.html", /<meta property="og:url"[^>]*>/, "")).toContain("security.html : og:url égale à la canonique (0 fois au lieu d'une)");
    expect(edit("en-security.html", '<link rel="canonical" href="https://shhgone.com/en/security" />', '<link rel="canonical" href="https://shhgone.com/security" />').join("\n")).toMatch(/en-security\.html : canonique/);
    expect(edit("contact.html", /<link rel="alternate" hreflang="x-default"[^>]*>/, "")).toContain("contact.html : hreflang x-default (0 fois au lieu d'une)");
    expect(edit("terms.html", '<meta property="og:title" content="T · Shhgone" />', '<meta property="og:title" content="Autre" />')).toContain("terms.html : og:title différent du titre de la page");
    const m = good();
    m.set("og-image.png", png(1200, 600));
    expect(checkSeo(m)).toContain("index.html : image d'aperçu absente du site ou de dimensions différentes de og:image:width/height");
  });
  it("description d'aperçu différente, page indexée et « noindex », adresse du JSON-LD", () => {
    expect(edit("terms.html", '<meta property="og:description" content="D" />', '<meta property="og:description" content="Autre" />')).toContain("terms.html : og:description différente de la description");
    expect(edit("index.html", '"url":"https://shhgone.com/"', '"url":"https://shhgone.com/en"')).toContain("index.html : JSON-LD sans @context schema.org ou d'une autre adresse que la page");
    expect(edit("terms.html", "</head>", '<meta name="robots" content="index, follow" /></head>')).not.toEqual([]);
  });
  it("page non indexée : noindex exigé, ni canonique, ni aperçu de lien, ni JSON-LD", () => {
    expect(edit("app.html", '<meta name="robots" content="noindex" />', "")).toContain("app.html : page non indexée sans « noindex »");
    expect(edit("app.html", "</head>", '<meta property="og:title" content="x" /></head>')).toContain("app.html : page non indexée avec canonique, aperçu de lien ou JSON-LD");
  });
  it("JSON-LD : accueils seulement, JSON valide, aucune autre adresse que la nôtre et schema.org", () => {
    expect(edit("security.html", "</head>", `<script type="application/ld+json">{}</script></head>`)).toContain("security.html : JSON-LD attendu sur l'accueil seulement, une fois");
    expect(edit("index.html", /<script type="application\/ld\+json">[^<]*<\/script>/, `<script type="application/ld+json">{oups</script>`)).toContain("index.html : JSON-LD illisible (JSON invalide)");
    expect(edit("en.html", "https://shhgone.com/icon-512.png", "https://pistage.example/p.png")).toContain("en.html : JSON-LD cite « https://pistage.example/p.png »");
    expect(edit("index.html", '<script type="application/ld+json">', '<script type="application/ld+json" src="/x.js">')).toContain("index.html : bloc JSON-LD mal formé");
  });
  it("le bloc JSON-LD n'est pas pris pour un script en ligne ; un autre script en ligne, si", () => {
    const html = page("/", "fr");
    expect(checkSri("index.html", html, () => null)).toEqual([]);
    expect(checkSri("index.html", html.replace("</head>", "<script>alert(1)</script></head>"), () => null)).toEqual(["index.html : script en ligne (aucune empreinte possible, spec §28.3)"]);
    expect(checkSri("index.html", html.replace('<script type="application/ld+json">', '<script type="application/ld+json" data-x>'), () => null)).toEqual(["index.html : script en ligne (aucune empreinte possible, spec §28.3)"]);
  });
});

it("sonde EN_PROBE présente dans en.ts (sinon le contrôle du dictionnaire anglais ne voit plus rien)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./check-dist.mjs", import.meta.url), "utf8");
  const probe = /const EN_PROBE = "([^"]+)";/.exec(src)?.[1];
  expect(probe).toBeTruthy();
  expect(readFileSync(new URL("../src/i18n/en.ts", import.meta.url), "utf8")).toContain(JSON.stringify(probe).slice(1, -1));
});

// Numéro publié (demande du 4 décembre ; release.yml : check-dist --version) : le build signé
// affiche le numéro de l'étiquette, dans ses scripts et dans le pied de page écrit au build.
describe("check-dist.mjs --version", () => {
  const APP = (v: string) => PROD_INDEX.replace("<body></body>", `<body><footer><a data-build href="/verify">Version ${v}</a></footer></body>`);
  const ok = () => site({ "index.html": PROD_INDEX, "app.html": APP("1.0.1"), "assets/index-a.js": "var v=`1.0.1`;", "assets/autre-b.js": "console.info(3)" });

  it("numéro présent dans un script et dans le pied de page : rien à redire", () => {
    expect(checkVersion(ok(), "1.0.1")).toEqual([]);
    expect(run(["--version", "1.0.1", ok()]).code).toBe(0);
  });

  it("build sans le numéro, ou avec un autre : refusé", () => {
    const sans = site({ "index.html": PROD_INDEX, "app.html": APP("abcdef0"), "assets/index-a.js": 'var b="abcdef0";' });
    expect(checkVersion(sans, "1.0.1")).toEqual([
      "numéro 1.0.1 absent des scripts (build fait sans SHH_VERSION=1.0.1 ?)",
      "app.html : pied de page sans « Version 1.0.1 »",
    ]);
    expect(checkVersion(ok(), "1.0.2")).toHaveLength(2);
    // « 11.0.1 » ou « 1.0.10 » ne valent pas « 1.0.1 ».
    const voisin = site({ "index.html": PROD_INDEX, "app.html": APP("1.0.10"), "assets/index-a.js": 'var v="11.0.1",w="1.0.10";' });
    expect(checkVersion(voisin, "1.0.1")).toHaveLength(2);
    const r = run(["--version", "1.0.2", ok()]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("numéro 1.0.2 absent des scripts");
  });

  it("numéro hors format ou manquant : refusé", () => {
    for (const v of ["1.0", "v1.0.1", "01.0.1", ""]) expect(checkVersion(ok(), v)).toEqual([`--version « ${v} » : x.y.z attendu (étiquette web-v<x.y.z>)`]);
    expect(run([ok(), "--version"]).code).toBe(1);
  });
});
