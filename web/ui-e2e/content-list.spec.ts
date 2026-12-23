// Page de contenu « 2027 » en listes compactes : une ligne par élément (icône de format, nom, type, taille, temps estimé,
// actions), groupes par catégorie avec nombre et taille ; téléchargement d'un fichier, d'une
// catégorie, de tout ; pause, reprise, arrêt ; visionneuse en panneau ; archive .zip ;
// « voir seulement ». Captures fr-FR à 1440 et 390 px.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { axe, capture, expect, test } from "./fixtures";
import { file, freshPage, sendShare, settle, unlock, type Sent } from "./open-helpers";

test.use({ locale: "fr-FR" });

const TEXT = "Bonjour,\nvoici les documents de la réunion.";
const NAMES = ["foret-brume.jpg", "lac-gele.jpg", "schema.png", "vocal.ogg", "anniversaire-lou.webm", "contrat.pdf", "budget-2026.xlsx", "archive.zip", "installer.exe", "trap.svg"];
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
/** Octets partis : les photos sont nettoyées à l'ajout, le reste part tel quel. */
/** Octets envoyés : le fichier tel quel (nettoyage automatique désactivé par défaut, CLEAN4). */
async function sentBytes(n: string): Promise<Buffer> {
  return readFileSync(file(n));
}

async function share(browser: Browser, origin: string, o: { download?: boolean } = {}): Promise<Sent> {
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, origin + "/send", { text: TEXT, files: NAMES.map(file), opens: 5, download: o.download });
  await s.ctx.close();
  return sent;
}

const rows = (page: Page) => page.locator("li.row");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

