// Gestes communs aux tests du destinataire (open, content, save, endoflife, démo) : envoyer un
// partage par l'interface, lire le lien et le mot de passe sur « Lien prêt », puis ouvrir.
import { readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { createShare } from "../src/index";
import type { Item } from "../src/engine/pure";
import { solveAltcha } from "../e2e/altcha";
import { expect } from "./fixtures";
import { addText, cleanAll, openFilePicker, readyHeading, sendButton } from "./send-helpers";

const FILES = fileURLToPath(new URL("./files/", import.meta.url));
export const file = (name: string) => join(FILES, name);

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".svg": "image/svg+xml",
  ".html": "text/html",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
  ".exe": "application/x-msdownload",
  ".zip": "application/zip",
};
type Upload = { name: string; mimeType: string; buffer: Buffer };
/** Fichier de ui-e2e/files en mémoire (chemins et tampons ne se mélangent pas dans setFiles). */
const upload = (f: string | Upload): Upload =>
  typeof f === "string" ? { name: basename(f), mimeType: MIME[extname(f)] ?? "application/octet-stream", buffer: readFileSync(f) } : f;

export type Sent = { link: string; password: string; manage: string };

/**
 * Envoi par l'interface (bureau : options dans la colonne ; téléphone : feuille « Options »).
 * `files` : chemins de ui-e2e/files ou fichiers en mémoire ; ordre d'ajout = ordre du composeur.
 */
