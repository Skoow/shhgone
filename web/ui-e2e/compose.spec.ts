// Composeur (UI §9.2, §9.3), v3 : passage de l'accueil au composeur au premier ajout.
// Ordinateur (≥ 760 px) : en-tête de capacité, zone de dépôt, « Créer sur place », une seule
// liste compacte partout (icône de format, nom, type, taille, temps estimé) ; options dans une colonne
// collée dont le pied (Chiffrer et envoyer) reste visible. Téléphone : app (lignes compactes,
// menu « … », barre collée, options en feuille). Captures fr-FR à 1440 × 900, 1920 × 1080, 390 × 844.
import { closeSync, ftruncateSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { axe, capture, expect, test } from "./fixtures";
import { clearAll, composerFits, openFilePicker } from "./send-helpers";
import { horsEcran } from "./mise-en-page";

// Plus de Note ni de Vocal dans les partages (13 décembre) : un texte part comme fichier « .txt »
// (catégorie Documents), le texte collé devient « Texte collé N.txt ».

const FILES = fileURLToPath(new URL("./files/", import.meta.url));
const f = (name: string) => join(FILES, name);
const PHOTOS = ["plage-nuit.jpg", "toits-belleville.jpg", "marche-matin.jpg", "foret-brume.jpg", "lac-gele.jpg", "rue-pluie.jpg"].map(f);
/** 6 photos, une vidéo, un PDF, une archive (+ un fichier texte = 10 éléments). */
const MIXED = [...PHOTOS, f("anniversaire-lou.webm"), f("contrat.pdf"), f("archive.zip")];

async function open(page: Page, origin: string) {
  await page.goto(origin + "/send");
  await expect(page.getByRole("heading", { name: "Votre partage" })).toBeVisible();
}
/** Choisit des fichiers par la feuille d'ajout (« Commencer » ou « Ajouter ») ou la zone de dépôt (composeur). */
async function browse(page: Page, files: string[] | { name: string; mimeType: string; buffer: Buffer }[], wait = true) {
  const before = await rows(page).count();
  await (await openFilePicker(page)).setFiles(files as never);
  if (!wait) return;
  await expect.poll(() => rows(page).count()).not.toBe(before);
}
/** Fichier texte « <nom>.txt » (text/plain) par le sélecteur : plus de Note dans les partages (13 décembre). */
async function addTextFile(page: Page, body: string, name = "note") {
  await browse(page, [{ name: `${name}.txt`, mimeType: "text/plain", buffer: Buffer.from(body, "utf8") }]);
}
const rows = (page: Page) => page.locator("[data-row]");
/** Jauge de capacité : en tête (téléphone) ou dans la barre d'outils sous « Créer sur place » (ordinateur, 12 décembre). */
const jauge = (page: Page) => page.locator(".top .capg, [data-outils] .og").filter({ visible: true });
const names = (page: Page) => page.locator("[data-row] .nm").allTextContents();
const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
const send = (page: Page) => page.getByRole("button", { name: "Chiffrer et envoyer" });
const inViewport = (l: Locator) =>
  l.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight && r.height > 0;
  });