test("listes compactes : groupes, icônes par format, types, tailles, temps estimés ; axe ; captures", async ({ page, shh, browser }, info) => {
  test.setTimeout(180_000);
  const sent = await share(browser, shh.origin);
  await page.goto(sent.link);
  await unlock(page, sent.password);

  const heads = await page.locator("section.group h2").allTextContents();
  // Plus de Note ni de Vocal dans les partages (13 décembre) : le texte part en « note.txt » (Documents).
  expect(heads).toEqual(["Photos", "Vidéos", "Audio et vocaux", "Documents", "Archives", "Autres"]);
  // Chaque en-tête : nombre et taille cumulée.
  await expect(page.locator('[data-group="photos"] .gm:not(.eta)')).toHaveText(/^4 · /);
  // Une icône de format par ligne, avec son étiquette.
  const fmt = async (name: string) => row(page, name).locator("svg.fi").getAttribute("data-format");
  expect(await fmt("contrat.pdf")).toBe("PDF");
  expect(await fmt("budget-2026.xlsx")).toBe("XLS");
  expect(await fmt("archive.zip")).toBe("ZIP");
  expect(await fmt("installer.exe")).toBe("EXE");
  expect(await fmt("foret-brume.jpg")).toBe("JPG");
  expect(await fmt("schema.png")).toBe("PNG");
  expect(await fmt("vocal.ogg")).toBe("OGG");
  expect(await fmt("trap.svg")).toBe("SVG");
  await expect(row(page, "contrat.pdf")).toContainText("Document PDF");
  // Empreinte SHA-256 : au même endroit que chez l'expéditeur, celle des octets
  // envoyés, lue dans le manifeste chiffré ; le fichier texte a la sienne.
  for (const n of NAMES) await expect(row(page, n).locator(`[data-sha256="${sha(await sentBytes(n))}"]`)).toHaveCount(1);
  await expect(row(page, "note.txt").locator(`[data-sha256="${sha(Buffer.from(TEXT, "utf8"))}"]`)).toHaveCount(1);
  // Aucune estimation avant un débit mesuré dans cette session.
  await expect(row(page, "contrat.pdf")).not.toContainText(/env\.\s/);
  await expect(page.locator(".sum")).not.toContainText("(estimation)");
  await expect(page.locator(".gm.eta")).toHaveCount(0);
  // « Voir » sur image, vidéo, texte et PDF (cadre isolé, CLEAN5), « Écouter » sur le son ;
  // jamais sur SVG, programme, archive : seulement « Télécharger ».
  for (const n of ["foret-brume.jpg", "anniversaire-lou.webm", "contrat.pdf"]) await expect(row(page, n).getByRole("button", { name: `Voir ${n}` })).toBeVisible();
  await expect(row(page, "vocal.ogg").getByRole("button", { name: "Écouter vocal.ogg" })).toHaveText("Écouter");
  // Icône de haut-parleur maison, pas l'œil de « Voir ».
  await expect(row(page, "vocal.ogg").getByRole("button", { name: "Écouter vocal.ogg" }).locator("svg.ic-volume")).toHaveCount(1);
  await expect(row(page, "vocal.ogg").getByRole("button", { name: "Écouter vocal.ogg" }).locator("svg.ic-eye")).toHaveCount(0);
  for (const n of ["trap.svg", "installer.exe", "archive.zip"]) {
    await expect(row(page, n).getByRole("button", { name: /^(Voir|Écouter)/ })).toHaveCount(0);
    await expect(row(page, n).getByRole("button", { name: `Télécharger ${n}` })).toBeVisible();
  }
  // Aucune vignette : aucune image ni canvas dans la liste.
  expect(await page.locator("ul.items img, ul.items canvas").count()).toBe(0);
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await capture(page, "content-list-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Zones tactiles : 44 px au moins, sauf les pastilles au coin de l'icône (24 px, WCAG 2.5.8, UI6).
  const small = await page.locator("ul.items button:not([data-corner]), [data-download-bar] button").evaluateAll((bs) =>
    bs.filter((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44).map((b) => b.getAttribute("aria-label") ?? b.textContent),
  );
  expect(small).toEqual([]);
  expect(await axe(page)).toEqual([]);
  await capture(page, "content-list-390");
  void info;
});

/** Faux sélecteurs (fichier, dossier) : octets gardés en mémoire de la page, SHA-256 à la fermeture. */
async function fakePickers(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __fs: Record<string, { sha?: string; aborted?: boolean; bytes: number }>; __dirPicks: number } & Record<string, unknown>;
    w.__fs = {};
    w.__dirPicks = 0;
    const writable = (name: string) => {
      const parts: Uint8Array[] = [];
      const f = (w.__fs[name] = { bytes: 0 } as { sha?: string; aborted?: boolean; bytes: number });
      return {
        write: async (c: Uint8Array) => {
          parts.push(new Uint8Array(c));
          f.bytes += c.length;
        },
        close: async () => {
          const h = await crypto.subtle.digest("SHA-256", await new Blob(parts as BlobPart[]).arrayBuffer());
          f.sha = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
        },
        abort: async () => void (f.aborted = true),
      };
    };
    w.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => ({ createWritable: async () => writable(suggestedName) });
    w.showDirectoryPicker = async () => {
      w.__dirPicks++;
      return {
        getFileHandle: async (n: string, o?: { create?: boolean }) => {
          if (!o?.create && !(n in w.__fs)) throw new DOMException("absent", "NotFoundError");
          return { createWritable: async () => writable(n) };
        },
      };
    };
  });
}
const fs = (page: Page) => page.evaluate(() => (window as unknown as { __fs: Record<string, { sha?: string; aborted?: boolean; bytes: number }> }).__fs);

/** Fichiers de 9 Mio pseudo-aléatoires (3 segments chacun). */
function big(seed: number): Buffer {
  const b = Buffer.alloc(9 * 1048576);
  for (let i = 0, x = seed; i < b.length; i++) b[i] = (x = (x * 1103515245 + 12345) & 0x7fffffff) >>> 16;
  return b;
}
const A = big(3);
const B = big(5);
const C = big(9);