export async function sendShare(
  page: Page,
  url: string,
  o: {
    text?: string;
    files?: (string | { name: string; mimeType: string; buffer: Buffer })[];
    opens?: number;
    download?: boolean;
    isMobile?: boolean;
    clean?: boolean;
    title?: string;
    /**
     * « Protéger par un mot de passe » (D42-28, désactivé par défaut dans l'interface) : activé
     * ici par défaut, pour les tests écrits avec un mot de passe ; `false` : partage sans mot de
     * passe (lien « #l », `password` vide).
     */
    protect?: boolean;
  } = {},
): Promise<Sent> {
  const protect = o.protect !== false;
  // Lien de gestion : plus affiché sur « Lien prêt » (gardé dans « Partages », D42-30) ; le
  // test le déduit de l'en-tête X-Shh-Manage de la création (S_gestion), comme send.spec.ts. La
  // création part dès l'ajout du premier élément (envoi anticipé, D41-19) : écoute posée avant.
  let manage = "";
  const onRequest = (r: import("@playwright/test").Request) => {
    const u = new URL(r.url());
    if (r.method() === "POST" && u.pathname === "/api/shares")
      void r.allHeaders().then((h) => {
        if (h["x-shh-manage"]) manage = `${u.origin}/s#m${h["x-shh-manage"]}`;
      });
  };
  page.on("request", onRequest);
  await page.goto(url);
  if (o.text !== undefined) await addText(page, o.text);
  if (o.files?.length) {
    const chooser = openFilePicker(page);
    await (await chooser).setFiles(o.files.map(upload));
    await expect(page.locator("[data-row]")).toHaveCount(o.files.length + (o.text !== undefined ? 1 : 0));
    // Rien n'est nettoyé sans le balai : « Tout nettoyer » pour l'éprouver.
    if (o.clean) await cleanAll(page);
  }
  if (o.opens !== undefined || o.download === false || o.title !== undefined || protect) {
    let opts = page.locator(".side");
    // Téléphone : feuille « Options » (aussi quand l'appelant ne le dit pas : la colonne est cachée).
    const mobile = o.isMobile ?? !(await opts.isVisible().catch(() => false));
    if (mobile) {
      await page.getByRole("button", { name: /^Options · / }).click();
      opts = page.getByRole("dialog", { name: "Options" });
    }
    // Nom du partage : premier champ des options.
    if (o.title !== undefined) await opts.getByLabel("Nom du partage (facultatif)").fill(o.title);
    if (o.opens !== undefined) await choisirOuvertures(opts, o.opens);
    if (o.download === false) {
      const sw = opts.getByRole("switch", { name: "Autoriser le téléchargement" });
      await sw.click();
      await expect(sw).toHaveAttribute("aria-checked", "false");
    }
    if (protect) {
      const sw = opts.getByRole("switch", { name: "Protéger par un mot de passe" });
      await expect(sw).toHaveAttribute("aria-checked", "false"); // désactivé par défaut (D42-28)
      await sw.click();
      await expect(sw).toHaveAttribute("aria-checked", "true");
    }
    if (mobile) await page.keyboard.press("Escape");
  }
  await sendButton(page).click();
  await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
  page.off("request", onRequest);
  await expect.poll(() => manage).toMatch(/#m[A-Za-z0-9_-]{43}$/);
  await expect(page.locator("[data-kept]")).toBeVisible();
  await expect(page.locator("[data-manage]")).toHaveCount(0);
  const read = async (l: ReturnType<Page["locator"]>) => (await l.locator(".sr-only").first().textContent()) ?? "";
  const link = await read(page.getByRole("group", { name: "Lien", exact: true }));
  // Mot de passe masqué à l'arrivée : l'œil l'affiche, puis le remasque. Sans mot de passe : aucun.
  const pw = page.getByRole("group", { name: "Mot de passe", exact: true });
  let password = "";
  if (protect) {
    // Masqué à l'arrivée (28 novembre, soir) : l'œil l'affiche, puis lu.
    await pw.locator("[data-reveal]").click();
    password = await read(pw);
  } else await expect(pw).toHaveCount(0);
  expect(link).toMatch(protect ? /#[A-Za-z0-9_-]{43}$/ : /#l[A-Za-z0-9_-]{43}$/);
  return { link, password, manage };
}

/** Bouton « Ouvrir » d'un partage sans mot de passe (D42-28). */
export const openButton = (page: Page) => page.getByRole("button", { name: /^(Ouvrir|Ouverture…)$/ });

/** Ouvre un partage sans mot de passe (geste « Ouvrir ») ; attend l'écran de contenu. */
export async function openNoPassword(page: Page): Promise<void> {
  await expect(pwField(page)).toHaveCount(0);
  await openButton(page).click();
  await expect(page.getByRole("heading", { name: /^Contenu(, .+)?$/ })).toBeVisible({ timeout: 30_000 });
}

/** Contexte neuf (aucun état partagé avec l'expéditeur), même locale. */
export async function freshPage(browser: Browser, opts: Parameters<Browser["newContext"]>[0] = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ locale: "fr-FR", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...opts });
  return { ctx, page: await ctx.newPage() };
}

export const unlockButton = (page: Page) => page.getByRole("button", { name: /^(Déverrouiller|Déchiffrement)/ });
export const pwField = (page: Page) => page.getByLabel("Mot de passe", { exact: true });

/**
 * Saisit le mot de passe et déverrouille ; attend l'écran de contenu (titré « Contenu », ou du nom
 * du partage, précédé de « Contenu, » pour les lecteurs d'écran :).
 */
export async function unlock(page: Page, password: string): Promise<void> {
  await pwField(page).fill(password);
  await unlockButton(page).click();
  await expect(page.getByRole("heading", { name: /^Contenu(, .+)?$/ })).toBeVisible({ timeout: 30_000 });
}

/** « Voir note.txt » : le texte déchiffré à l'écran. */
export async function voirNote(page: Page, texte: string): Promise<void> {
  await page.getByRole("button", { name: "Voir note.txt" }).click();
  await expect(page.getByRole("dialog")).toContainText(texte);
}
/** Rien du partage à l'écran : ni visionneuse, ni texte. */
export async function plusRien(page: Page, texte: string): Promise<void> {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.content()).not.toContain(texte);
}

/** Animations finies (entrées, dissolution) : contraste et captures stables. */
export const settle = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );

/**
 * Ligne du texte envoyé par `addText` chez le destinataire : plus de Note ni de Vocal dans les
 * partages (13 décembre), ce texte part comme fichier « note.txt » (famille « text »). La ligne
 * ne montre que le nom, jamais le contenu.
 */
