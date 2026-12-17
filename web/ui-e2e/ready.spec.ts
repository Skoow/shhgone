// « Lien prêt » (UI §9.5) sur le vrai serveur : deux cartes pour deux secrets (M18), copie qui
// lit l'état, partage natif sans mot de passe, QR du lien seul, dictée locale, garde de sortie
// tant que le lien et le mot de passe ne sont pas copiés (coches), « Nouveau partage » discret,
// menus du site par la même garde, Supprimer. Captures fr-FR à 1440 × 900 et 390 × 844.
import type { BrowserContext, Page } from "@playwright/test";
import { NotFoundError, fetchMeta } from "../src/index";
import { qrPath } from "../src/qr/qr";
import { axe, capture, expect, grantClipboard, readClipboard, test } from "./fixtures";
import { addText, armed, readyHeading, sendButton, protectOn } from "./send-helpers";

const LINK_RE = /^http:\/\/127\.0\.0\.1:\d+\/s#[A-Za-z0-9_-]{43}$/;

async function toReady(page: Page, context: BrowserContext, origin: string, text = "Le code de la porte est 4471.") {
  await grantClipboard(context, origin);
  await page.goto(origin + "/send");
  await addText(page, text);
  await protectOn(page); // D42-28 : mot de passe désactivé par défaut
  await sendButton(page).click();
  await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
  // La gestion est gardée dans Partages (IndexedDB, chiffrement) peu après l'affichage : tant
  // que ce n'est pas fait, la garde de sortie l'attend encore. Attendre cet état (et non un délai) :
  // sous charge (série complète, téléphone), un test qui copiait tout puis vérifiait la garde
  // tombait avant la fin de l'écriture.
  await expect(page.locator("[data-kept]")).toBeAttached({ timeout: 30_000 });
}
const clip = (page: Page) => readClipboard(page);
const newShare = (page: Page) => page.locator(".ready .done").getByRole("button", { name: "Nouveau partage", exact: true });
/** Captures demandées (PC, téléphone) : test-results/captures/<nom>-{d1440,m}.png. */
const shot = async (page: Page, name: string, isMobile: boolean) => (await page.evaluate(() => window.scrollTo(0, 0)), await page.screenshot({ path: `test-results/captures/${name}-${isMobile ? "m" : "d1440"}.png`, fullPage: isMobile }));
const linkCard = (page: Page) => page.getByRole("group", { name: "Lien", exact: true });
const pwCard = (page: Page) => page.getByRole("group", { name: "Mot de passe", exact: true });
/** Valeur complète d'un CopyField (texte pour lecteur d'écran). */
/** Valeur lue par le lecteur d'écran ; le mot de passe est d'abord affiché (masqué à l'arrivée). */
const valueOf = async (page: Page, card: ReturnType<typeof linkCard>) => {
  const eye = card.locator("[data-reveal]");
  if ((await eye.count()) > 0 && (await eye.getAttribute("aria-pressed")) !== "true") await eye.click();
  return (await card.locator(".sr-only").first().textContent()) ?? "";
};


/**
 * Stockage du navigateur (D42-73) : rien dans localStorage ; dans sessionStorage, seulement la
 * liste « Partages » de cet onglet (clés « shhdrop-partages: »), chiffrée : ni le lien ni le mot de
 * passe n'y paraissent en clair.
 */