test("contrôles à trois niveaux : fichier, catégorie, tout ; pause sans relecture, reprise, arrêt ; captures", async ({ page, shh, browser }) => {
  test.setTimeout(240_000);
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/send", {
    files: [
      { name: "a.bin", mimeType: "application/octet-stream", buffer: A },
      { name: "b.bin", mimeType: "application/octet-stream", buffer: B },
      { name: "c.bin", mimeType: "application/octet-stream", buffer: C },
    ],
    opens: 3,
  });
  await s.ctx.close();
  await fakePickers(page);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  // Segments lents et comptés : une pause ne doit rien relire.
  const reads: number[] = [];
  let delay = 700;
  let gate: Promise<void> | null = null;
  await page.route("**/api/shares/segments/*", async (r) => {
    reads.push(Number(r.request().url().split("/").pop()));
    await new Promise((res) => setTimeout(res, delay));
    if (gate) await gate;
    await r.continue().catch(() => undefined); // lecture arrêtée entre-temps
  });

  // Fichier : pause, puis reprise ; aucun segment demandé pendant la pause ; contenu exact.
  await page.getByRole("button", { name: "Télécharger a.bin" }).click();
  await expect(row(page, "a.bin")).toHaveAttribute("data-state", "downloading");
  await page.getByRole("button", { name: "Mettre en pause a.bin" }).click();
  await expect(row(page, "a.bin")).toHaveAttribute("data-state", "paused");
  await settle(page);
  await capture(page, "content-paused-1440");
  await page.waitForTimeout(1500);
  const during = reads.length;
  await page.waitForTimeout(2000);
  expect(reads.length).toBe(during);
  await page.getByRole("button", { name: "Reprendre a.bin" }).click();
  await expect(row(page, "a.bin")).toHaveAttribute("data-state", "done", { timeout: 60_000 });
  expect((await fs(page))["a.bin"]!.sha).toBe(sha(A));
  expect(new Set(reads).size).toBe(reads.length); // aucun segment relu

  // Arrêt : partiel supprimé, la ligne revient au départ.
  await page.getByRole("button", { name: "Télécharger b.bin" }).click();
  await expect(row(page, "b.bin")).toHaveAttribute("data-state", "downloading");
  await page.getByRole("button", { name: "Arrêter b.bin" }).click();
  await expect(row(page, "b.bin")).toHaveAttribute("data-state", "idle", { timeout: 20_000 });
  await expect.poll(async () => (await fs(page))["b.bin"]?.aborted).toBe(true);

  // Catégorie : un seul choix de dossier, pause et reprise de la catégorie.
  await page.getByRole("button", { name: "Télécharger la catégorie Autres" }).click();
  await expect(page.locator('li.row[data-state="downloading"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Mettre en pause la catégorie Autres" }).click();
  await expect(page.locator('li.row[data-state="paused"]')).toHaveCount(3);
  await page.getByRole("button", { name: "Reprendre la catégorie Autres" }).click();
  await expect(page.locator('li.row[data-state="done"]')).toHaveCount(3, { timeout: 90_000 });
  expect(await page.evaluate(() => (window as unknown as { __dirPicks: number }).__dirPicks)).toBe(1);
  const got = await fs(page);
  // Le dossier contenait déjà a.bin et b.bin (partiel) : jamais d'écrasement, « (2) ».
  expect(got["a (2).bin"]!.sha).toBe(sha(A));
  expect(got["c.bin"]!.sha).toBe(sha(C));

  // Tout : progression d'ensemble, Tout mettre en pause, Tout reprendre, Tout arrêter. Segments
  // retenus jusqu'à « Tout arrêter » : avec la lecture d'avance (A2), les 3 segments de c.bin seraient sinon
  // arrivés pendant la pause, et la reprise finirait aussitôt.
  delay = 900;
  let open!: () => void;
  gate = new Promise<void>((res) => (open = res));
  await page.getByRole("button", { name: "Télécharger à nouveau c.bin" }).click();
  await expect(page.locator('[data-progress="all"]')).toBeVisible();
  await page.getByRole("button", { name: "Tout mettre en pause" }).click();
  await expect(row(page, "c.bin")).toHaveAttribute("data-state", "paused");
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Tout reprendre" }).click();
  await expect(row(page, "c.bin")).toHaveAttribute("data-state", "downloading");
  await page.getByRole("button", { name: "Tout arrêter" }).click();
  open(); // l'arrêt prend effet à la tranche suivante : les segments retenus arrivent
  await expect(row(page, "c.bin")).toHaveAttribute("data-state", "idle", { timeout: 20_000 });
});

