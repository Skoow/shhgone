import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "vite";

const srcDir = dirname(fileURLToPath(import.meta.url));
const webDir = dirname(srcDir);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function isScanned(rel: string): boolean {
  return /\.(ts|svelte)$/.test(rel) && !/\.test(?:-helper)?\.ts$/.test(rel) && !rel.endsWith(".d.ts");
}

const files = walk(srcDir)
  .map((abs) => ({ abs, rel: relative(srcDir, abs).split(sep).join("/") }))
  .filter((f) => isScanned(f.rel))
  .map((f) => ({ ...f, text: readFileSync(f.abs, "utf8") }));

// Motifs des règles, testés sur des exemples (voir « motifs des règles ») pour ne pas dériver.
const Q = "[\"'`]"; // guillemet simple, double ou accent grave (import() en gabarit)
const NQ = "[^\"'`]";
// Attribut style dans une balise : style="…", style={…}, style=x, raccourci {style}, style nu.
// Les directives style:prop (CSSOM) et data-style ne comptent pas.
const RE_STYLE_ATTR = /<[a-zA-Z][^<>]*?(?<![-\w:.])style(?=\s*[={}/>\s])/;
const RE_FORBIDDEN_IMPORT = new RegExp(
  `(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\/(?:engine(?!\\/pure(?:\\.[a-z]+)?${Q}))(?:\\/${NQ}*|\\.[a-z]+)?${Q}`,
);
/** Imports du compte dans un fichier : ses modules, sans « ../account/ ». */
const RE_ACCOUNT = new RegExp(`(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\/account\\/(${NQ}*)${Q}`, "g");
const texteDe = (rel: string) => files.find((f) => f.rel === rel)!.text;

const UI_DIRS = ["routes", "ui", "captcha", "app", "storage", "pages", "accueil", "maintenance", "i18n"];
const inUiDir = (rel: string) => UI_DIRS.includes(rel.split("/")[0]!);

function offenders(
  re: RegExp,
  filter: (rel: string) => boolean = () => true,
): string[] {
  return files.filter((f) => filter(f.rel) && re.test(f.text)).map((f) => f.rel);
}