async function stockageOnglet(page: import("@playwright/test").Page, ...secrets: string[]): Promise<void> {
  const st = await page.evaluate(() => ({ local: localStorage.length, cles: Object.keys(sessionStorage), tout: Object.values(sessionStorage).join("\n") }));
  expect(st.local).toBe(0);
  for (const k of st.cles) expect(k.startsWith("shhdrop-partages:")).toBe(true);
  for (const x of secrets) expect(st.tout).not.toContain(x);
}

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

  test("deux cartes, copie depuis l'état, coches, Partager (app, copie, QR du lien seul, 4 décembre), Nouveau partage", async ({ page, shh, context, isMobile }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      (window as unknown as { __shared: unknown[] }).__shared = shared;
      Object.defineProperty(navigator, "share", { value: async (d: unknown) => void shared.push(d), configurable: true });
    });
    await toReady(page, context, shh.origin);
    await expect(readyHeading(page)).toBeFocused();

    // Ordre du DOM : l'échéance dans l'en-tête, à côté de « Lien prêt » (11 décembre), puis un seul
    // cadre (lien, mot de passe) → Supprimer → Nouveau partage ; plus de « Gérer ce partage ».
    const order = await page.evaluate(() => {
      const els = [...document.querySelectorAll(".ready [data-ready-card] [role=group][aria-label], .ready [data-ready-facts], .ready .danger-zone, .ready .done")];
      return els.map((e) => e.getAttribute("aria-label") ?? e.className.split(" ").find((c) => c && !c.startsWith("svelte-")));
    });
    expect(order).toEqual(["fin", "Lien", "Mot de passe", "danger-zone", "done"]);
    await expect(page.getByText("Gérer ce partage")).toHaveCount(0);
    await expect(page.locator(".ready p.never")).toHaveCount(0);
    // Aucune action principale en bas : « Nouveau partage » discret (fantôme), Supprimer aussi.
    await expect(newShare(page)).toHaveClass(/\bghost\b/);
    await expect(page.locator(".ready .done .btn.primary")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Supprimer ce partage" })).not.toHaveClass(/\bprimary\b/);
    // Plus de phrase au-dessus des boutons ; « Copier le lien », « Copier le mot de passe », puis
    // « Partager » (campagne d'essais, n° 19 : plus de copie groupée).
    await expect(page.locator("[data-ready-works]")).toHaveCount(0);
    await expect(page.locator(".send .btn")).toHaveText([/Copier le lien/, /Copier le mot de passe/, /Partager/]);
    await expect(page.getByRole("button", { name: "Copier le lien et le mot de passe" })).toHaveCount(0);
    // Rien de copié : aucune coche, avertissement à la fermeture armé.
    await expect(page.locator("[data-ready-copied]")).toHaveCount(0);
    expect(await armed(page)).toBe(true);
    // Mot de passe masqué à l'arrivée (28 novembre, soir) ; l'œil l'affiche ; « Copier » donne la vraie valeur, même masquée.
    await expect(pwCard(page).locator("[data-masked]")).toHaveCount(1);
    await expect(pwCard(page).locator("[data-reveal]")).toHaveAttribute("aria-pressed", "false");
    // Ligne de fin (12 décembre) : « Actif encore 12 h · jusqu'au 6 nov. à 9 h 45 ».
    await expect(page.locator("[data-ready-left]")).toHaveText(/^Actif encore \d+\s(h|min)\s·\sjusqu\u2019au\s\d{1,2}\s\S+\sà\s\d{1,2}\sh\s\d\d$/u);
    // D42-30 : gardé d'office dans « Partages » ; plus de lien de gestion affiché ni d'interrupteur.
    await expect(page.getByRole("switch", { name: "Garder dans mon historique" })).toHaveCount(0);
    await expect(page.locator("[data-manage]")).toHaveCount(0);
    // Campagne d'essais, n° 20.
    // Retour à la ligne après « Partages » (<br>, 12 décembre) : texte tel qu'affiché.
  await expect.poll(async () => (await page.locator("[data-kept]").innerText()).replace(/\s+/g, " ")).toContain("Retrouvez le lien dans Partages tant que le partage est actif.");
    await expect(page.locator("[data-kept] a[data-shares-link]")).toHaveAttribute("href", "/shares");
    // Sans compte : liste propre à l'onglet (campagne d'essais, n° 18) ; lien de suppression à part.
    await expect(page.locator("[data-deletion-warn]")).toContainText("sans compte, la liste s'efface avec l'onglet");
    // Le rappel « par un autre moyen » revient sous les boutons (campagne d'essais, n° 19).
    await expect(page.locator("[data-ready-advice]")).toContainText("Envoyez le mot de passe par un autre moyen que le lien");

    const link = await valueOf(page, linkCard(page));
    const password = await valueOf(page, pwCard(page));
    // Remasqué : la copie qui suit se fait masquée.
    await pwCard(page).locator("[data-reveal]").click();
    await expect(pwCard(page).locator("[data-masked]")).toBeVisible();
    expect(link).toMatch(LINK_RE);
    expect(password.length).toBeGreaterThanOrEqual(8);
    expect(await linkCard(page).innerText()).not.toContain(password);

    // Copier lit l'état, jamais le DOM.
    // Plus de bouton « Copier » dans les cartes (12 décembre) : ceux sous les valeurs.
    await page.evaluate(() => document.querySelectorAll(".cf .val").forEach((e) => (e.textContent = "x")));
    await page.locator(".send").getByRole("button", { name: "Copier le lien", exact: true }).click();
    expect(await clip(page)).toBe(link);
    // Le lien seul : sa coche ; toujours l'avertissement (le mot de passe manque).
    await expect(linkCard(page).locator("[data-ready-copied]")).toBeVisible();
    await expect(pwCard(page).locator("[data-ready-copied]")).toHaveCount(0);
    expect(await armed(page)).toBe(true);
    await page.locator(".send").getByRole("button", { name: "Copier le mot de passe", exact: true }).click();
    expect(await clip(page)).toBe(password);
    // Les deux : deux coches, plus d'avertissement.
    await expect(pwCard(page).locator("[data-ready-copied]")).toBeVisible();
    expect(await armed(page)).toBe(false);

    // Deux boutons séparés (campagne d'essais, n° 19) : jamais le lien et le mot de passe ensemble.
    await page.locator(".send").getByRole("button", { name: "Copier le mot de passe", exact: true }).click();
    expect(await clip(page)).toBe(password);
    await page.locator(".send").getByRole("button", { name: "Copier le lien", exact: true }).click();
    expect(await clip(page)).toBe(link);
    // Partager : feuille à trois choix ; « Envoyer vers une app » → { text } : le lien seul.
    await page.locator("main").getByRole("button", { name: "Partager", exact: true }).click(); // « Partager » de la barre du haut : un menu, hors de <main>
    const sheet = page.getByRole("dialog", { name: "Partager le lien" });
    await sheet.getByRole("button", { name: "Envoyer vers une app" }).click();
    expect(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared)).toEqual([{ text: link }]);
    // QR : le lien seul, jamais le mot de passe (point 17, 4 décembre) ; le texte au-dessus ne
    // porte que le lien (décision du propriétaire du 6 décembre, campagne d'essais : le lien et
    // le mot de passe se donnent toujours séparément).
    await sheet.getByRole("button", { name: "Afficher le QR code" }).click();
    const qr = sheet.getByRole("img", { name: "QR code du lien" });
    await expect(qr).toBeVisible();
    expect(await qr.locator("path.ink").getAttribute("d")).toBe(qrPath(link).d);
    await expect(sheet.locator("[data-qr-textes] dd")).toHaveText([link]);
    await expect(sheet.getByText(password, { exact: true })).toHaveCount(0);
    await expect(sheet.getByText("Le QR code ne contient que le lien. Le mot de passe se donne à part.")).toBeVisible();
    await sheet.getByRole("button", { name: "Copier le lien", exact: true }).click();
    await expect(page.locator("input[type=email]")).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
    await capture(page, "ready-qr");
    await page.keyboard.press("Escape");

    // Aucun « Vider le presse-papier » (clipboard-read=() : rien à vérifier) ; la copie reste.
    await expect(page.getByRole("button", { name: "Vider le presse-papier" })).toHaveCount(0);
    expect(await clip(page)).toBe(link);

    // Tout est copié : « Nouveau partage » part sans confirmation ; composeur vide, plus aucun secret à l'écran.
    expect(await armed(page)).toBe(false);
    await newShare(page).click();
    // Composeur vide (page /send, D41-37) : « Ajouter » sur téléphone, zone de dépôt sur ordinateur.
    await expect(page.getByRole("button", { name: /^(Commencer|Ou créer sur place|Ajouter)/ }).or(page.locator(".dropzone")).filter({ visible: true }).first()).toBeVisible();
    await expect(page.locator("[data-row]")).toHaveCount(0);
    const body = await page.evaluate(() => document.body.innerText);
    expect(body).not.toContain(link);
    expect(body).not.toContain(password);
    expect(await armed(page)).toBe(false);
    await stockageOnglet(page, link, password);
  });

  test("rien de copié : « Nouveau partage » demande confirmation (texte clair) ; Continuer → composeur vide", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    await toReady(page, context, shh.origin);
    expect(await armed(page)).toBe(true);
    await newShare(page).click();
    // Campagne d'essais, n° 20 : le lien se retrouve dans Partages, seul le mot de passe est perdu.
    await expect(page.getByText("Vous n'avez pas encore copié le lien et le mot de passe. Le mot de passe ne pourra plus être affiché\u202f; le lien, retrouvez-le dans Partages tant que le partage est actif. Continuer\u202f?")).toBeVisible();
    await page.getByRole("button", { name: "Annuler" }).filter({ visible: true }).click();
    await expect(readyHeading(page)).toBeVisible();
    await newShare(page).click();
    await page.getByRole("group").getByRole("button", { name: "Continuer", exact: true }).filter({ visible: true }).click();
    await expect(readyHeading(page)).toHaveCount(0);
    expect(await armed(page)).toBe(false);
  });

  test("menus du site (routeur) : rien de copié → une confirmation, refus → on reste, accord → on part ; tout copié → rien demandé, Retour non plus", async ({ page, shh, context, isMobile }) => {
    test.setTimeout(150_000);
    const dialogs: string[] = [];
    let answer = false;
    page.on("dialog", (d) => {
      dialogs.push(`${d.type()}:${d.message()}`);
      void (answer ? d.accept() : d.dismiss());
    });
    /** Logo de l'en-tête (« Shhgone, accueil ») : un lien du site, par le routeur. */
    const home = () => page.locator("header.top a.logo").click();

    await toReady(page, context, shh.origin);
    await expect(page.locator("header.top a.logo")).not.toHaveAttribute("aria-disabled", "true");
    await shot(page, "ready2-arrivee", isMobile);
    await home();
    await expect.poll(() => dialogs.length).toBe(1);
    expect(dialogs[0]).toMatch(/^confirm:Quitter cette page/);
    await expect(readyHeading(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/send");
    // Accord : on part (une seule question, pas de seconde alerte « beforeunload »).
    answer = true;
    await home();
    await expect(readyHeading(page)).toHaveCount(0);
    await expect(page).toHaveURL(/^[^?#]*:\/\/[^/]+\/$/); // la navigation suit la fin de l'écran
    expect(dialogs).toHaveLength(2);

    // Page d'information (autre fichier HTML, chargement complet) : une seule question aussi.
    // Plus de pied sur la page d'envoi (12 décembre) : « Offres » de l'en-tête (téléphone : menu ☰).
    await toReady(page, context, shh.origin);
    if (isMobile) await page.locator("[data-menu-button]").click();
    await page.locator(isMobile ? "[data-menu]" : "header.top").getByRole("link", { name: "Offres", exact: true }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    expect(dialogs).toHaveLength(3);
    expect(dialogs[2]).toMatch(/^confirm:/);

    // Tout copié : coches, aucune question par les menus ni par le Retour ensuite.
    answer = false;
    await toReady(page, context, shh.origin);
    await page.locator(".send").getByRole("button", { name: "Copier le lien", exact: true }).click();
    await page.locator(".send").getByRole("button", { name: "Copier le mot de passe", exact: true }).click();
    await expect(page.locator("[data-ready-copied]")).toHaveCount(2);
    expect(await armed(page)).toBe(false);
    await page.waitForTimeout(400);
    await shot(page, "ready2-copie", isMobile);
    await home();
    await expect(readyHeading(page)).toHaveCount(0);
    await expect(page).toHaveURL(/^[^?#]*:\/\/[^/]+\/$/); // la navigation suit la fin de l'écran
    await page.goBack();
    await page.waitForTimeout(300);
    expect(dialogs).toHaveLength(3);
  });

  test("Supprimer ce partage : confirmation, « Partage supprimé », plus rien sur le serveur", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    await toReady(page, context, shh.origin);
    const link = await valueOf(page, linkCard(page));
    await capture(page, "ready");
    await page.getByRole("button", { name: "Supprimer ce partage" }).click();
    await expect(page.getByText("Supprimer ce partage pour tout le monde ? Le lien ne mènera plus à rien.")).toBeVisible();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    const title = page.getByRole("heading", { name: "Partage supprimé" });
    await expect(title).toBeVisible();
    await expect(title).toBeFocused();
    await expect(page.getByText("Il a été effacé du serveur : le lien ne mène plus à rien.", { exact: false })).toBeVisible();
    await expect.poll(async () => fetchMeta(link, shh.origin).then(() => "vivant", (e) => (e instanceof NotFoundError ? "supprimé" : String(e)))).toBe("supprimé");
    expect(await page.evaluate(() => document.body.innerText)).not.toContain(link);
    await page.waitForTimeout(2600); // gomme du logo
    await capture(page, "ready-deleted");
    await page.getByRole("button", { name: "Nouveau partage" }).click();
    // Composeur vide (page /send, D41-37) : « Ajouter » sur téléphone, zone de dépôt sur ordinateur.
    await expect(page.getByRole("button", { name: /^(Commencer|Ou créer sur place|Ajouter)/ }).or(page.locator(".dropzone")).filter({ visible: true }).first()).toBeVisible();
    expect(await armed(page)).toBe(false);
  });

  test("mot de passe généré de 11 caractères : affiché exactement comme il est copié (scan UX B5 ; D41-15 : plus de saisie)", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    await grantClipboard(context, shh.origin);
    await toReady(page, context, shh.origin);
    const gen = await valueOf(page, pwCard(page));
    expect(gen).toHaveLength(11);
    // Affiché tout collé, sans groupe ni séparateur : ce qu'on lit = la copie.
    await expect(pwCard(page).locator(".val.vis")).toHaveText(gen);
    await page.locator(".send").getByRole("button", { name: "Copier le mot de passe", exact: true }).click();
    expect(await clip(page)).toBe(gen);
  });

  test("échéance : « Actif encore … · jusqu'au » à l'heure exacte du serveur, et durée de vie choisie (3 ouvertures, 6 h)", async ({ page, shh, context, isMobile }) => {
    test.setTimeout(120_000);
    // Date.now() figé et durée exacte : le serveur arrondit l'échéance au quart d'heure SUPÉRIEUR
    // de son heure réelle ; la réponse de finalize est fixée ici à 12 h (ou 6 h) pile. L'heure
    // montrée est celle du serveur : plus de phrase sur l'arrondi ni sur les ouvertures (12 décembre).
    const exact = async (p: Page) =>
      p.route("**/api/shares/finalize", async (route) => {
        const r = await route.fetch();
        const ttl = JSON.parse(route.request().postData() ?? "{}").ttl_hours as number;
        await route.fulfill({ response: r, json: { expires_in_s: ttl * 3600 } });
      });
    await exact(page);
    await page.clock.setFixedTime(new Date("2026-11-05T21:41:00+01:00"));
    await toReady(page, context, shh.origin);
    await expect(page.locator("[data-ready-left]")).toHaveText(/^Actif encore 12\sh\s·\sjusqu\u2019au\s6\snov\.\sà\s9\sh\s41$/u);
    await expect(page.getByText(/disparaît de partout/)).toHaveCount(0);

    const p2 = await context.newPage();
    await exact(p2);
    await p2.clock.setFixedTime(new Date("2026-11-05T21:36:00+01:00"));
    await p2.goto(shh.origin + "/send");
    await addText(p2, "options");
    if (isMobile) await p2.getByRole("button", { name: /^Options · / }).click(); // téléphone : options en feuille
    await p2.getByRole("radiogroup", { name: "Durée" }).getByRole("radio", { name: /^6\sh$/ }).evaluate((e: HTMLInputElement) => e.click());
    for (let k = 0; k < 2; k++) await p2.getByRole("group", { name: "Ouvertures" }).getByRole("button", { name: "Augmenter" }).evaluate((e: HTMLButtonElement) => e.click());
    await expect(p2.getByRole("group", { name: "Ouvertures" }).locator(".value")).toHaveText("3");
    if (isMobile) await p2.keyboard.press("Escape");
    await protectOn(p2); // D42-28 : mot de passe désactivé par défaut
    await sendButton(p2).click();
    await expect(readyHeading(p2)).toBeVisible({ timeout: 60_000 });
    await expect(p2.locator("[data-ready-left]")).toHaveText(/^Actif encore 6\sh\s·\sjusqu\u2019au\s6\snov\.\sà\s3\sh\s36$/u);
    // Les 3 ouvertures : dites dans Partages (la carte du partage gardé).
    await expect(p2.locator("[data-kept]")).toBeAttached({ timeout: 30_000 });
    p2.once("dialog", (d) => void d.accept());
    await p2.locator("[data-kept] a[data-shares-link]").click();
    await expect(p2.locator("[data-share-card]").filter({ hasText: "Ouvert 0 / 3" })).toHaveCount(1);
  });

  test("mot de passe affiché tout collé (11 caractères, sans groupe ni point), sans « Épeler » ; rien dans la console ni le stockage", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    const logs: string[] = [];
    page.on("console", (m) => logs.push(m.text()));
    await toReady(page, context, shh.origin);
    const password = await valueOf(page, pwCard(page));
    expect(password).toMatch(/^[abcdefghkmnpqrtuvwxyACDEFGHJKLMNPQRTUVWXY23456789!?@#$%&*+\-=/()]{11}$/);
    await expect(pwCard(page).locator(".val.vis")).toHaveText(password);
    await expect(pwCard(page).locator(".gsep, .g")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Épeler" })).toHaveCount(0);
    expect(logs.join("\n")).not.toContain(password);
    await stockageOnglet(page, password);
    expect(await page.title()).toBe("Lien prêt · Shhgone");
  });

  test("mouvement réduit : aucune animation ; sinon, montée en éventail ≤ 640 ms et boutons cliquables", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    // Toutes les animations WAAPI lancées dans « Lien prêt » : durée + délai ≤ 640 ms.
    await page.addInitScript(() => {
      const runs: number[] = [];
      (window as unknown as { __runs: number[] }).__runs = runs;
      const orig = Element.prototype.animate;
      Element.prototype.animate = function (k, o) {
        if (this.closest(".ready") && typeof o === "object") runs.push(Number(o.duration ?? 0) + Number(o.delay ?? 0));
        return orig.call(this, k, o);
      };
    });
    await toReady(page, context, shh.origin);
    const runs = await page.evaluate(() => (window as unknown as { __runs: number[] }).__runs);
    expect(runs.length).toBeGreaterThanOrEqual(3);
    for (const d of runs) expect(d).toBeLessThanOrEqual(640);
    // Boutons cliquables pendant l'animation : la copie répond tout de suite.
    await page.locator(".send").getByRole("button", { name: "Copier le lien", exact: true }).click();

    // Seconde page au premier plan : sinon l'onglet est en arrière-plan, requestAnimationFrame
    // y est suspendu et Playwright ne voit jamais un bouton « stable » (S11, téléphone).
    const p2 = await context.newPage();
    await p2.bringToFront();
    await p2.emulateMedia({ reducedMotion: "reduce" });
    await p2.goto(shh.origin + "/send");
    await addText(p2, "réduit");
    await protectOn(p2); // D42-28 : mot de passe désactivé par défaut
    await sendButton(p2).click();
    await expect(readyHeading(p2)).toBeVisible({ timeout: 60_000 });
    expect(
      await p2.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest?.(".ready")).length),
    ).toBe(0);
  });
});

test.describe("390 × 844", () => {
  test.use({ locale: "fr-FR", viewport: { width: 390, height: 844 }, isMobile: false });

  test("« Nouveau partage » dans le fil, jamais collé en bas ; sous Supprimer ; QR en feuille ; capture", async ({ page, shh, context }) => {
    test.setTimeout(120_000);
    await toReady(page, context, shh.origin);
    await page.waitForTimeout(700);
    await capture(page, "ready-390");
    const done = newShare(page);
    const del = page.getByRole("button", { name: "Supprimer ce partage" });
    expect(await del.evaluate((e) => getComputedStyle(e.closest(".danger-zone")!).position)).toBe("static");
    expect(await done.evaluate((e) => getComputedStyle(e.closest(".done")!).position)).toBe("static");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const [d, b] = [await del.boundingBox(), await done.boundingBox()];
    expect(d!.y + d!.height).toBeLessThanOrEqual(b!.y);
    await capture(page, "ready-390-bottom");
    await page.locator("main").getByRole("button", { name: "Partager", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Partager le lien" });
    await sheet.getByRole("button", { name: "Afficher le QR code" }).click();
    await expect(sheet.getByRole("img", { name: "QR code du lien" })).toBeVisible();
    await page.waitForTimeout(500);
    await capture(page, "ready-qr-390");
  });
});

test.describe("en-US", () => {
  test.use({ locale: "en-US" });

  test("Link ready in English ; capture", async ({ page, shh }) => {
    test.setTimeout(120_000);
    // « Start » mène à la page d'envoi (D41-37) ; puis « Add › Files » (téléphone) ou la zone de dépôt
    // (ordinateur). Plus de Note ni de Vocal dans les partages (13 décembre) : un fichier texte.
    await page.goto(shh.origin + "/send");
    const add = page.getByRole("button", { name: /^Add/ }).or(page.locator(".dropzone")).filter({ visible: true }).first();
    await expect(add).toBeVisible();
    const chooser = page.waitForEvent("filechooser");
    if (await page.getByRole("button", { name: /^Add/ }).filter({ visible: true }).first().isVisible()) {
      await page.getByRole("button", { name: /^Add/ }).filter({ visible: true }).first().click();
      await page.getByRole("dialog", { name: "Add" }).getByRole("button", { name: /^Files/ }).click();
    } else await page.locator(".dropzone").click();
    await (await chooser).setFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("The door code is 4471.", "utf8") });
    await expect(page.locator("[data-row]")).toHaveCount(1);
    await protectOn(page); // D42-28 : mot de passe désactivé par défaut
    await page.getByRole("button", { name: "Encrypt and send" }).click();
    await expect(page.getByRole("heading", { name: "Link ready" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("group", { name: "Password" })).toBeVisible();
    await expect(page.getByText("different channel", { exact: false })).toHaveCount(0);
    await page.waitForTimeout(700);
    await capture(page, "ready-en");
  });
});