export const noteRow = (page: Page, name = "note.txt") => page.locator('li.row[data-kind="text"]').filter({ has: page.locator(`.name[title="${name}"]`) });

/**
 * Partage « d'avant le 13 décembre » : plus de Note ni de Vocal dans les partages (13 décembre),
 * mais un lien déjà envoyé qui en contient doit toujours s'ouvrir. L'interface ne sait plus en
 * créer : le partage est fait ici par le client de transfert du site (même chiffrement, même
 * manifeste), avec une note (élément « text », titre « Note ») et/ou un mémo vocal (fichier
 * audio marqué « vocal » dans le manifeste chiffré, comme l'enregistreur le faisait).
 */
export const LEGACY_PW = "Kq7!mP2#x?a"; // forme d'un mot de passe généré (D41-15)
export async function legacyShare(origin: string, o: { note?: string; voice?: boolean; files?: string[]; opens?: number }): Promise<Sent> {
  const items: Item[] = [];
  if (o.note !== undefined) items.push({ kind: "text", name: "Note", mime: "text/plain;charset=utf-8", data: new TextEncoder().encode(o.note) as Uint8Array<ArrayBuffer> });
  if (o.voice) items.push({ kind: "file", name: "Mémo vocal 1.ogg", mime: "audio/ogg", data: new Uint8Array(readFileSync(file("vocal.ogg"))), clean: "vocal" });
  for (const f of o.files ?? []) {
    const u = upload(f);
    items.push({ kind: "file", name: u.name, mime: u.mimeType, data: new Uint8Array(u.buffer) });
  }
  const r = await createShare(origin, items, { ttlHours: 12, maxOpens: o.opens ?? 1, password: LEGACY_PW, solveCaptcha: solveAltcha });
  return { link: r.link, password: LEGACY_PW, manage: r.manage };
}
/** Ligne d'une note d'un ancien partage chez le destinataire (la ligne ne montre que le titre). */
export const legacyNoteRow = (page: Page, title = "Note") => page.locator('li.row[data-kind="note"]').filter({ has: page.locator(`.name[title="${title}"]`) });

/** Aller à la page Sécurité : lien du pied de page s'il est visible, sinon Réglages (onglet ou en-tête). */
export async function goSecurity(page: Page) {
  // Pied de page chez le destinataire et sur les pages d'information ; plus sur les écrans de
  // l'application (gestion d'un partage…, 12 décembre) : menu « Sécurité » de l'en-tête sur
  // ordinateur ; sur téléphone, le menu ☰ n'y mène pas (2 décembre) : adresse tapée.
  const foot = page.locator("footer.foot").getByRole("link", { name: "Sécurité", exact: true });
  if ((await foot.count()) > 0) {
    await foot.scrollIntoViewIfNeeded();
    return foot.click();
  }
  const menu = page.getByRole("banner").getByRole("button", { name: "Sécurité", exact: true });
  if (await menu.isVisible()) {
    await menu.click();
    return page.getByRole("banner").getByRole("link", { name: /^Sécurité en détail/ }).click();
  }
  await page.goto(new URL("/security", page.url()).href);
}

/**
 * Nombre d'ouvertures (D42-90 : 10 pour toutes les offres, donc « − n + » au lieu du contrôle
 * segmenté, Options.svelte) : « Augmenter » ou « Diminuer », comme une personne, jusqu'à n.
 */
export async function choisirOuvertures(opts: Locator, n: number): Promise<void> {
  const groupe = opts.getByRole("group", { name: "Ouvertures" });
  const valeur = groupe.locator(".value");
  for (let k = 0; k < 20; k++) {
    const v = Number(await valeur.textContent());
    if (v === n) break;
    await groupe.getByRole("button", { name: v < n ? "Augmenter" : "Diminuer" }).click();
    await expect(valeur).not.toHaveText(String(v));
  }
  await expect(valeur).toHaveText(String(n));
}