test("visionneuse en panneau : précédent, suivant, Début, Fin, Échap rend le focus, balayage au doigt ; axe ; captures", async ({ page, shh, browser, browserName }) => {
  test.setTimeout(180_000);
  const sent = await share(browser, shh.origin);
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const voir = page.getByRole("button", { name: "Voir foret-brume.jpg" });
  await voir.click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toHaveAttribute("aria-roledescription", "carousel");
  await expect(dlg.getByRole("heading")).toHaveText("foret-brume.jpg");
  // Plus de Note dans les partages (13 décembre) : le texte « note.txt » est dans Documents, après les photos.
  await expect(dlg.locator(".count")).toHaveText("1 / 7");
  await expect(dlg.locator("img")).toBeVisible();
  // Un panneau, pas toute la page.
  const box = (await dlg.boundingBox())!;
  expect(box.width).toBeLessThan(1440 - 100);
  await settle(page);
  expect(await axe(page)).toEqual([]);
  await capture(page, "viewer-1440");
  await page.keyboard.press("ArrowRight");
  await expect(dlg.getByRole("heading")).toHaveText("lac-gele.jpg");
  await page.keyboard.press("End");
  await expect(dlg.getByRole("heading")).toHaveText("contrat.pdf"); // les documents viennent en dernier (CLEAN5 : PDF visible)
  await page.keyboard.press("ArrowLeft"); // le fichier texte, juste avant, dans Documents
  await expect(dlg.locator("pre")).toHaveText(TEXT);
  await page.keyboard.press("Home");
  await expect(dlg.getByRole("heading")).toHaveText("foret-brume.jpg");
  await page.keyboard.press("ArrowLeft"); // déjà au début : rien
  await expect(dlg.locator(".count")).toHaveText("1 / 7");
  // Balayage au doigt : élément suivant, puis fermeture vers le bas. Chromium : vrais touchers
  // (le navigateur garde pour lui ce que `touch-action` lui laisse) ; ailleurs, événements fabriqués.
  const stage = dlg.locator(".stage");
  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  await cdp?.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const swipe = async (dx: number, dy: number) => {
    const r = (await stage.boundingBox())!;
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    if (!cdp)
      return stage.evaluate((el, [x, y, dx, dy]) => {
        const o = { pointerId: 7, pointerType: "touch", bubbles: true, clientX: x!, clientY: y! };
        el.dispatchEvent(new PointerEvent("pointerdown", o));
        el.dispatchEvent(new PointerEvent("pointerup", { ...o, clientX: x! + dx!, clientY: y! + dy! }));
      }, [x, y, dx, dy]);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let k = 1; k <= 8; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * k) / 8, y: y + (dy * k) / 8 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(-80, 4);
  await expect(dlg.getByRole("heading")).toHaveText("lac-gele.jpg");
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(voir).toBeFocused();
  await voir.click();
  await swipe(2, 120);
  await expect(dlg).toHaveCount(0);
  // Téléphone : le panneau reste un panneau.
  await page.setViewportSize({ width: 390, height: 844 });
  await voir.click();
  await expect(dlg.locator("img")).toBeVisible();
  await settle(page);
  await capture(page, "viewer-390");
});

test("archive .zip sans sélecteur : confirmation des fichiers à risque, archive reçue, mêmes noms et mêmes octets", async ({ page, shh, browser }) => {
  test.setTimeout(180_000);
  const sent = await share(browser, shh.origin);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showSaveFilePicker;
    delete w.showDirectoryPicker;
  });
  await page.goto(sent.link);
  await unlock(page, sent.password);
  await page.getByRole("button", { name: "Tout télécharger en .zip" }).click();
  await expect(page.getByText(/Ces fichiers peuvent exécuter du code sur votre appareil\s: .*installer\.exe/)).toBeVisible();
  await settle(page);
  await capture(page, "zip-confirm-1440");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger quand même" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe("shhgone.zip");
  await expect(page.locator('[data-progress="zip"]')).toContainText("Archive enregistrée");
  const dir = mkdtempSync(join(tmpdir(), "shh-zip-e2e-"));
  const p = join(dir, "a.zip");
  writeFileSync(p, readFileSync(await d.path()));
  const out = JSON.parse(
    execFileSync("python3", ["-I", "-c", "import sys,zipfile,hashlib,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps({i.filename:hashlib.sha256(z.read(i)).hexdigest() for i in z.infolist()}))", p]).toString(),
  ) as Record<string, string>;
  for (const n of NAMES) expect(out[n], n).toBe(sha(await sentBytes(n)));
  // Plus de Note dans les partages (13 décembre) : le texte est un fichier « note.txt », dans
  // l'archive comme les autres (une note d'un ancien partage n'y va jamais : voice.spec.ts).
  expect(out["note.txt"]).toBe(sha(Buffer.from(TEXT, "utf8")));
  expect(Object.keys(out)).toHaveLength(NAMES.length + 1);
});