/** Les options : la colonne de droite (ordinateur) ou la feuille ouverte par « Options » (téléphone). */
async function options(page: Page, isMobile: boolean): Promise<Locator> {
  if (!isMobile) return page.locator(".side");
  await page.getByRole("button", { name: /^Options · / }).click();
  const dlg = page.getByRole("dialog", { name: "Options" });
  await expect(dlg).toBeVisible();
  return dlg;
}
/** Supprime un élément : bouton « Supprimer » de la ligne, sinon menu « … ». */
async function removeItem(page: Page, name: string) {
  await expect(page.locator("[data-row]").filter({ hasText: name })).toBeVisible();
  const direct = page.getByRole("button", { name: `Supprimer ${name}` });
  if (await direct.isVisible()) return direct.click();
  await page.getByRole("button", { name: `Actions pour ${name}` }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Supprimer" }).click();
}
/** Aucun paragraphe de plus de deux lignes (téléphone). */
const longParagraphs = (scope: Locator) =>
  scope.locator("p, .h, .line").evaluateAll((els) =>
    els

      // [data-protect] : avertissement exigé à la création (D42-28, « Sans mot de passe, quiconque a
      // le lien peut ouvrir… »), une phrase de sécurité, pas une aide : trois lignes permises au téléphone.
      // .summary : récapitulatif exact de l'échéance des options (« … Effacé du serveur au bout de
      // 12 h, ou plus tôt si vous le supprimez. », campagne d'essais du 6 décembre, TEXTES-13).
      .filter((e) => (e as HTMLElement).offsetParent !== null && !e.closest(".sr-only, .cnote, [data-protect], .summary") && e.textContent!.trim() !== "")
      .filter((e) => {
        // Hauteur du texte seul : le bloc d'information (« i », .info-note) a des marges intérieures.
        const cs = getComputedStyle(e);
        const lh = parseFloat(cs.lineHeight) || 20;
        return e.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) > lh * 2 + 4;
      })
      .map((e) => e.textContent!.trim()),
  );

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR" });
  test.beforeEach(async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  });

  test("vide, puis 10 éléments mêlés : capacité en tête, listes compactes, archive ; bouton d'envoi toujours visible ; axe ; captures", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await page.waitForTimeout(900);
    await capture(page, "compose-empty");
    if (!isMobile) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.waitForTimeout(300);
      await capture(page, "compose-empty-1920");
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await expect(page.locator("input[type=checkbox]")).toHaveCount(0);
    // Plus de bouton « Coller » (Ctrl/Cmd + V suffit).
    await expect(page.getByRole("button", { name: "Coller" })).toHaveCount(0);

    await browse(page, [PHOTOS[0]!]);
    // Page d'envoi « /send » (D41-37) : le composeur était déjà là, le focus reste où il est.
    await expect(page.getByRole("heading", { level: 2, name: "Votre partage" })).toBeVisible();
    await browse(page, MIXED.slice(1));
    await addTextFile(page, "Le code de la porte est 4512B.\nÀ ce soir !", "Code de la porte");
    await expect(rows(page)).toHaveCount(10);

    // Capacité en tête, à côté de « Votre envoi ».
    // Le nombre d'éléments n'apparaît qu'à l'approche de la limite.
    await expect(jauge(page).locator(".ht")).toHaveText(/^[\d,]+\s(?:Ko|Mo) \/ 2\sGo$/);
    // Loin de la limite (10 sur 200) : pas de compteur d'éléments.
    await expect(page.getByRole("meter", { name: "Nombre d'éléments" })).toHaveCount(0);
    expect(await jauge(page).locator(".gh").evaluate((e) => getComputedStyle(e).fontVariantNumeric)).toContain("tabular-nums");
    expect(await page.locator(".group h3").allTextContents()).toEqual(["Photos", "Vidéos", "Documents", "Archives"]);
    // Fichier texte : son nom et « Texte · taille » seulement, jamais le contenu.
    const note = rows(page).filter({ has: page.locator('.nm[title="Code de la porte.txt"]') });
    await expect(note.locator(".kind")).toContainText("Texte");
    await expect(note).not.toContainText("4512B");
    // Archive : catégorie, laissée intacte (D41-27) : rien sur la ligne, « Fichier tel quel » dans la bulle (D41-34).
    await expect(rows(page).filter({ hasText: "archive.zip" }).locator("[data-clean]")).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "archive.zip" }).locator("[data-lock] button")).toHaveAccessibleName(/\. Fichier tel quel \(non modifié\)$/);
    // Rien n'est nettoyé à l'ajout (plus de réglage) : la photo part telle quelle,
    // sans marque sur la ligne, avec son balai ; « Tout nettoyer » en tête (pas l'ancien bouton).
    await expect(rows(page).filter({ hasText: "plage-nuit.jpg" }).locator("[data-clean]")).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "plage-nuit.jpg" }).locator("[data-lock] button")).toHaveAccessibleName(/\. Fichier tel quel \(non modifié\)$/);
    await expect(page.getByRole("button", { name: "Nettoyer tous les fichiers" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Tout nettoyer" })).toBeVisible();
    await expect(rows(page).filter({ hasText: "plage-nuit.jpg" }).getByRole("button", { name: "Nettoyer ce fichier" })).toBeVisible();
    await expect(page.locator("[data-row]").getByText(/^(Original|Nettoyé|Non nettoyé|Nettoyer)$/)).toHaveCount(0);
    // Listes compactes : aucune vignette, une icône de format par ligne,
    // type, taille, durée ; plus d'estimation par fichier ni par catégorie.
    await expect(page.locator("[data-row] img")).toHaveCount(0);
    await expect(rows(page).filter({ hasText: "plage-nuit.jpg" }).locator("svg.fi")).toHaveAttribute("data-format", "JPG");
    await expect(rows(page).filter({ hasText: "archive.zip" }).locator("svg.fi")).toHaveAttribute("data-format", "ZIP");
    await expect(rows(page).filter({ hasText: "contrat.pdf" })).toContainText(/Document PDF.*octets/);
    await expect(page.locator("[data-row], .group .meta").filter({ hasText: /env\.\s/ })).toHaveCount(0);
    // « Tout supprimer » : petite icône (corbeille) dans l'en-tête de la liste, au-dessus des tailles.
    const clear = page.getByRole("button", { name: "Tout supprimer" });
    await expect(clear.locator("svg")).toHaveCount(1);
    expect((await clear.boundingBox())!.width).toBeLessThanOrEqual(44);
    // Téléphone : au-dessus de la jauge ; ordinateur : dans la même barre, à droite de la jauge (12 décembre).
    if (isMobile) expect((await clear.boundingBox())!.y).toBeLessThan((await page.locator(".cap").boundingBox())!.y);
    else {
      await expect(page.locator("[data-outils]").getByRole("button", { name: "Tout supprimer" })).toHaveCount(1);
      expect((await clear.boundingBox())!.x).toBeGreaterThan((await jauge(page).boundingBox())!.x);
    }
    await expect(rows(page).filter({ hasText: "anniversaire-lou.webm" })).toContainText("1:12");
    // Un seul élément dans la catégorie : ni nombre ni total redits dans son en-tête.
    await expect(page.locator(".group").filter({ has: page.locator("h3", { hasText: "Archives" }) }).locator(".head .meta")).toHaveCount(0);
    expect(await horsEcran(page)).toEqual([]);

    if (isMobile) {
      await expect(page.getByRole("button", { name: /^Actions pour / })).toHaveCount(10);
      await expect(page.getByRole("button", { name: /^Supprimer / })).toHaveCount(0);
      // Téléphone : une seule action d'ajout, « + » à côté de l'envoi ; ni zone de dépôt ni rangée.
      await expect(page.locator(".dropzone")).toHaveCount(0);
      await expect(page.getByRole("group", { name: "Créer sur place" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Ajouter", exact: true })).toBeVisible();
      expect(await longParagraphs(page.locator("main"))).toEqual([]);
    } else {
      // Ordinateur : une seule présentation (ni grille ni tableau) ; « Créer sur place » sans Photo ni Vidéo.
      await expect(page.locator(".groups .grid, .groups table, .groups .tile")).toHaveCount(0);
      // Même liste d'actions que la feuille du téléphone ; la zone de dépôt tient lieu de « Fichiers ».
      // Plus de Discussion parmi les actions d'un partage (11 et 12 décembre).
      await expect(page.getByRole("group", { name: "Créer sur place" }).getByRole("button")).toHaveText(["Photo ou vidéo"]);
      await expect(page.getByRole("button", { name: /^Déposez des fichiers n'importe où sur la page/ })).toBeVisible();
      // Tout le composeur tient dans l'écran (le pied de page est dessous) ; le bouton
      // d'envoi est entièrement visible (1440 × 900 puis 1920 × 1080).
      for (const size of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(700);
        expect(await composerFits(page), `${size.width} : le composeur tient dans l'écran, pied dessous`).toBe(true);
        expect(await inViewport(send(page)), `${size.width} : bouton visible`).toBe(true);
        // Plus de résumé « 1 ouverture maximum, pendant 12 h » sur ordinateur : il redisait les réglages juste au-dessus (12 décembre).
        await expect(page.locator(".summary")).toHaveCount(0);
        for (const l of [jauge(page).locator(".ht"), page.getByRole("radiogroup", { name: "Durée" }), page.getByRole("group", { name: "Ouvertures" }), page.getByRole("switch", { name: "Autoriser le téléchargement" })])
          expect(await inViewport(l), `${size.width} : ${await l.first().evaluate((e) => e.className)}`).toBe(true);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(500);
    }
    await settle(page);
    expect(await axe(page)).toEqual([]);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(200);
    await capture(page, "compose-mixed");
    if (!isMobile) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.waitForTimeout(700);
      await capture(page, "compose-mixed-1920");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(500);
    }
    // L'appui ouvre l'écran d'envoi (détail dans send.spec.ts).
    await send(page).click();
    await expect(page.locator("#seal-title")).toBeVisible();
  });

  test("dépôt de 3 fichiers sur l'accueil fraîchement chargé → composeur ; dossier refusé avec consigne", async ({ page, shh }) => {
    await open(page, shh.origin);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      for (const n of ["a.txt", "b.txt", "c.txt"]) dt.items.add(new File([n], n, { type: "text/plain" }));
      const fire = (type: string) => document.querySelector("main")!.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
      fire("dragenter");
      fire("drop");
    });
    await expect(rows(page)).toHaveCount(3);
    await page.evaluate(() => {
      const item = { kind: "file", getAsFile: () => null, webkitGetAsEntry: () => ({ isDirectory: true, name: "Vacances" }) };
      const e = new DragEvent("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], items: [item], files: [] } });
      document.querySelector("main")!.dispatchEvent(e);
    });
    await expect(page.locator(".cnote")).toContainText("Ajoutez les fichiers eux-mêmes");
    await expect(rows(page)).toHaveCount(3);
  });

  test("types : exécutable signalé, tableur (zip) = document, archive par son contenu", async ({ page, shh }) => {
    await open(page, shh.origin);
    const buf = (n: string) => ({ name: n, mimeType: "", buffer: readFileSync(f(n)) });
    await browse(page, [buf("installer.exe"), buf("budget-2026.xlsx"), { name: "sauvegarde", mimeType: "", buffer: readFileSync(f("archive.zip")) }, { name: "vacances.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0x4d, 0x5a, 0x90, 0]) }]);
    await expect(rows(page)).toHaveCount(4);
    expect(await page.locator(".group h3").allTextContents()).toEqual(["Documents", "Archives", "Autres"]);
    const exe = rows(page).filter({ hasText: "installer.exe" });
    await expect(exe.getByText("À risque")).toBeVisible();
    // S6 : l'élément en cause est marqué en rouge.
    await expect(page.locator("[data-row].danger, [data-row] .row.danger").filter({ hasText: "installer.exe" })).toHaveCount(1);
    await expect(exe.getByText("Programme ou script : il peut agir sur l'appareil du destinataire.")).toBeVisible();
    await expect(rows(page).filter({ hasText: "vacances.jpg" }).getByText("Attention : c'est un programme, malgré son extension.")).toBeVisible();
    await expect(rows(page).filter({ hasText: "sauvegarde" }).locator("[data-clean]")).toHaveCount(0);
    await expect(exe.locator("svg.fi")).toHaveAttribute("data-format", "EXE");
    await expect(rows(page).filter({ hasText: "vacances.jpg" }).locator("svg.fi")).toHaveAttribute("data-format", "EXE");
    await expect(rows(page).filter({ hasText: "budget-2026.xlsx" }).locator("svg.fi")).toHaveAttribute("data-format", "XLS");
    await expect(page.getByRole("button", { name: "Nettoyer tous les fichiers" })).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });

  test("mot de passe : plus dans les options ; aucune saisie (D41-15)", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [f("contrat.pdf")]);
    const opts = await options(page, isMobile);
    // Généré sur l'appareil et montré sous le lien, une fois le lien créé (« Lien prêt ») :
    // ni champ, ni « Générer un autre » avant l'envoi.
    await expect(opts.getByRole("button", { name: "Générer un autre" })).toHaveCount(0);
    await expect(opts.getByRole("heading", { name: "Mot de passe", exact: true })).toHaveCount(0);
    // D41-15 : aucune saisie de mot de passe, nulle part (ordinateur et feuille du téléphone) ;
    // seul champ de texte : le nom du partage.
    await expect(opts.locator("input[type=password]")).toHaveCount(0);
    await expect(opts.locator("input[type=text], input:not([type])")).toHaveCount(1);
    await expect(opts.getByLabel("Nom du partage (facultatif)")).toBeVisible();
    expect(await page.locator("form").count()).toBe(0);
    expect(await axe(page)).toEqual([]);
    if (isMobile) await page.keyboard.press("Escape");
    await expect(send(page)).toBeEnabled();
  });

  // Un bloc compact
  // Gratuit, Plus, Pro (limites lues dans les constantes) remplace la ligne discrète ; Plus et Pro
  // ouvrent la feuille d'information, qui dit « Bientôt disponible » en tête.
  test("limites gratuites en clair : « Votre offre : Basique » dans un petit cadre, lien vers les offres", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [f("contrat.pdf")]);
    const cur = page.locator("[data-current-offer]").filter({ visible: true });
    // Offre gratuite nommée « Basique » ; ordinateur : en une ligne, « Votre offre : » caché (12 décembre).
    await expect(cur.locator(".nm")).toHaveText(/^Votre offre\u202f:\s*Basique$/);
    await expect(cur.locator(".nm .k")).toBeVisible({ visible: isMobile });
    await expect(cur.locator(".lim")).toHaveText("2\u202fGo par partage · 24\u202fh · 10\u202fouvertures");
    // Barre « Envois du jour » : seulement près de la limite (décision du propriétaire du
    // 12 décembre, CurrentOffer.svelte) ; rien d'envoyé ici. Son plafond (0,5 Go sur le serveur
    // d'essai, au plus 4 Go) est vérifié sur la page du compte (capacites.spec.ts).
    await expect(cur.locator("[data-envoi-quotas]")).toHaveCount(0);
    await expect(cur.locator("[data-cadran]")).toHaveCount(0);
    await expect(page.locator("[data-offer-strip], [data-locked], [data-paid-space]")).toHaveCount(0);
    // Empreinte SHA-256 du fichier sur sa ligne : exactement celle de node:crypto.
    const want = createHash("sha256").update(readFileSync(f("contrat.pdf"))).digest("hex");
    await expect(page.locator(`[data-sha256="${want}"]`).filter({ visible: true })).toHaveCount(1);
    // Liste non vide : /pricing s'ouvre dans un nouvel onglet (la liste resterait sinon perdue).
    await expect(cur.getByRole("link", { name: /^Voir les offres/ })).toHaveAttribute("target", "_blank");
    expect((await cur.getByRole("link", { name: /^Voir les offres/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44); // cible d'appui
    const opts = await options(page, isMobile);
    await expect(opts.getByRole("radio", { name: "12 h" })).toBeChecked();
    if (isMobile) await page.keyboard.press("Escape");
    await settle(page);
    expect(await axe(page)).toEqual([]);
  });

  test("options : 12 h et 1 ouverture par défaut, flèches, phrase à jour ; téléchargement (interrupteur), plus de coffre", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [f("plage-nuit.jpg")]);
    let opts = await options(page, isMobile);
    const ttl = opts.getByRole("radiogroup", { name: "Durée" });
    // D42-90 : 10 ouvertures au plus pour toutes les offres : « − n + » (Stepper).
    const opens = opts.getByRole("group", { name: "Ouvertures" });
    await expect(ttl.getByRole("radio", { name: "12 h" })).toBeChecked();
    await expect(opens.locator(".value")).toHaveText("1");
    await expect(opens.getByRole("button", { name: "Diminuer" })).toHaveAttribute("aria-disabled", "true");
    // Résumé : feuille du téléphone seulement (ordinateur : il redisait les réglages juste au-dessus, 12 décembre).
    const summary = opts.locator(".summary");
    const resume = async (re: RegExp) => (isMobile ? expect(summary).toHaveText(re) : expect(summary).toHaveCount(0));
    await resume(/^1\souverture maximum, pendant 12\sh\.$/u);
    await ttl.getByRole("radio", { name: "12 h" }).focus();
    await page.keyboard.press("ArrowRight");
    await opens.getByRole("button", { name: "Augmenter" }).click();
    await opens.getByRole("button", { name: "Augmenter" }).click();
    await expect(ttl.getByRole("radio", { name: "24 h" })).toBeChecked();
    await resume(/^3\souvertures maximum, pendant 24\sh\.$/u);
    for (let k = 0; k < 7; k++) await opens.getByRole("button", { name: "Augmenter" }).click();
    await expect(opens.locator(".value")).toHaveText("10");
    await expect(opens.getByRole("button", { name: "Augmenter" })).toHaveAttribute("aria-disabled", "true");
    for (let k = 0; k < 7; k++) await opens.getByRole("button", { name: "Diminuer" }).click();
    await expect(opens.locator(".value")).toHaveText("3");
    await resume(/^3\souvertures maximum, pendant 24\sh\.$/u);
    const mdp = opts.getByRole("switch", { name: "Protéger par un mot de passe" });
    await mdp.click();
    await expect(mdp).toHaveAttribute("aria-checked", "true");
    await resume(/^3\souvertures maximum, pendant 24\sh, avec un mot de passe\.$/u);
    await mdp.click();
    await expect(mdp).toHaveAttribute("aria-checked", "false");
    if (isMobile) await expect(page.locator(".kinds")).toHaveText("Photo, vidéo ou fichiers");
    const dl = opts.getByRole("switch", { name: "Autoriser le téléchargement" });
    await expect(dl).toHaveAttribute("aria-checked", "true");
    await expect(dl).toHaveAccessibleDescription("Sans téléchargement, une capture d'écran reste possible.");
    const vault = opts.getByRole("switch", { name: /^Garder une copie chiffrée dans l'app du destinataire/ });
    await expect(vault).toHaveCount(0);
    await dl.click();
    await expect(dl).toHaveAttribute("aria-checked", "false");
    await expect(vault).toHaveCount(0);
    if (isMobile) await page.keyboard.press("Escape");

    // Sans téléchargement, une archive ne pourra pas être ouverte.
    await browse(page, [f("archive.zip")]);
    await expect(rows(page).filter({ hasText: "archive.zip" }).getByText("Ne pourra pas être ouvert sans téléchargement")).toBeVisible();
    opts = await options(page, isMobile);
    await expect(opts.getByText("1 élément ne pourra pas être ouvert sans téléchargement.")).toBeVisible();
    await opts.locator(".warn").scrollIntoViewIfNeeded();
    await capture(page, "compose-no-download");
    await opts.locator(".warn").getByRole("button", { name: "Autoriser le téléchargement" }).click();
    await expect(opts.getByRole("switch", { name: "Autoriser le téléchargement" })).toHaveAttribute("aria-checked", "true");
    if (isMobile) await page.keyboard.press("Escape");
    await expect(page.getByText("Ne pourra pas être ouvert sans téléchargement")).toHaveCount(0);
  });

  test("retrait et Annuler ; Tout supprimer laisse la page d'envoi vide (D41-37), Annuler remet la liste", async ({ page, shh }) => {
    await open(page, shh.origin);
    await browse(page, [...PHOTOS.slice(0, 2), f("contrat.pdf")]);
    await removeItem(page, "plage-nuit.jpg");
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole("group", { name: "Supprimé\u202f: plage-nuit.jpg" }).getByRole("button", { name: "Annuler" }).click();
    await expect(rows(page)).toHaveCount(3);
    await removeItem(page, "contrat.pdf");
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole("group", { name: "Supprimé\u202f: contrat.pdf" }).getByRole("button", { name: "Annuler" }).click();
    await expect(rows(page)).toHaveCount(3);
    await clearAll(page);
    await expect(page.locator(".dropzone.empty")).toBeVisible(); // page d'envoi vide (D41-37)
    await page.getByRole("button", { name: "Annuler" }).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test("retrait au clavier : le focus va sur un bouton non destructif de la ligne suivante ; un second Entrée ne supprime rien", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [...PHOTOS.slice(0, 2), f("contrat.pdf")]);
    if (isMobile) {
      await removeItem(page, "plage-nuit.jpg");
    } else {
      await page.getByRole("button", { name: "Supprimer plage-nuit.jpg" }).focus();
      await page.keyboard.press("Enter");
    }
    await expect(rows(page)).toHaveCount(2);
    const focused = () =>
      page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return { inRow: !!a?.closest("[data-row]"), remove: !!a?.closest("[data-remove]"), label: a?.getAttribute("aria-label") ?? a?.textContent ?? "" };
      });
    await expect.poll(async () => (await focused()).inRow).toBe(true);
    const f0 = await focused();
    expect(f0.remove, f0.label).toBe(false);
    expect(f0.label).not.toMatch(/^Supprimer/);
    if (!isMobile) {
      await page.keyboard.press("Enter"); // réflexe : double frappe
      await page.keyboard.press("Escape");
      await expect(rows(page)).toHaveCount(2);
    }
  });

  test("ordinateur : lignes (Alt + ↓, renommer en place), fichiers texte (glisser, Alt + ↓) ; doublon ; nom long", async ({ page, shh, isMobile }) => {
    test.skip(isMobile, "ordinateur : lignes avec poignée et boutons");
    await open(page, shh.origin);
    await browse(page, PHOTOS.slice(0, 2));
    const grip = page.getByRole("button", { name: "Déplacer plage-nuit.jpg" });
    await grip.focus();
    await page.keyboard.press("Alt+ArrowDown");
    expect(await names(page)).toEqual(["toits-belleville.jpg", "plage-nuit.jpg"]);
    await expect(page.getByRole("status").filter({ hasText: "plage-nuit.jpg : position 2 sur 2 dans Photos." })).toHaveCount(1);
    await expect(grip).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    expect(await names(page)).toEqual(["plage-nuit.jpg", "toits-belleville.jpg"]);
    await page.getByRole("button", { name: "Renommer plage-nuit.jpg" }).click();
    await page.getByLabel("Nouveau nom de plage-nuit.jpg").fill("Plage");
    await page.keyboard.press("Enter");
    expect(await names(page)).toContain("Plage.jpg");

    // Fichiers texte (plus de Note dans les partages, 13 décembre) : glisser à la souris, Alt + ↓.
    await addTextFile(page, "un", "A");
    await addTextFile(page, "deux", "B");
    const b = (await page.getByRole("button", { name: "Déplacer B.txt" }).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y - 40, { steps: 8 });
    await page.mouse.move(b.x + b.width / 2, b.y - 70, { steps: 4 });
    await page.mouse.up();
    expect((await names(page)).slice(2, 4)).toEqual(["B.txt", "A.txt"]);
    await page.getByRole("button", { name: "Déplacer B.txt" }).focus();
    await page.keyboard.press("Alt+ArrowDown");
    expect((await names(page)).slice(2, 4)).toEqual(["A.txt", "B.txt"]);

    // Renommer en place : caractère interdit refusé, puis accepté ; doublon.
    await browse(page, [f("contrat.pdf")]);
    await page.getByRole("button", { name: "Renommer contrat.pdf" }).click();
    const field = page.getByLabel("Nouveau nom de contrat.pdf");
    await field.fill("a/b");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Caractère non permis" })).toBeVisible();
    await field.fill("Contrat signé");
    await page.keyboard.press("Enter");
    expect(await names(page)).toContain("Contrat signé.pdf");
    await browse(page, [f("toits-belleville.jpg")]);
    await expect(page.getByText("En double ?")).toHaveCount(2);

    // Nom long : coupé avec des points de suspension, l'extension reste lisible.
    await browse(page, [{ name: "photo-de-vacances-ete-2026-bretagne-au-bord-de-la-mer-avec-toute-la-famille.jpg", mimeType: "image/jpeg", buffer: readFileSync(f("plage-nuit.jpg")) }]);
    const long = rows(page).filter({ hasText: "photo-de-vacances" });
    await expect(long.locator(".e")).toHaveText(/\S\.jpg$/); // ellipse au milieu : la fin du nom et l'extension restent
    expect(await long.locator(".b").evaluate((e) => getComputedStyle(e).textOverflow)).toBe("ellipsis");
  });

  test("téléphone : menu « … » (Aperçu, Renommer, Supprimer ; ni Monter ni Descendre) ; feuille Options : focus piégé, Échap rend le focus", async ({ page, shh, isMobile }) => {
    test.skip(!isMobile, "téléphone : app");
    await open(page, shh.origin);
    await browse(page, PHOTOS.slice(0, 2));
    await page.getByRole("button", { name: "Actions pour plage-nuit.jpg" }).click();
    const menu = page.getByRole("dialog", { name: "plage-nuit.jpg" });
    // « Nettoyer » : le fichier part tel quel par défaut, il peut être nettoyé d'ici (même
    // confirmation que le balai de la ligne).
    await expect(menu.locator(".mi")).toHaveText(["Aperçu", "Renommer", "Nettoyer", "Supprimer"]);
    await settle(page);
    await capture(page, "compose-item-menu");
    await menu.getByRole("button", { name: "Renommer" }).click();
    await menu.getByLabel("Nouveau nom de plage-nuit.jpg").fill("Plage");
    await page.keyboard.press("Enter");
    await expect(menu).toBeHidden();
    expect(await names(page)).toEqual(["Plage.jpg", "toits-belleville.jpg"]);
    const ob = page.getByRole("button", { name: /^Options · / });
    await ob.click();
    const dlg = page.getByRole("dialog", { name: "Options" });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog[open]") || document.activeElement === document.body)).toBe(true);
    }
    expect(await longParagraphs(dlg)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dlg).toBeHidden();
    await expect(ob).toBeFocused();
    await ob.click();
    await settle(page);
    expect(await axe(page)).toEqual([]);
    await capture(page, "compose-options-sheet");
  });

  test("limites : 200 fichiers minuscules puis un 201ᵉ → message, sans « Plus » (D41-17)", async ({ page, shh }) => {
    await open(page, shh.origin);
    const note = (i: number) => ({ name: `n${i + 1}.txt`, mimeType: "text/plain", buffer: Buffer.from(`n${i}`) });
    await browse(page, Array.from({ length: 200 }, (_, i) => note(i)));
    await expect(rows(page)).toHaveCount(200);
    await expect(page.getByRole("meter", { name: "Nombre d'éléments" })).toHaveAttribute("aria-valuenow", "200");
    await expect(jauge(page).locator(".ht")).toHaveText(/^200\s\/\s200\séléments · /);
    await expect(page.locator(".cnote")).toHaveCount(0);
    await expect(send(page)).toBeEnabled();
    await browse(page, [note(200)], false);
    await expect(rows(page)).toHaveCount(200);
    await expect(page.locator(".cnote")).toContainText("1 élément n'a pas été ajouté : 200 maximum.");
    await expect(page.locator(".cnote")).toContainText("n201.txt");
    await expect(page.locator(".cnote [data-upsell]")).toHaveCount(0); // le nombre n'est pas vendu
    await capture(page, "compose-limit-count");
  });

  test("limites : 2 Go exactement accepté ; plus de 2 Go → capacité en danger, envoi bloqué", async ({ page, shh, browserName }) => {
    test.skip(browserName !== "chromium", "fichier creux de 2 Go : Chromium (chemin local)");
    test.setTimeout(120_000);
    await open(page, shh.origin);
    const dir = mkdtempSync(join(tmpdir(), "shh-2go-"));
    try {
      // Fichiers creux (aucun octet écrit sur le disque) : 2 Gio exactement, puis 2 Gio + 1 octet.
      const exact = join(dir, "film-2go.bin");
      const fe = openSync(exact, "w");
      ftruncateSync(fe, 2147483648);
      closeSync(fe);
      await browse(page, [exact]);
      await expect(rows(page)).toHaveCount(1);
      await expect(page.getByRole("alert").filter({ hasText: /^Trop gros/ })).toHaveCount(0);
      await expect(page.locator("#send-reason")).toHaveCount(0);
      await clearAll(page);
      await expect(page.locator(".dropzone.empty")).toBeVisible(); // page d'envoi vide (D41-37)
      const p = join(dir, "film-2go-plus-1.bin");
      const fd = openSync(p, "w");
      ftruncateSync(fd, 2147483648 + 1);
      closeSync(fd);
      await browse(page, [p]);
      await expect(rows(page)).toHaveCount(1);
      await expect(page.getByRole("alert").filter({ hasText: /^Trop gros\s:\s[\d,]+\s(?:octets?|Ko) de trop \(limite\s:\s2\sGo\)\.$/ }).first()).toBeVisible();
      // Couleur « danger » du thème de l'appareil (UI §28) : #B8322A en clair, #FF8A80 en sombre.
      const fond = () => jauge(page).locator(".fill").evaluate((e) => getComputedStyle(e).backgroundColor);
      await page.emulateMedia({ colorScheme: "light" });
      await expect.poll(fond).toBe("rgb(184, 50, 42)");
      await page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(fond).toBe("rgb(255, 138, 128)"); // après la transition de couleur
      await expect(send(page)).toBeDisabled();
      await expect(page.locator("#send-reason")).toHaveText("Le total dépasse 2 Go. Supprimez des éléments.");
      // Plus de ligne « Avec Plus » en doublon : le bloc des offres de l'en-tête suffit.
      await expect(page.locator(".top [data-upsell]")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.waitForTimeout(6500);
      await capture(page, "compose-limit-size");
      await expect(page.locator("[data-current-offer]").filter({ visible: true })).toContainText("Basique");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Plus de Note dans les partages (13 décembre) : l'éditeur de note (titre, compteur, Modifier, et
  // le test « note sur machine lente ») n'a plus de geste qui l'ouvre ; le texte collé devient un fichier.
  test("Ctrl + V de texte hors champ ajoute « Texte collé 1.txt » ; image collée", async ({ page, shh }) => {
    await open(page, shh.origin);
    await browse(page, [f("contrat.pdf")]);
    await expect(rows(page)).toHaveCount(1);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      const dt = new DataTransfer();
      dt.setData("text/plain", "collé");
      dt.setData("text/html", "<b>collé</b>");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(rows(page)).toHaveCount(2);
    const pasted = rows(page).filter({ has: page.locator('.nm[title="Texte collé 1.txt"]') });
    await expect(pasted).toHaveCount(1);
    await pasted.getByRole("button", { name: "Aperçu de Texte collé 1.txt" }).click();
    await expect(page.getByRole("dialog").locator("pre")).toHaveText("collé");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Nouveau texte" })).toHaveCount(0);

    const png = [...readFileSync(f("schema.png"))];
    await page.evaluate((bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "image.png", { type: "image/png" }));
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, png);
    await expect(page.locator("[data-row] .nm", { hasText: "Image collée 1.png" })).toHaveCount(1);
  });

  test("2 fichiers texte, 3 photos, 1 vidéo, 2 documents, 1 archive : le composeur tient dans l'écran ; catégories visibles à 1920, atteignables dans la liste à 1440 ; captures", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [...PHOTOS.slice(0, 3), f("anniversaire-lou.webm"), f("contrat.pdf"), f("budget-2026.xlsx"), f("archive.zip")]);
    await expect(rows(page)).toHaveCount(7);
    await addTextFile(page, "Le code de la porte est 4512B.", "Code de la porte");
    await addTextFile(page, "Pain, lait, café.", "Courses");
    await expect(rows(page)).toHaveCount(9);
    await settle(page);
    if (!isMobile) {
      for (const size of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(700);
        expect(await composerFits(page), `${size.width} : le composeur tient dans l'écran, pied dessous`).toBe(true);
        expect(await inViewport(send(page))).toBe(true);
        // Chaque catégorie présente a son titre visible, dans l'écran et dans la zone de la liste.
        const heads = await page.locator(".group h3").evaluateAll((hs) => {
          const box = document.querySelector(".lc-scroll")!.getBoundingClientRect();
          return hs.map((h) => {
            const r = h.getBoundingClientRect();
            return { t: h.textContent, ok: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.bottom <= innerHeight };
          });
        });
        await capture(page, `compose-mix9-${size.width}`);
        expect(heads.map((h) => h.t)).toEqual(["Photos", "Vidéos", "Documents", "Archives"]);
        // Listes compactes : la liste défile en elle-même, jamais la page.
        // L'empreinte SHA-256 a sa propre ligne : à 1920 × 1080 aussi, neuf
        // éléments dépassent la zone ; chaque catégorie y reste atteignable.
        for (const cat of ["Photos", "Archives"]) {
          await page.locator(".group h3", { hasText: cat }).scrollIntoViewIfNeeded();
          // La liste a défilé en elle-même ; la page, non (le pied de page reste dessous).
          expect(await page.evaluate(() => scrollY)).toBe(0);
          await expect(page.locator(".group h3", { hasText: cat })).toBeInViewport();
        }
      }
    } else await capture(page, "compose-mix9");
    expect(await axe(page)).toEqual([]);
  });

  test("ajout : feuille « Ajouter » en deux lignes (téléphone), rangée sobre sans doublon (ordinateur) ; plus de « Conversation » ici (onglet Discussion)", async ({ page, shh, isMobile }) => {
    await open(page, shh.origin);
    await browse(page, [f("contrat.pdf")]);
    await expect(page.getByRole("button", { name: /^Conversation/ })).toHaveCount(0);
    if (isMobile) {
      await page.getByRole("button", { name: "Ajouter", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Ajouter" });
      const labels = await sheet.locator("[data-add] .lb").allTextContents();
      // Plus de Note ni de Vocal dans les partages (13 décembre) ; plus de Salon ici (11 décembre).
      expect(labels).toEqual(["Fichiers", "Photo ou vidéo"]);
      await expect(sheet.locator("[data-add=voice], [data-add=note], [data-add=room]")).toHaveCount(0);
      for (const b of await sheet.locator("[data-add]").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(56);
      await capture(page, "add-sheet");
      // « Fichiers » : tout type, plusieurs.
      const chooser = page.waitForEvent("filechooser");
      await sheet.getByRole("button", { name: /^Fichiers/ }).click();
      const fc = await chooser;
      expect(await fc.element().getAttribute("accept")).toBeNull();
      expect(fc.isMultiple()).toBe(true);
    } else {
      await expect(page.getByRole("button", { name: "Ajouter", exact: true })).toHaveCount(0);
      await expect(page.locator(".dropzone")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Commencer/ })).toHaveCount(0);
    }
  });

  test("320 px : nom de 200 caractères et nom arabe, aucun débordement", async ({ page, shh }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page, shh.origin);
    await browse(page, [
      { name: "x".repeat(196) + ".pdf", mimeType: "application/pdf", buffer: Buffer.from("a") },
      { name: "تقرير الاجتماع السنوي للجمعية العامة.pdf", mimeType: "application/pdf", buffer: Buffer.from("b") },
    ]);
    await expect(rows(page)).toHaveCount(2);
    expect(await horsEcran(page)).toEqual([]);
    await expect(rows(page).first().locator(".e")).toHaveText(/^x+\.pdf$/);
  });
});

test.describe("en-US", () => {
  test.use({ locale: "en-US" });

  test("composer in English ; capture", async ({ page, shh, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
    // Page d'envoi en anglais : « /en/send » ; puis « Add » (téléphone) ou la zone de dépôt.
    await page.goto(shh.origin + "/en/send");
    await expect(page).toHaveURL(/\/send$/);
    const chooser = page.waitForEvent("filechooser");
    if (isMobile) {
      await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).first().click();
      await page.getByRole("dialog", { name: "Add" }).getByRole("button", { name: /^Files/ }).click();
    } else await page.locator(".dropzone.empty").click();
    await (await chooser).setFiles(MIXED.slice(0, 8));
    await expect(page.getByRole("heading", { level: 2, name: "Your share" })).toBeVisible();
    await expect(jauge(page).locator(".ht")).toHaveText(/^[\d,]+\s(?:KB|MB) \/ 2\sGB$/);
    if (isMobile) await expect(page.getByRole("button", { name: /^Options · 12h · 1\sopen · download allowed$/ })).toBeVisible();
    else {
      await expect(page.locator(".summary")).toHaveCount(0); // ordinateur : plus de résumé (12 décembre)
      await expect(page.getByRole("radiogroup", { name: "Duration" }).getByRole("radio", { name: "12h" })).toBeChecked();
    }
    expect(await axe(page)).toEqual([]);
    await capture(page, "compose-filled-en");
  });
});
