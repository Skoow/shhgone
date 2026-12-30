import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { composite, contrast } from "./contrast";

const here = dirname(fileURLToPath(import.meta.url));
const webDir = dirname(dirname(here));
const read = (p: string) => readFileSync(join(here, p), "utf8");
const css = read("tokens.css");

const T = blockTokens(":root {");
const hex = (name: string): string => {
  const v = T.get(name);
  expect(v, name).toMatch(/^#[0-9A-Fa-f]{6}$/);
  return v!;
};

describe("contrast()", () => {
  it("blanc / noir ≈ 21", () =>
    expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 5));
  it("identique = 1", () => expect(contrast("#5FE3B5", "#5FE3B5")).toBeCloseTo(1, 5));
  it("symétrique", () =>
    expect(contrast("#0B0D12", "#E9ECF2")).toBeCloseTo(contrast("#E9ECF2", "#0B0D12"), 10));
});

// [premier plan, fond, seuil] : texte 4,5:1, traits et grands éléments 3:1.
const PAIRS: [string, string, number][] = [
  ["--text", "--bg", 4.5],
  ["--text", "--surface-2", 4.5],
  ["--text", "--surface-3", 4.5],
  ["--text-2", "--surface-2", 4.5],
  ["--text-2", "--surface-3", 4.5],
  ["--text-3", "--surface-2", 4.5],
  ["--accent-text", "--bg", 3],
  ["--on-accent", "--accent", 4.5],
  ["--on-accent", "--accent-hover", 4.5],
  ["--danger", "--surface-2", 4.5],
  ["--on-danger", "--danger", 4.5],
  ["--danger", "--danger-tint", 4.5],
  ["--warn", "--warn-tint", 4.5],
  ["--warn", "--surface-2", 4.5],
  ["--accent-text", "--accent-tint", 4.5],
  ["--info", "--surface-2", 4.5],
  ["--line-strong", "--surface-2", 3],
];

describe("thème sombre : contrastes WCAG AA", () => {
  for (const [fg, bg, min] of PAIRS) it(`${fg} / ${bg} ≥ ${min}`, () => expect(contrast(hex(fg), hex(bg))).toBeGreaterThanOrEqual(min));
});