test("« voir seulement » : aucune action de téléchargement ni de copie dans tout le DOM, visionneuse comprise ; mention honnête", async ({ page, shh, browser }) => {
  test.setTimeout(180_000);
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/send", { text: TEXT, files: [file("foret-brume.jpg"), file("vocal.ogg")], download: false });
  await s.ctx.close();
  await page.goto(sent.link);
  await unlock(page, sent.password);
  await page.getByRole("button", { name: "Voir foret-brume.jpg" }).click();
  await expect(page.getByRole("dialog").locator("img")).toBeVisible();
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll("button, a")].map((b) => (b.getAttribute("aria-label") ?? "") + " " + (b.textContent ?? "")).filter((t) => /Télécharger|Tout télécharger|\.zip|Copier/.test(t)),
  );
  expect(bad).toEqual([]);
  await expect(page.locator("[data-download-bar]")).toHaveCount(0);
  await expect(page.getByRole("dialog").getByText("Une capture d'écran reste possible.", { exact: false })).toBeVisible();
  await settle(page);
  await capture(page, "view-only-viewer-1440");
});

// D42-58 : « voir seulement » renforcé. Impression : rien du contenu reçu (titre, liste, note,
// visionneuse), une phrase seulement ; texte : ni sélection, ni copier, ni couper, toujours lu
// par un lecteur d'écran ; image et vidéo : ni glisser, ni menu contextuel, ni téléchargement
// dans les contrôles, ni lecture sur un autre appareil. Avec le téléchargement permis : rien de tout cela.
test("« voir seulement » renforcé : impression bloquée, copie et coupe bloquées, image et vidéo protégées ; téléchargement permis : rien de bloqué", async ({ page, shh, browser }) => {
  test.setTimeout(240_000);
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/send", { text: TEXT, files: [file("foret-brume.jpg"), file("anniversaire-lou.webm")], download: false });
  await s.ctx.close();
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const viewer = page.getByRole("dialog");
  const note = page.locator("[data-print-note]");

  // Impression de la liste : seule la phrase.
  await expect(note).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(note).toBeVisible();
  await expect(note).toHaveText("L'expéditeur n'a pas autorisé le téléchargement : le contenu de ce partage ne s'imprime pas.");
  await expect(page.locator("li.row").first()).toBeHidden();
  await expect(page.locator("[data-large-title]")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator("li.row").first()).toBeVisible();

  // Texte : sélection impossible, copier et couper refusés, texte toujours dans l'arbre d'accessibilité.
  // Plus de Note ni de Vocal dans les partages (13 décembre) : le texte est le fichier « note.txt ».
  await page.getByRole("button", { name: "Voir note.txt" }).click();
  const pre = viewer.locator("pre[dir=auto]");
  await expect(pre).toHaveText(TEXT);
  await expect(pre).toHaveCSS("user-select", "none");
  const blocked = await pre.evaluate((e) =>
    ["copy", "cut", "contextmenu", "dragstart"].map((t) => {
      const ev = new Event(t, { bubbles: true, cancelable: true });
      e.dispatchEvent(ev);
      return ev.defaultPrevented;
    }),
  );
  expect(blocked).toEqual([true, true, true, true]);
  await expect(pre).not.toHaveAttribute("aria-hidden", /.*/);
  expect(await viewer.ariaSnapshot()).toContain("voici les documents");
  // Visionneuse ouverte : elle ne s'imprime pas non plus.
  await page.emulateMedia({ media: "print" });
  await expect(viewer).toBeHidden();
  await expect(note).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await expect(pre).toBeVisible();
  await page.keyboard.press("Escape");

  // Image : ni glisser, ni menu contextuel.
  await page.getByRole("button", { name: "Voir foret-brume.jpg" }).click();
  const img = viewer.locator("img");
  await expect(img).toBeVisible();
  expect(await img.getAttribute("draggable")).toBe("false");
  expect(await img.evaluate((e) => ["contextmenu", "dragstart"].map((t) => { const ev = new Event(t, { bubbles: true, cancelable: true }); e.dispatchEvent(ev); return ev.defaultPrevented; }))).toEqual([true, true]);
  await page.keyboard.press("Escape");

  // Vidéo : contrôles sans téléchargement ni lecture à distance, ni image dans l'image, ni glisser, ni menu.
  await page.getByRole("button", { name: "Voir anniversaire-lou.webm" }).click();
  const video = viewer.locator("video");
  await expect(video).toBeVisible({ timeout: 30_000 });
  expect(await video.getAttribute("controlslist")).toBe("nodownload noremoteplayback");
  // Propriété ou attribut selon le moteur (WebKit pose la propriété sans l'attribut).
  const flag = (n: string, p: string) => video.evaluate((e, [a, b]) => e.hasAttribute(a!) || (e as unknown as Record<string, unknown>)[b!] === true, [n, p]);
  expect(await flag("disablepictureinpicture", "disablePictureInPicture")).toBe(true);
  expect(await flag("disableremoteplayback", "disableRemotePlayback")).toBe(true);
  expect(await video.getAttribute("draggable")).toBe("false");
  expect(await video.evaluate((e) => ["contextmenu", "dragstart"].map((t) => { const ev = new Event(t, { bubbles: true, cancelable: true }); e.dispatchEvent(ev); return ev.defaultPrevented; }))).toEqual([true, true]);
  await page.keyboard.press("Escape");

  // Téléchargement permis : la liste s'imprime, le texte (« note.txt ») se sélectionne et se copie.
  const s2 = await freshPage(browser);
  const sent2 = await sendShare(s2.page, shh.origin + "/send", { text: TEXT, files: [file("foret-brume.jpg")] });
  await s2.ctx.close();
  const p2 = (await freshPage(browser)).page;
  await p2.goto(sent2.link);
  await unlock(p2, sent2.password);
  await expect(p2.locator("[data-print-note]")).toHaveCount(0);
  await p2.emulateMedia({ media: "print" });
  await expect(p2.locator("li.row").first()).toBeVisible();
  await p2.emulateMedia({ media: "screen" });
  await p2.getByRole("button", { name: "Voir note.txt" }).click();
  const pre2 = p2.getByRole("dialog").locator("pre[dir=auto]");
  await expect(pre2).toHaveText(TEXT);
  await expect(pre2).not.toHaveCSS("user-select", "none");
  expect(await pre2.evaluate((e) => { const ev = new Event("copy", { bubbles: true, cancelable: true }); e.dispatchEvent(ev); return ev.defaultPrevented; })).toBe(false);
  await p2.context().close();
});