describe("règles de sources", () => {
  it("analyse bien des fichiers (main.ts, App.svelte)", () => {
    const rels = files.map((f) => f.rel);
    expect(rels).toContain("main.ts");
    expect(rels).toContain("App.svelte");
  });

  it("pas de {@html", () => expect(offenders(/\{@html/)).toEqual([]));
  it("pas d'attribut style (style=\"…\" ni style={…}) dans un .svelte", () =>
    expect(offenders(RE_STYLE_ATTR, (r) => r.endsWith(".svelte"))).toEqual([]));
  it("pas d'eval ni de new Function", () =>
    expect(offenders(/\beval\s*\(|new\s+Function\b/)).toEqual([]));
  // Moteur : les écrans n'en voient que la partie sans clé (engine/pure.ts) ; le reste
  // passe par l'interface publique (index.ts).
  it("pas d'import de engine/ (hors engine/pure) dans les écrans", () =>
    expect(offenders(RE_FORBIDDEN_IMPORT, inUiDir)).toEqual([]));
  // Requêtes : les seuls fichiers qui en font, dans tout src/ captcha/pow-source.verified.ts
  // lit le script du Worker anti-robot avec son empreinte (fetch + integrity, comme
  // engine/source.verified.ts), et aucune adresse de l'API.
  it("fetch( et XMLHttpRequest : seulement dans la couche réseau et les lecteurs de fichiers du site", () => {
    expect(offenders(/\bfetch\s*\(|XMLHttpRequest/).sort()).toEqual([
      "account/api.ts",
      "captcha/defi.ts",
      "captcha/pow-source.verified.ts",
      "engine/source.ts",
      "engine/source.verified.ts",
      "i18n/en-source.verified.ts",
      "maintenance/etat.svelte.ts",
    ]);
    const pow = files.find((f) => f.rel === "captcha/pow-source.verified.ts")!.text;
    expect(pow).toMatch(/fetch\(src, \{ integrity, credentials: "same-origin", redirect: "error" \}\)/);
    expect(pow).not.toMatch(/\/api\/|XMLHttpRequest/);
  });
  // Exception écrite (décisions du propriétaire du 6 décembre, campagne d'essais, n° 16 et 17) :
  // app/preferences.ts garde les seuls mots « light »/« dark » et « fr »/« en » (preferences.test.ts).
  it("aucun stockage navigateur (hors exceptions écrites, ci-dessous)", () =>
    expect(
      offenders(/localStorage|indexedDB|document\.cookie/, (r) => r !== "storage/anciennes-bases.ts" && r !== "account/persist.ts" && r !== "app/preferences.ts"),
    ).toEqual([]));
  // Bases de l'ancien service (salons, partages, pass, historiques) : seulement supprimées
  // (storage/anciennes-bases.ts, deleteDatabase, aucune lecture), jamais celles du compte ni de
  // l'appareil. Accès IndexedDB typés seulement dans les modules de stockage écrits.
  it("anciennes bases : seulement supprimées, jamais lues ; compte et appareil jamais touchés ; IDB* seulement dans storage/ et account/", () => {
    const a = texteDe("storage/anciennes-bases.ts");
    const noms = a.match(/BASES_RETIREES: readonly string\[\] = \[([\s\S]*?)\];/)![1]!;
    expect(noms).toContain('"shhdrop-salon"');
    expect(noms).not.toMatch(/shhdrop-(?:compte|appareil)/);
    expect(a).toMatch(/\.deleteDatabase\(nom\)/);
    expect(a).not.toMatch(/\.open\(|localStorage|getItem|document\.cookie/);
    expect(offenders(/shhdrop-(?:history|telechargements|partages|pass|returns|salon)\b/, (r) => r !== "storage/anciennes-bases.ts")).toEqual([]);
    expect(offenders(/\bIDB(?:Factory|Database|ObjectStore|Transaction)\b/, (r) => !r.startsWith("storage/") && !r.startsWith("account/"))).toEqual([]);
  });
  // Conception compte §8.5, §9, §15 : web/src/account/ est le seul détenteur du jeton
  // de session, de K_compte et de s_profil. Une seule couche réseau (account/api.ts) : X-Shh-Session
  // n'est écrit que là ; la base `shhdrop-compte` (session gardée, exception écrite, chiffrée
  // par une clé non extractible) n'est nommée et lue que par account/persist.ts ; aucun cookie.
  it("compte : X-Shh-Session seulement dans account/api.ts, seul fichier du compte qui fait des requêtes", () => {
    expect(offenders(/X-Shh-Session/i, (r) => r !== "account/api.ts")).toEqual([]);
    expect(files.find((f) => f.rel === "account/api.ts")?.text).toMatch(/X-Shh-Session/);
    expect(offenders(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r.startsWith("account/") && r !== "account/api.ts")).toEqual([]);
    expect(offenders(/XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r === "account/api.ts")).toEqual([]);
    // keepalive : seulement pour la déconnexion, pour qu'elle parte même si
    // l'onglet se ferme aussitôt ; aucune autre requête ne survit à la page.
    const apiTs = files.find((f) => f.rel === "account/api.ts")!.text;
    expect([...apiTs.matchAll(/keepalive: true/g)]).toHaveLength(2); // l'option d'appel, et son seul usage
    expect(apiTs).toMatch(/export async function deconnexion[\s\S]{0,160}keepalive: true/);
  });
  // Conception du compte par passkey §9, §14 : navigator.credentials seulement dans
  // account/navigateur.ts, utilisé par account/webauthn.ts ;
  // ni l'un ni l'autre ne fait de requête ; et aucune requête entre le geste et l'appel
  // au navigateur (Safari annule la cérémonie) : dans les fonctions de session appelées par un
  // geste, rien de api.* avant creer(/ obtenir(/ prfApresCreation(sauf le rechargement d'une
  // cérémonie échue (« if (!fraiche(c)) »), qui n'arrive que si l'écran ne l'a pas chargée.
  it("compte : navigator.credentials seulement dans account/navigateur.ts ; aucune requête entre le geste et la cérémonie", () => {
    const sansCommentaires = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
    expect(files.filter((f) => f.rel !== "account/navigateur.ts" && /navigator\s*\??\.\s*credentials|\bcredentials\s*\??\.\s*(?:create|get)\s*\(|PublicKeyCredential\b/.test(sansCommentaires(f.text))).map((f) => f.rel)).toEqual([]);
    expect(files.find((f) => f.rel === "account/navigateur.ts")!.text).toMatch(/navigator\?\.credentials/);
    for (const r of ["account/navigateur.ts", "account/webauthn.ts"]) expect(files.find((f) => f.rel === r)!.text, r).not.toMatch(/\bfetch\b|api\./);
    const s = files.find((f) => f.rel === "account/session.svelte.ts")!.text;
    const gestes: [string, RegExp][] = [
      ["ajouterPasskey", /\bcreer\(/],
      ["deuxiemeGesteAjout", /prfApresCreation\(/],
      ["seConnecter", /\bobtenir\(/],
      ["reauthLien", /\bobtenir\(/],
    ];
    for (const [nom, appel] of gestes) {
      const debut = s.search(new RegExp(`(?:export )?async function ${nom}\\(`));
      expect(debut, nom).toBeGreaterThan(-1);
      const corps = s.slice(debut, s.indexOf("\n}\n", debut));
      const i = corps.search(appel);
      expect(i, nom).toBeGreaterThan(-1);
      const avant = corps.slice(0, i).replace(/if \(!fraiche\(c\)\) c = \{[^\n]*\n/g, "");
      // Ni requête, ni preuve anti-robot (décision du 26 novembre : demandée après la cérémonie).
      expect(avant, nom).not.toMatch(/\bapi\.|\bfetch\b|preparer[A-Z]|\bpreuve\(|[Pp]reuve\(\)/);
    }
    // seConnecter demande la preuve APRÈS obtenir( et la joint à connexion/fin.
    const sc = s.slice(s.search(/export async function seConnecter\(/));
    const corpsSc = sc.slice(0, sc.indexOf("\n}\n"));
    expect(corpsSc.search(/await preuve\(\)/)).toBeGreaterThan(corpsSc.search(/\bobtenir\(/));
    expect(corpsSc).toMatch(/api\.connexionFin\([^\n]*await preuve\(\)\)/);
    // Écran de connexion : la preuve est passée comme fonction, jamais calculée ou attendue avant
    // seConnecter ; le geste ne fait rien d'autre avant la cérémonie.
    const cx = files.find((f) => f.rel === "routes/compte/Connexion.svelte")!.text;
    const geste = cx.slice(cx.search(/async function connecter\(/));
    const avantSc = geste.slice(0, geste.search(/seConnecter\(/));
    expect(avantSc.replace(/await $/, "")).not.toMatch(/preuve\(|obtenirPreuve|fetch|preparer[A-Z]|await /);
    expect(geste).toMatch(/seConnecter\(mobile \? "defaut" : "hybride", preuve\)/);
  });
  it("compte : s_profil et K_compte seulement dans account/", () => {
    expect(offenders(/s_profil|sProfil|kCompte|K_compte/, (r) => !r.startsWith("account/") && !r.startsWith("engine/"))).toEqual([]);
  });
  it("compte : base shhdrop-compte nommée et lue seulement par account/persist.ts, sans localStorage ni sessionStorage", () => {
    expect(offenders(/shhdrop-compte/, (r) => r !== "account/persist.ts")).toEqual([]);
    const p = files.find((f) => f.rel === "account/persist.ts")!;
    expect(p.text).toMatch(/shhdrop-compte/);
    expect(p.text).toMatch(/indexedDB/);
    expect(offenders(/localStorage|sessionStorage|document\.cookie/, (r) => r.startsWith("account/"))).toEqual([]);
  });
  // D42-119 : la clé d'appareil vit dans sa propre base, nommée seulement par account/appareil.ts,
  // créée non extractible ; jamais effacée par « Se déconnecter » (persist.ts ne la nomme pas).
  it("compte : base shhdrop-appareil nommée seulement par account/appareil.ts, clé ECDSA non extractible", () => {
    expect(offenders(/shhdrop-appareil/, (r) => r !== "account/appareil.ts")).toEqual([]);
    const a = files.find((f) => f.rel === "account/appareil.ts")!.text;
    expect(a).toMatch(/generateKey\(ALGO, false, \["sign"\]\)/);
    expect(a).not.toMatch(/exportKey\("(pkcs8|jwk)"/);
  });
  // Les écrans ne voient du compte que son état et ses fonctions (account/session.svelte.ts) ;
  // App.svelte n'y entre que par routes/compte/pages.ts. Exceptions écrites : les pages déjà
  // écrites (pages/demarrer.ts, 5 décembre) lisent LOCALEMENT si une session est gardée
  // (account/persist.ts, sessionGardee : rien de déchiffré, aucune requête) pour dire « Mon
  // compte » dans la barre du haut ; la preuve anti-robot prend la couche réseau du compte.
  it("compte : les écrans n'importent que account/session.svelte ; App.svelte par routes/compte/pages seulement", () => {
    const cibles = (rel: string) => [...texteDe(rel).matchAll(RE_ACCOUNT)].map((m) => m[1]);
    expect(cibles("pages/demarrer.ts")).toEqual(["persist"]);
    expect(texteDe("pages/demarrer.ts")).toMatch(/import \{ idbDuNavigateur, sessionGardee \} from "\.\.\/account\/persist";/);
    expect(cibles("captcha/defi.ts")).toEqual(["api"]);
    expect(cibles("App.svelte")).toEqual([]);
    expect([...texteDe("App.svelte").matchAll(/from\s*"(\.\/routes\/compte\/[^"]*)"/g)].map((m) => m[1])).toEqual(["./routes/compte/pages"]);
    for (const f of files.filter((x) => !x.rel.startsWith("account/") && !["pages/demarrer.ts", "captcha/defi.ts", "routes/compte/preuve.ts"].includes(x.rel))) {
      const valeurs = f.text.replace(/import type [^;]*;/g, "");
      expect([...valeurs.matchAll(RE_ACCOUNT)].map((m) => m[1]).filter((t) => t !== "session.svelte"), f.rel).toEqual([]);
    }
  });
  // La messagerie est dans l'app (engine/messagerie) ; son client web ne sert qu'aux essais contre
  // le vrai serveur (e2e/client/).
  it("messagerie : aucune adresse des boîtes ni des demandes, aucun import des essais", () => {
    expect(offenders(/["`]\/api\/(?:boxes|requests)\b|["`][^"`\s]*\be2e\//)).toEqual([]);
  });
  it("aucun WebSocket : les salons et les appels ne sont plus sur le site", () => expect(offenders(/\bWebSocket\b/)).toEqual([]));
  // Jetons de l'ancien service : le site n'écrit plus que l'en-tête de session.
  it("aucun en-tête X-Shh-Manage ni X-Shh-Pass", () => expect(offenders(/X-Shh-(?:Manage|Pass)/i)).toEqual([]));
  // ui/section.ts : identifiant de section de l'accueil (lettres, chiffres, tirets), le temps
  // d'un rechargement ; rien de secret.
  it("sessionStorage seulement dans ui/section.ts et storage/anciennes-bases.ts (retrait)", () =>
    expect(offenders(/sessionStorage/, (r) => r !== "ui/section.ts" && r !== "storage/anciennes-bases.ts")).toEqual([]));
  it("pas de console.log", () => expect(offenders(/console\.log/)).toEqual([]));
  // UI §20.2 S6 et §20.4 (poussière) : styles par CSSOM et WAAPI seulement, aucune lecture de
  // pixels du contenu hors des visionneuses. Ces deux règles valent pour TOUS les sources.
  const everySource = walk(srcDir)
    .map((abs) => ({ rel: relative(srcDir, abs).split(sep).join("/"), abs }))
    .filter((f) => /\.(ts|svelte)$/.test(f.rel) && !/\.test\.ts$/.test(f.rel) && !f.rel.endsWith(".d.ts"))
    .map((f) => ({ ...f, text: readFileSync(f.abs, "utf8") }));
  it("jamais setAttribute(\"style\") (CSSOM seulement, S6), dans tout src/", () =>
    expect(everySource.filter((f) => /setAttribute\s*\(\s*["'`]style["'`]/.test(f.text)).map((f) => f.rel)).toEqual([]));
  // Préproduction (risque PP1) : toute requête du site porte le témoin __Host-shh_preprod
  // (Caddy le retire avant le serveur Go) ; jamais de cookie vers une autre origine.
  it("credentials: \"same-origin\" seulement (ni omit, ni include), dans tout src/", () =>
    expect(everySource.filter((f) => /credentials:\s*["'`](?!same-origin["'`])|withCredentials\s*=\s*true/.test(f.text)).map((f) => f.rel)).toEqual([]));
  it("aucun document.cookie, dans tout src/", () =>
    expect(everySource.filter((f) => /document\.cookie/.test(f.text)).map((f) => f.rel)).toEqual([]));

  // Empreinte de l'appareil : aucune API qui sert surtout à reconnaître
  // un navigateur, dans tout src/. Seuls les usages de cette liste, relus un par
  // un, sont admis, chacun pour sa raison ; une entrée qui ne sert plus fait échouer le test.
  // Les commentaires de ligne entière sont ignorés ; tout le reste compte (chaînes comprises).
  const FINGERPRINT: Record<string, RegExp> = {
    getBattery: /\bgetBattery\b/,
    hardwareConcurrency: /\bhardwareConcurrency\b/,
    "navigator.plugins": /\bnavigator\s*\??\.\s*plugins\b/,
    deviceMemory: /\bdeviceMemory\b/,
    toDataURL: /\btoDataURL\b/,
    getImageData: /\bgetImageData\b/,
    toBlob: /\.\s*toBlob\s*\(/,
    convertToBlob: /\bconvertToBlob\b/,
  };
  const FINGERPRINT_ALLOWED: Record<string, { apis: string[]; why: string }> = {
    "ui/avatar.ts": { apis: ["toBlob"], why: "réencode la photo de profil choisie par la personne (sans EXIF), jamais une toile de test" },
    "accueil/Points.svelte": { apis: ["getImageData"], why: "lit le mot du dessin de l'accueil pour en placer les points ; rien n'en est gardé ni envoyé" },
  };
  const codeOnly = (text: string) =>
    text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !/^\s*\/\//.test(l))
      .join("\n");
  it("API d'empreinte (getBattery, hardwareConcurrency, navigator.plugins, deviceMemory, lecture d'une toile) : seulement les usages admis", () => {
    const found: Record<string, string[]> = {};
    for (const f of everySource) {
      const code = codeOnly(f.text);
      const apis = Object.entries(FINGERPRINT)
        .filter(([, re]) => re.test(code))
        .map(([k]) => k);
      if (apis.length) found[f.rel] = apis;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(FINGERPRINT_ALLOWED).map(([k, v]) => [k, v.apis])));
    for (const v of Object.values(FINGERPRINT_ALLOWED)) expect(v.why.length).toBeGreaterThan(20);
  });
  it("API d'empreinte : la règle voit bien ces appels (témoins)", () => {
    const hit = (s: string) => Object.values(FINGERPRINT).some((re) => re.test(codeOnly(s)));
    for (const s of ["await navigator.getBattery()", "navigator.hardwareConcurrency", "navigator.plugins.length", "navigator?.plugins", "(navigator as any).deviceMemory", "c.toDataURL()", "ctx.getImageData(0, 0, 1, 1)", "canvas.toBlob(cb)", "await off.convertToBlob()"])
      expect(hit(s), s).toBe(true);
    for (const s of ["// navigator.deviceMemory dans un commentaire", "/** canvas.toBlob */", "blob.arrayBuffer()", "cfg.plugins"]) expect(hit(s), s).toBe(false);
  });

  // (spec §28.3, §41.6) : tout est importé statiquement ; engine/source.ts (essais et serveur de
  // développement, remplacé au build) lit node:fs.
  it("aucun import() dynamique", () => expect(offenders(/\bimport\s*\(/, (r) => r !== "engine/source.ts" && r !== "i18n/en-source.verified.ts")).toEqual([]));
});

describe("motifs des règles", () => {
  const matches = (re: RegExp, text: string) => new RegExp(re.source, re.flags.replace("g", "")).test(text);

  it("style : attribut texte ou expression", () => {
    for (const t of ['<div style="color:red">', "<div style='x'>", "<div style={s}>", "<div style = {`a:${b}`}>", "<div style=`x`>", "<div style=color:red>", "<div {style}>", "<div class=\"a\" {style} id=\"b\">"])
      expect(matches(RE_STYLE_ATTR, t), t).toBe(true);
    for (const t of ["<div class:on={x}>", "<div style:color={c}>", "<style>a{}</style>", "const lifestyle = 1", "const style = { a: 1 };", "let { style } = $props();", "<div data-style=\"a\">"])
      expect(matches(RE_STYLE_ATTR, t), t).toBe(false);
  });

  it("imports interdits dans les écrans : toutes les écritures", () => {
    for (const t of [
      "import x from '../engine/load'",
      "import(`../engine/load.ts`)",
      'import "../engine/load"',
      'import { a } from "../engine"',
      'import { a } from "../engine/index"',
      'import { a } from "../engine/load.ts"',
      'import("../engine/argon2")',
      'import { a } from "../engine/pured"',
    ])
      expect(matches(RE_FORBIDDEN_IMPORT, t), t).toBe(true);
    for (const t of ['import { a } from "../engine/pure"', 'import { a } from "../engine/pure.ts"', 'import { a } from "./engineered"', 'import { a } from "node:crypto"'])
      expect(matches(RE_FORBIDDEN_IMPORT, t), t).toBe(false);
  });

});

describe("vite.config.ts résolu", () => {
  it("assetsInlineLimit 0 et pas de polyfill modulepreload", async () => {
    const cfg = await resolveConfig(
      { configFile: join(webDir, "vite.config.ts"), root: webDir },
      "build",
    );
    expect(cfg.build.assetsInlineLimit).toBe(0);
    const mp = cfg.build.modulePreload;
    expect(mp).not.toBe(false);
    expect(typeof mp === "object" && mp.polyfill).toBe(false);
    expect(cfg.build.sourcemap).toBe(false);
  });

  it("base /, sortie dist", async () => {
    const cfg = await resolveConfig({ configFile: join(webDir, "vite.config.ts"), root: webDir }, "build");
    expect(cfg.base).toBe("/");
    expect(cfg.build.outDir).toBe("dist");
  });
});