it("aucun jeton inutile : chacun est lu quelque part", () => {
  const srcDir = dirname(here);
  const texte = (readdirSync(srcDir, { recursive: true }) as string[])
    .filter((f) => /\.(css|svelte|ts)$/.test(f) && !f.endsWith(".test.ts"))
    .map((f) => readFileSync(join(srcDir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
    .join("\n");
  expect([...T.keys()].filter((k) => k !== "color-scheme" && !new RegExp(`(?:var\\(\\s*|["'\`])${k}(?![\\w-])`).test(texte))).toEqual([]);
});

it("toute variable CSS lue sans valeur de repli est définie quelque part", () => {
  const srcDir = dirname(here);
  const texts = (readdirSync(srcDir, { recursive: true }) as string[])
    .filter((f) => /\.(css|svelte|ts)$/.test(f) && !f.endsWith(".test.ts"))
    .map((f) => [f, readFileSync(join(srcDir, f), "utf8")] as const);
  // Écrite en CSS (« --x: »), par une directive Svelte (« style:--x ») ou par setProperty("--x").
  const defined = new Set(texts.flatMap(([, s]) => [...s.matchAll(/(?:style:|["'])?(--[a-z0-9-]+)(?=\s*:|["'=}\s/>])/g)].map((m) => m[1]!)));
  const missing = texts.flatMap(([f, s]) => [...s.matchAll(/var\((--[a-z0-9-]+)\)/g)].filter((m) => !defined.has(m[1]!)).map((m) => `${f} ${m[1]}`));
  expect(missing).toEqual([]);
});

describe("thèmes sombre et clair (UI §3.4) et contraste forcé", () => {
  it("sombre par défaut ; clair seulement dans tokens.css, par l'appareil (sauf choix sombre) ou par le choix clair", () => {
    expect(/:root\s*\{([^}]*)\}/.exec(css)![1]).toMatch(/color-scheme:\s*dark;/);
    // Une seule requête média (le commentaire d'en-tête de tokens.css la nomme aussi : retiré ici).
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "").match(/prefers-color-scheme/g)?.length).toBe(1);
    expect(css).toMatch(/@media \(prefers-color-scheme: light\) \{\s*:root:not\(\[data-theme="dark"\]\) \{/);
    expect(css).toMatch(/\n:root\[data-theme="light"\] \{/);
    expect(read("base.css")).not.toMatch(/prefers-color-scheme|data-theme/);
    expect(read("fonts.css")).not.toMatch(/prefers-color-scheme|data-theme/);
  });
  it("les deux blocs clairs sont identiques, ne posent que des jetons existants, et toutes les couleurs du thème", () => {
    expect([...LIGHT_DEVICE.entries()]).toEqual([...LIGHT.entries()]);
    expect(LIGHT.get("color-scheme")).toBe("light");
    for (const k of LIGHT.keys()) if (k !== "color-scheme") expect(T.has(k), k).toBe(true);
    // Toute couleur de texte, de fond, de trait ou de voile du thème sombre a sa valeur claire.
    const doivent = ["--bg", "--surface-1", "--surface-2", "--surface-3", "--glass", "--line", "--line-strong", "--text", "--text-2", "--text-3", "--text-disabled",
      "--accent", "--accent-hover", "--on-accent", "--accent-text", "--accent-tint", "--danger", "--on-danger", "--danger-tint", "--warn", "--warn-tint", "--info",
      "--selection", "--scrim", "--bg-deep", "--hair", "--hair-2",
      "--edge-hi", "--e-3", "--edge", ...THEME_TOKENS];
    for (const k of doivent) expect(LIGHT.has(k), k).toBe(true);
  });
  it("le choix explicite l'emporte : [data-theme] posé sur <html> seulement par app/theme.svelte.ts", () => {
    const srcDir = dirname(here);
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|svelte)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [join(d, e.name)] : [],
      );
    const ecrivent = walk(srcDir).filter((f) => /dataset\.theme\b|setAttribute\(\s*["']data-theme["']/.test(readFileSync(f, "utf8")));
    expect(ecrivent.map((f) => f.slice(srcDir.length + 1))).toEqual(["app/theme.svelte.ts"]);
  });
  it("bloc forced-colors (UI §3.3)", () => {
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/CanvasText/);
    expect(css).toMatch(/Highlight/);
  });
  it("index.html : ni style=, ni <style>, ni script en ligne, ni URL http(s)", () => {
    const html = readFileSync(join(webDir, "index.html"), "utf8");
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
    expect(scripts.length).toBeGreaterThan(0);
    for (const t of scripts) expect(t).toMatch(/\ssrc\s*=/i);
    expect(html).not.toMatch(/https?:\/\//i);
  });
  it("forced-colors : ::selection en HighlightText sur Highlight", () => {
    const block = /@media \(forced-colors: active\)\s*\{([\s\S]*)\}\s*$/.exec(css);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/::selection\s*\{[^}]*color:\s*HighlightText/);
    expect(block![1]).toMatch(/--selection:\s*Highlight;/);
  });
  it("package.json : engines.node >= 26.15.1 (version de web/.node-version, celle de la CI)", () => {
    const pkg = JSON.parse(readFileSync(join(webDir, "package.json"), "utf8"));
    expect(pkg.engines?.node).toBe(">=26.15.1");
  });
  it("aucune ressource externe ni data:", () => {
    for (const f of ["tokens.css", "base.css", "fonts.css"]) {
      const t = read(f);
      expect(t, f).not.toMatch(/https?:|\/\/[a-z]|data:|@import/i);
    }
  });
});

describe("polices hébergées (UI §4.1)", () => {
  const sha = (p: string) =>
    createHash("sha256").update(readFileSync(join(webDir, "src", "assets", "fonts", p))).digest("hex");
  it("Onest : empreinte et taille", () => {
    const f = "onest-latin-wght-normal.woff2";
    expect(sha(f)).toBe("68263d3805f0a5b63187355d6294831fcbbc07d9df0b4c0f55400ea7718654ea");
    expect(readFileSync(join(webDir, "src", "assets", "fonts", f)).length).toBe(36896);
  });
  it("JetBrains Mono : empreinte et taille", () => {
    const f = "jetbrains-mono-latin-wght-normal.woff2";
    expect(sha(f)).toBe("18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e");
    expect(readFileSync(join(webDir, "src", "assets", "fonts", f)).length).toBe(40404);
  });
  it("fonts.css : seulement des url(../assets/fonts/…) (empreinte au build, A7), font-display swap", () => {
    const t = read("fonts.css");
    const urls = [...t.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
    expect(urls.length).toBe(2);
    for (const u of urls) expect(u).toMatch(/^\.\.\/assets\/fonts\/[a-z0-9-]+\.woff2$/);
    expect(t.match(/font-display:\s*swap/g)?.length).toBe(2);
    expect(t).toMatch(/font-weight:\s*100 900/);
    expect(t).toMatch(/font-weight:\s*100 800/);
    expect(t).toMatch(/unicode-range/);
  });
  it("repli ajusté d'Onest (U4) : polices locales seulement, métriques fixées", () => {
    const t = read("fonts.css");
    const faces = [...t.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!).filter((b) => b.includes('"Onest repli"'));
    expect(faces.length).toBe(2);
    for (const f of faces) {
      const srcs = [.../src:\s*([^;]*);/.exec(f)![1]!.matchAll(/(\w+)\(/g)].map((m) => m[1]);
      expect(new Set(srcs)).toEqual(new Set(["local"]));
      expect(f).toMatch(/local\("Arial( Bold)?"\)/);
      for (const d of ["size-adjust", "ascent-override", "descent-override", "line-gap-override"]) expect(f).toMatch(new RegExp(`${d}:\\s*[\\d.]+%;`));
    }
    expect(faces[0]).toMatch(/font-weight:\s*100 549;/);
    expect(faces[0]).toMatch(/size-adjust:\s*104\.74%/);
    expect(faces[1]).toMatch(/font-weight:\s*550 1000;/);
    expect(faces[1]).toMatch(/size-adjust:\s*100\.26%/);
    expect(T.get("--font-sans")).toBe('"Onest", "Onest repli", system-ui, sans-serif');
  });
  // Mesuré : le préchargement de la police retardait le premier affichage (index.html).
  it("index.html, page.html, accueil.html : aucun préchargement (la police vient par sa feuille de style)", () => {
    for (const f of ["index.html", "page.html", "accueil.html"]) {
      const html = readFileSync(join(webDir, f), "utf8");
      expect([...html.matchAll(/<link[^>]*rel="preload"[^>]*>/g)], f).toEqual([]);
    }
  });
});

describe("Icon.ts (UI §6, jeu maison UI8)", () => {
  const ICONS = [
    "camera", "mic", "phone", "video", "x", "pencil", "chevron-left", "chevron-down", "lock",
    "shield-check", "triangle-alert", "copy", "check", "sun", "moon", "eye-off", "download", "file",
    "trash-2", "flag", "info", "plus", "key-round", "server", "user-x", "sliders-horizontal", "compass",
    "monitor-x", "user", "log-out", "chevron-right", "smartphone",
  ];
  const pascal = (s: string) =>
    s.split("-").map((p) => p[0]!.toUpperCase() + p.slice(1)).join("");
  const src = read("Icon.ts");
  const exports = [...src.matchAll(/export\s*\{\s*default as (\w+)\s*\}\s*from\s*"([^"]+)"/g)];
  it("exporte exactement la liste fermée, un fichier maison par icône", () => {
    expect(exports.map((m) => m[1]).sort()).toEqual(ICONS.map(pascal).sort());
    for (const m of exports) expect(m[2]).toBe(`./icons/${m[1]}.svelte`);
    expect(src.match(/\bexport\b/g)?.length).toBe(ICONS.length);
  });
  it("chaque icône dessine son glyphe, sur la grille 24, sans rien d'extérieur", () => {
    const glyphs = read("icons/glyphs.ts");
    for (const slug of ICONS) {
      const f = read(`icons/${pascal(slug)}.svelte`);
      expect(f).toContain(`<Glyph {...props} name="${slug}" />`);
      expect(glyphs).toContain(`"${slug}": [`);
    }
    const glyph = read("icons/Glyph.svelte");
    expect(glyph).toContain('viewBox="0 0 24 24"');
    expect(glyph).toContain("strokeWidth = 1.75");
    expect(glyph).toContain('stroke-linecap="round"');
    expect(glyph).toContain('stroke-linejoin="round"');
    expect(glyph + glyphs).not.toMatch(/https?:|lucide|@html/i);
  });
  it("aucune dépendance d'icônes tierce", () => {
    const pkg = readFileSync(join(webDir, "package.json"), "utf8");
    expect(pkg).not.toContain("lucide");
  });
});

/** Jetons d'un bloc qui commence par `start` (jusqu'à l'accolade fermante), nom -> valeur. */
function blockTokens(start: string): Map<string, string> {
  const i = css.indexOf(start);
  expect(i, start).toBeGreaterThan(-1);
  const body = css.slice(i + start.length, css.indexOf("}", i)).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, string>();
  for (const d of body.matchAll(/((?:--)?[a-z0-9-]+)\s*:\s*([^;]+);/g)) out.set(d[1]!, d[2]!.trim().replace(/\s+/g, " "));
  return out;
}
const LIGHT = blockTokens(':root[data-theme="light"] {');
const LIGHT_DEVICE = blockTokens(':root:not([data-theme="dark"]) {');
const lhex = (name: string): string => {
  const v = LIGHT.get(name) ?? T.get(name);
  expect(v, name).toMatch(/^#[0-9A-Fa-f]{6}$/);
  return v!;
};
/** Autres jetons de couleur : une valeur par thème. */
const THEME_TOKENS = [
  "--fg-rgb", "--accent-rgb", "--blue-2-rgb", "--sky-rgb", "--deep-rgb", "--gold-rgb", "--shadow-rgb",
  "--ciel", "--lavande", "--menthe", "--rose", "--nuit", "--points", "--card-grad", "--card-solid", "--ic-grad", "--menu-bg",
  "--fg-hi", "--hue-blue", "--hue-cyan", "--hue-amber", "--link-blue", "--term-bg-2", "--term-text", "--term-cmd",
];

describe("thème clair « Jour » : contrastes WCAG AA (UI §3.4)", () => {
  const LIGHT_PAIRS: [string, string, number][] = [
    ...PAIRS,
    ["--text", "--surface-1", 4.5], ["--text-2", "--bg", 4.5], ["--text-3", "--bg", 4.5], ["--text-3", "--surface-3", 4.5],
    ["--accent-text", "--bg", 4.5], ["--accent-text", "--surface-1", 4.5], ["--accent-text", "--surface-2", 4.5], ["--danger", "--bg", 4.5], ["--warn", "--bg", 4.5], ["--info", "--bg", 4.5],
    ["--hue-blue", "--bg", 4.5], ["--hue-cyan", "--bg", 4.5], ["--hue-amber", "--bg", 4.5], ["--link-blue", "--bg", 4.5],
    ["--fg-hi", "--bg", 4.5], ["--term-text", "--bg", 4.5], ["--term-cmd", "--bg", 4.5],
    ["--text", "--ciel", 4.5], ["--text", "--lavande", 4.5], ["--text", "--menthe", 4.5], ["--text", "--rose", 4.5],
  ];
  for (const [fg, bg, min] of LIGHT_PAIRS) {
    it(`${fg} / ${bg} ≥ ${min}`, () => expect(contrast(lhex(fg), lhex(bg))).toBeGreaterThanOrEqual(min));
  }
});

// Menu ☰ du téléphone en verre (9 décembre, A) : 96 % de --bg sur un fond flouté
// quelconque. Pire cas (fond blanc ou noir sous le verre) : texte, texte secondaire et indications
// gardent le contraste AA (4,5), en thème sombre et en thème clair.
describe("menu ☰ en verre : contraste AA dans le pire cas", () => {
  const menu = readFileSync(join(here, "MobileMenu.svelte"), "utf8");
  const part = Number(/\.mm-p \{[^}]*color-mix\(in srgb, var\(--bg\) (\d+)%, transparent\)/.exec(menu)?.[1]);
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  it("part du fond lue dans MobileMenu.svelte", () => expect(part).toBe(96));
  for (const [theme, get] of [["sombre", hex], ["clair", lhex]] as const)
    for (const dessous of [[255, 255, 255], [0, 0, 0]] as const)
      it(`thème ${theme}, fond ${dessous[0] ? "blanc" : "noir"} dessous`, () => {
        const fond = composite(rgb(get("--bg")), part / 100, [...dessous]);
        for (const t of ["--text", "--text-2", "--text-3"]) expect(contrast(get(t), fond), t).toBeGreaterThanOrEqual(4.5);
      });
});