test("destruction ici : illustration du document qui se défait, aucun cadenas ; mouvement réduit fixe ; axe ; captures", async ({ page, shh, browser }) => {
  test.setTimeout(180_000);
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/send", { text: TEXT });
  await s.ctx.close();
  await page.goto(sent.link);
  await unlock(page, sent.password);
  await page.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  const art = page.locator('svg[data-state="destroyed"]');
  await expect(art).toBeVisible({ timeout: 20_000 });
  await capture(page, "destroyed-art-start");
  await page.waitForTimeout(450);
  await capture(page, "destroyed-art-mid");
  await settle(page);
  await capture(page, "destroyed-art-end");
  expect(await art.locator("rect.dot").count()).toBe(48);
  expect(await page.locator(".ic-lock-open, [data-state='destroyed'] .ic-lock-open").count()).toBe(0);
  expect(await page.locator("svg.ic-lock-open").count()).toBe(0);
  expect(await axe(page)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "destroyed-art-390");
});

test.describe("mouvement réduit", () => {
  test.use({ reducedMotion: "reduce" });
  test("illustration « détruit » sans aucune animation", async ({ page, shh, browser }) => {
    test.setTimeout(180_000);
    const s = await freshPage(browser);
    const sent = await sendShare(s.page, shh.origin + "/send", { text: TEXT });
    await s.ctx.close();
    await page.goto(sent.link);
    await unlock(page, sent.password);
    await page.getByRole("button", { name: "Supprimer ce partage", exact: true }).click();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    const art = page.locator('svg[data-state="destroyed"]');
    await expect(art).toBeVisible({ timeout: 20_000 });
    expect(await art.evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
  });
});

test("mémo vocal WebM (audio/webm) : « Audio » chez l'expéditeur et chez le destinataire, action « Écouter »", async ({ page, shh, browser }) => {
  test.setTimeout(120_000);
  const memo = { name: "Mémo vocal 1.webm", mimeType: "audio/webm", buffer: readFileSync(new URL("../src/media/fixtures/chromium-audio.webm", import.meta.url)) };
  const s = await freshPage(browser);
  const sent = await sendShare(s.page, shh.origin + "/send", { files: [memo], opens: 5 });
  await s.ctx.close();
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const r = row(page, "Mémo vocal 1.webm");
  await expect(r).toContainText("Audio");
  await expect(r).not.toContainText("Vidéo");
  await expect(page.locator('[data-group="audio"]')).toContainText("Mémo vocal 1.webm");
  await expect(r.getByRole("button", { name: "Écouter Mémo vocal 1.webm" })).toHaveText("Écouter");
  await expect(r.getByRole("button", { name: "Écouter Mémo vocal 1.webm" }).locator("svg.ic-volume")).toHaveCount(1);
});
