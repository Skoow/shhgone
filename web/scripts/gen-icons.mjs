// Icônes PNG et ICO du site (marque de scripts/gen-logo.mjs), rendues localement par Chromium.
//   node scripts/gen-icons.mjs      (PW_LOCAL_CHROMIUM=1 sur le poste de développement)
// Sorties dans public/ : apple-touch-icon.png (180), icon-192.png et icon-512.png (plein cadre ; le S tient
// dans la zone sûre « maskable »), favicon.ico (16 et 32), favicon-32.png, og-image.png (aperçu de lien,
// 1200 × 630 : la marque et le nom, sans texte d'une langue ; scripts/seo-head.mjs).
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COLORS, iconSvg } from "./gen-logo.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const launch = process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {};

const PNG = {
  "apple-touch-icon.png": [180, { rond: false }],
  "icon-192.png": [192, { rond: false }],
  "icon-512.png": [512, { rond: false }],
  "favicon-16": [16, {}],
  "favicon-32": [32, {}],
};

/** ICO avec PNG embarqués (format admis depuis Windows Vista et par tous les navigateurs). */
export function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size % 256, e);
    head.writeUInt8(size % 256, e + 1);
    head.writeUInt16LE(1, e + 4); // plans
    head.writeUInt16LE(32, e + 6); // bits par pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const browser = await chromium.launch(launch);
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const out = {};
  for (const [name, [size, opts]] of Object.entries(PNG)) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(iconSvg(size, opts).replace("<svg ", '<svg id="i" '));
    await page.addStyleTag({ content: "html,body{margin:0;background:transparent}svg{display:block}" });
    out[name] = await page.locator("#i").screenshot({ omitBackground: true });
  }
  // Aperçu de lien : marque et nom centrés (ils tiennent aussi dans le recadrage carré des messageries).
  const police = readFileSync(join(web, "src", "assets", "fonts", "onest-latin-wght-normal.woff2")).toString("base64");
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<div id="og">${iconSvg(150).replaceAll(COLORS.bg, "#x").replaceAll(COLORS.trait, COLORS.bg).replaceAll("#x", COLORS.trait)}<b>Shhgone</b></div>`);
  await page.addStyleTag({
    content:
      `@font-face{font-family:Onest;src:url(data:font/woff2;base64,${police});font-weight:100 900}html,body{margin:0}` +
      `#og{width:1200px;height:630px;display:flex;align-items:center;justify-content:center;gap:32px;background:${COLORS.bg};color:${COLORS.trait}}` +
      "b{font:660 104px/1 Onest;letter-spacing:-.03em}",
  });
  await page.evaluate(() => document.fonts.ready);
  const og = await page.locator("#og").screenshot();
  await browser.close();
  writeFileSync(join(web, "public", "og-image.png"), og);
  for (const name of ["apple-touch-icon.png", "icon-192.png", "icon-512.png"]) writeFileSync(join(web, "public", name), out[name]);
  // PNG 32 px à part : des navigateurs mobiles (Firefox sur iPhone) ne lisent ni
  // l'ICO ni le SVG d'un lien « icon » et montraient une lettre à la place de l'icône.
  writeFileSync(join(web, "public", "favicon-32.png"), out["favicon-32"]);
  writeFileSync(join(web, "public", "favicon.ico"), ico([{ size: 16, data: out["favicon-16"] }, { size: 32, data: out["favicon-32"] }]));
  console.log("gen-icons : apple-touch-icon.png, icon-192.png, icon-512.png, favicon-32.png, favicon.ico, og-image.png");
}
