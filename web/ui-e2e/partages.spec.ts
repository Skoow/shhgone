// « Partages » et « Salons » (spec §33, D42-30, D42-33), barre du bas, champ pseudo,
// fenêtre « Supprimer définitivement votre compte ? » (28 novembre). Vrai binaire
// Go, site avec compte (SHH_SITE_COMPTES=1), paiement en bac à sable (pass payé : pass-helpers.ts),
// passkey par l'authentificateur virtuel de Chromium. Captures dans SHH_CAPTURES_PARTAGES si posé
// (revue visuelle), sinon dans le dossier des captures du banc.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { confirmerSalons, ouvrirDeconnexion, quitterCompteCree, versSuppression } from "./inscription-helpers";
import { sendShare } from "./open-helpers";
import { passOffert } from "./pass-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, paiement: true, env: { SHH_STATIC_DIR: site } }),
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000, viewport: async ({ isMobile }, use) => use(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }) });
test.setTimeout(240_000);
test.skip(({ browserName }) => browserName !== "chromium", "passkey par l'authentificateur virtuel de Chromium (CDP)");

const DIR = process.env.SHH_CAPTURES_PARTAGES ?? "";
async function shot(page: Page, nom: string, isMobile: boolean): Promise<void> {
  if (!DIR) return;
  mkdirSync(DIR, { recursive: true });
  await page.waitForTimeout(400); // animations d'arrivée finies
  await page.screenshot({ path: join(DIR, `${nom}-${isMobile ? "telephone" : "pc"}.png`), fullPage: false });
}
/** Navigation dans l'application, sans recharger (la session du compte n'est qu'en mémoire). */
async function aller(page: Page, chemin: string): Promise<void> {
  await page.evaluate((p) => {
    history.pushState(null, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);
}
const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** Les états du champ pseudo, capturés (création de compte) : vide, invalide, réservé, vérification, valide. */
async function capturesPseudo(page: Page, pseudo: string, isMobile: boolean): Promise<void> {
  const c = champ(page, "Pseudo");
  const etat = page.locator("[data-field-status]");
  await expect(etat).toHaveAttribute("data-field-status", "vide");
  await shot(page, "pseudo-vide", isMobile);
  await c.fill("Lé");
  await expect(etat).toHaveAttribute("data-field-status", "ko");
  await expect(page.locator("[data-regle=lettres]")).toHaveAttribute("data-etat", "ko");
  await expect(c).toHaveAttribute("aria-invalid", "true");
  await shot(page, "pseudo-invalide", isMobile);
  await c.fill("admin");
  await expect(page.getByText("Ce pseudo n'est pas disponible.")).toBeVisible({ timeout: 30_000 });
  await shot(page, "pseudo-reserve", isMobile);
  // Vérification : la réponse du serveur est retenue le temps de la capture.
  let lacher: () => void = () => undefined;
  const retenue = new Promise<void>((ok) => (lacher = ok));
  await page.route("**/api/account/**", async (route) => {
    if (route.request().url().includes("username/check")) await retenue;
    await route.fallback();
  });
  await c.fill(pseudo);
  await expect(etat).toHaveAttribute("data-field-status", "verif");
  await shot(page, "pseudo-verification", isMobile);
  lacher();
  await page.unroute("**/api/account/**");
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  await expect(etat).toHaveAttribute("data-field-status", "ok");
  await expect(c).not.toHaveAttribute("aria-invalid", "true");
  expect(await axe(page)).toEqual([]);
  await shot(page, "pseudo-valide", isMobile);
}

async function inscrire(page: Page, origin: string, pseudo: string, isMobile?: boolean): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: base.info().project.use.isMobile ? "internal" : "usb" /* ordinateur : authentificateur externe (D42-59, passkey créée sur le téléphone, cross-platform) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  if (isMobile !== undefined) await capturesPseudo(page, pseudo, isMobile);
  else await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  await bouton(page, "Créer avec une passkey").or(bouton(page, "Créer avec mon téléphone")).click();
  await expect(titre(page, "Votre clé de récupération")).toBeVisible({ timeout: 30_000 });
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  await bouton(page, "Copier").click();
  await bouton(page, "Je l'ai notée").click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
  await bouton(page, "Terminer").click();
  await expect(titre(page, "Compte créé.")).toBeVisible({ timeout: 30_000 });
  return cle;
}
/** Reconnexion par la passkey (clé de récupération si cet appareil ne l'ouvre pas). */
async function connecter(page: Page, origin: string, cle: string): Promise<void> {
  await page.goto(origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  const repli = page.locator("[data-repli]");
  const connecte = page.locator("[data-connecte]");
  await expect(connecte.or(repli).first()).toBeVisible({ timeout: 30_000 });
  if (await repli.isVisible()) {
    await champ(page, "Clé de récupération").fill(cle);
    await bouton(page, "Ouvrir").click();
  }
  await expect(connecte).toBeVisible({ timeout: 30_000 });
}
/** Bases IndexedDB de l'origine. */
const bases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));

/** « Se termine le 3 déc. à 16 h 15 (dans 8 h 26) » / « Terminé le … (il y a …) » (3 décembre). */
const FIN = /^(Se termine|Terminé) le \d{1,2}\s\S+ à \d{1,2}\sh\s\d\d \((dans|il y a) [^)]+\)$/u;
const onglet = (page: Page, nom: "En cours" | "Terminés") => page.getByRole("tab", { name: new RegExp(`^${nom} \\(\\d+\\)$`) });

test("sans compte : Partages (vide, en cours, terminé), Supprimer le partage, Effacer l'historique ; Discussions à part", async ({ page, shh, isMobile }) => {
  await page.goto(shh.origin + "/shares");
  await expect(titre(page, "Partages")).toBeVisible();
  // Plus de phrase sous le titre (décision du propriétaire du 12 décembre) ; l'effacement avec
  // l'onglet est dit sous la liste dès qu'elle a un partage (plus bas, après le rechargement).
  await expect(page.locator("main")).not.toContainText("Les partages envoyés depuis cet onglet");
  // Sans compte, liste vide : la seule carte « Gardez vos partages », avec « Créer un compte » dedans (5 décembre).
  await expect(page.locator("[data-shares-session]")).toBeVisible();
  await expect(page.locator("[data-shares-session]")).toContainText("Un compte gratuit les garde, sur un appareil à la fois.");
  await expect(page.locator("[data-shares-empty]")).toHaveCount(0);
  // Plus de phrase du bas sur la liste et le compte (3 décembre).
  await expect(page.locator("[data-shares-device]")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await shot(page, "mes-partages-vide", isMobile);

  const sent = await sendShare(page, shh.origin + "/send", { text: "Le code de la porte est 4471.", title: "Code de la porte", opens: 3, isMobile });
  // Retour à la ligne après « Partages » (<br>, 12 décembre) : texte tel qu'affiché.
  await expect.poll(async () => (await page.locator("[data-kept]").innerText()).replace(/\s+/g, " ")).toContain("Retrouvez le lien dans Partages tant que le partage est actif.");
  await expect(page.locator(".ready")).not.toContainText(sent.manage.slice(sent.manage.indexOf("#")));
  await sendShare(page, shh.origin + "/send", { text: "Deuxième note.", title: "Deuxième note", isMobile });
  page.once("dialog", (d) => void d.accept());
  await page.locator("[data-kept] a[data-shares-link]").click();
  await expect(titre(page, "Partages")).toBeVisible();
  const cartes = page.locator("[data-share-card]");
  await expect(cartes).toHaveCount(2);
  const c = cartes.filter({ hasText: "Code de la porte" });
  await expect(c).toContainText("Ouvert 0 / 3");
  // Plus d'étiquette « En cours » ni « Terminé » (PG-19 : l'onglet le dit) ; l'état reste sur la carte.
  await expect(c).toHaveAttribute("data-state", "actif");
  await expect(c.locator("[data-share-tag]")).toHaveCount(0);
  await expect(c.locator("[data-share-end]")).toHaveText(FIN);
  await expect(c.locator("[data-share-end]")).toContainText("Se termine le");
  await expect(page.locator("main")).not.toContainText(/S'efface dans|Créé le/);
  await expect(page.locator("main")).not.toContainText(sent.manage.slice(sent.manage.indexOf("#") + 2));
  expect(await axe(page)).toEqual([]);
  await shot(page, "mes-partages-en-cours", isMobile);
  // « Supprimer le partage » : pour tout le monde (lien de gestion) ; la ligne passe « Terminé ».
  await c.getByRole("button", { name: "Supprimer le partage", exact: true }).click();
  const confirmation = isMobile ? page.getByRole("dialog") : c.getByRole("group");
  await expect(confirmation).toContainText("Supprimer ce partage pour tout le monde");
  await confirmation.getByRole("button", { name: "Supprimer", exact: true }).click();
  // Terminé : il passe dans l'onglet « Terminés » (onglets accessibles, 3 décembre).
  await expect(onglet(page, "Terminés")).toHaveText("Terminés (1)");
  await expect(onglet(page, "En cours")).toHaveText("En cours (1)");
  await expect(onglet(page, "En cours")).toHaveAttribute("aria-selected", "true");
  await onglet(page, "Terminés").click();
  await expect(onglet(page, "Terminés")).toHaveAttribute("aria-selected", "true");
  await expect(cartes).toHaveCount(1);
  await expect(c).toHaveAttribute("data-state", "detruit");
  await expect(c.locator("[data-share-tag]")).toHaveCount(0);
  await expect(c.locator("[data-share-end]")).toContainText("Terminé le");
  const r = await fetch(shh.origin + "/api/manage/status", { headers: { "X-Shh-Manage": sent.manage.slice(sent.manage.indexOf("#m") + 2) } });
  expect(r.status).toBe(404);
  // Plus de « Retirer » un par un (12 décembre) : « Effacer l'historique » les retire (plus bas).
  await expect(c.locator("[data-share-remove]")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await shot(page, "mes-partages-en-cours-et-termine", isMobile);
  // « Effacer l'historique » : Oui / Non ; « Non » ne fait rien ; « Oui » retire le terminé, garde l'actif.
  const zone = page.locator("[data-history-clear]");
  await zone.getByRole("button", { name: "Effacer l'historique" }).click();
  const question = isMobile ? page.getByRole("dialog") : zone.getByRole("group");
  await expect(question).toContainText("Ceux en cours restent.");
  await shot(page, "effacer-historique", isMobile);
  await question.getByRole("button", { name: "Non", exact: true }).click();
  await expect(cartes).toHaveCount(1);
  await zone.getByRole("button", { name: "Effacer l'historique" }).click();
  await (isMobile ? page.getByRole("dialog") : zone.getByRole("group")).getByRole("button", { name: "Oui", exact: true }).click();
  await expect(cartes).toHaveCount(0);
  await expect(page.locator("[data-history-clear]")).toHaveCount(0);
  await expect(onglet(page, "Terminés")).toHaveText("Terminés (0)");
  await onglet(page, "En cours").click();
  await expect(cartes).toHaveCount(1);
  await expect(cartes.first()).toContainText("Deuxième note");
  await shot(page, "mes-partages-historique-efface", isMobile);
  // Rechargement : la liste vient de l'onglet (D42-73 : sans compte, rien de durable).
  await page.reload();
  await expect(page.locator("[data-share-card]")).toHaveCount(1);
  await expect(page.locator("[data-shares-session]")).toContainText("Effacés quand vous fermez cet onglet.");
  expect(await bases(page)).not.toContain("shhdrop-partages");
  // Salons : seulement avec un compte ; sans compte, la page invite à se connecter.
  await page.goto(shh.origin + "/rooms");
  await expect(titre(page, "Discussions")).toBeVisible();
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await expect(page.locator("[data-rooms-signin]")).toContainText("Un compte gratuit garde les discussions");
  // 5 décembre : « Créer un compte » est dans la carte (plus dans la zone du titre), comme sur
  // Partages ; « Se connecter » en haut à droite.
  await expect(page.locator("[data-rooms-signin] [data-signin]")).toHaveAttribute("href", "/account/sign-in");
  await expect(page.locator("[data-rooms-signin] [data-signup]")).toHaveAttribute("href", "/account/sign-up");
  expect(await axe(page)).toEqual([]);
  await shot(page, "mes-salons-vide", isMobile);
});

test("connecté : champ pseudo, Discussions, barre du bas, fenêtre de suppression, Se déconnecter, pseudo pris", async ({ page, shh, isMobile }) => {
  await passOffert(page, shh);
  const pseudo = `Lea${randomBytes(3).toString("hex")}`;
  const cle = await inscrire(page, shh.origin, pseudo, isMobile);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });

  // Salons (écran de messagerie, conception du 9 décembre, §1) : une ligne par salon (nom, couronne,
  // aperçu) ; « Détruire » et « Inviter » sont dans le ⋮ du salon ; jamais dans Partages.
  await aller(page, "/rooms");
  await expect(titre(page, "Discussions")).toBeVisible();
  // Liste fermée tant que la passkey du compte n'a pas confirmé (décision du propriétaire du 6 décembre).
  await confirmerSalons(page);
  const s = page.locator("[data-share-card][data-sorte=salon]");
  await expect(s).toBeVisible();
  await expect(s).toHaveAttribute("data-state", "actif");
  await expect(s.locator("button[data-room-open]")).toBeEnabled();
  // Aucun secret dans la page ni dans l'adresse (audit du 5 décembre) : bouton, sans lien « # ».
  expect(await s.locator("[href*='#']").count()).toBe(0);
  await expect(page.locator("[data-shares-device]")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Avec votre compte");
  // Créé ici : couronne « Vous êtes l'admin » (D42-69).
  await expect(s.getByRole("img", { name: "Vous l'avez créé", exact: true })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, "mes-salons-en-cours", isMobile);
  const tab = page.getByRole("navigation", { name: "Navigation principale" });
  if (isMobile) {
    // Barre du bas : quatre onglets, libellés entiers ; « Se déconnecter » est dans la page Compte (audit visuel B13).
    await expect(tab.getByRole("link")).toHaveText(["Nouveau", "Partages", "Discussions", "Compte"]);
    await expect(tab.getByRole("link", { name: "Discussions" })).toHaveAttribute("aria-current", "page");
    await expect(tab).not.toContainText("Déconnexion");
    const entiers = () => tab.locator(".lb:visible").evaluateAll((ls) => ls.filter((e) => e.scrollWidth > e.clientWidth).map((e) => `${e.textContent} ${e.scrollWidth}/${e.clientWidth}`));
    expect(await entiers()).toEqual([]);
    await shot(page, "barre-du-bas-390", isMobile);
    await page.setViewportSize({ width: 320, height: 700 });
    // Mise en page refaite après le changement de taille de la fenêtre : attendue, pas lue au vol.
    await expect.poll(entiers).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await shot(page, "barre-du-bas-320", isMobile);
    await page.setViewportSize({ width: 390, height: 844 });
    // Menu ☰ : Discussions, Offres, Partages, Sécurité (ordre alphabétique, 9 décembre ; Sécurité,
    // décision du propriétaire du 17 décembre), puis Mon compte ; plus de Téléchargements ni de Salon
    // (Salons → Nouveau salon), décision du 2 décembre.
    // « Salons » est plein écran, sans barre du site (9 décembre) : le menu ☰ se voit sur « Partages ».
    await aller(page, "/shares");
    await page.getByRole("banner").getByRole("button", { name: "Ouvrir le menu" }).click();
    const menu = page.locator("[data-menu]");
    await expect(menu.getByRole("link")).toHaveText(["Discussions", "Offres", "Partages", "Sécurité", "Mon compte"]);
    // Aucun bouton : le thème est dans le pied de page (9 décembre) ; plus de lien de langue (D42-108).
    await expect(menu.getByRole("button")).toHaveCount(0);
    await shot(page, "menu-telephone", isMobile);
    await page.keyboard.press("Escape");
  } else {
    // Ordinateur : plein écran, sans barre du site ; la barre de profil en bas de la colonne
    // (pseudo, logo vers le site, ⚙ avec les Paramètres).
    await expect(page.locator("header.top")).toBeHidden();
    await expect(page.locator("[data-salons-profil]")).toContainText(pseudo);
    await expect(page.locator("[data-salons-site]")).toHaveAttribute("href", "/");
    await shot(page, "salons-colonne-connecte", isMobile);
  }
  await aller(page, "/shares");
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await expect(page.locator("[data-shares-session]")).toHaveCount(0);

  // Page Compte : pseudo en texte, crayon pour le modifier (D42-65), carte, écran de suppression
  // avec l'accès offert.
  await aller(page, "/account");
  await expect(page.locator("[data-pseudo-lu]")).toContainText(pseudo);
  await page.locator("[data-pseudo-crayon]").click();
  await expect(page.locator("[data-field-status]")).toHaveAttribute("data-field-status", "ok", { timeout: 30_000 });
  const carte = page.locator("[data-carte-compte]");
  // Accès offert Pro pour 30 jours (aide passOffert, D42-52 : aucune vente) : l'offre, rien à
  // gérer. La page d'accès offert garde l'état lu (S26, corrigé le 1er décembre 2026) : la date de
  // fin est connue sur l'appareil tout de suite, jamais « date de fin inconnue ».
  if (isMobile) await page.locator('[data-onglet="sec-capacites"]').click(); // la carte est dans « Mes capacités »
  await expect(carte.locator("[data-carte-offre-texte]")).toHaveText(/^Pro offert jusqu'au \d{1,2} \S+ \d{4}$/);
  await expect(carte).not.toContainText(/abonnement|renouvel|Arrêter/i);
  if (isMobile) await page.locator("[data-compte-retour]").click();
  await page.locator("[data-profil]").scrollIntoViewIfNeeded();
  await shot(page, "compte-pseudo", isMobile);
  await versSuppression(page);
  // Deux étapes (D42-65) : un seul écran dit tout, puis « Confirmer la suppression de mon compte ».
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const d = page.locator("main");
  await expect(d.locator("[data-delete-sub]")).toContainText(/Votre accès offert Pro, valable jusqu'au \d{1,2} \S+ \d{4}, est perdu\s*:\s*il s'arrête aujourd'hui\./);
  await expect(d).toContainText("fermées pour tous leurs membres");
  // Supprimé tout de suite, jamais rendu par une copie de sauvegarde restaurée (tâche 19, 16 décembre).
  await expect(d).toContainText("Supprimé tout de suite, sans retour possible.");
  await expect(d).not.toContainText("sauvegarde");
  // Rien n'a été payé : aucune phrase sur les remboursements.
  await expect(d.locator("[data-delete-sub]")).not.toContainText("remboursement");
  await expect(d).not.toContainText(/[Tt]éléchargement|Supprimer définitivement/);
  await expect(d.getByRole("button", { name: "Confirmer la suppression de mon compte" })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await shot(page, "ecran-supprimer-compte", isMobile);
  await d.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(titre(page, "Compte")).toBeVisible();

  // Un partage envoyé connecté : il appartient au compte (D42-73).
  await sendShare(page, shh.origin + "/send", { text: "Note du compte.", title: "Note du compte", isMobile });
  await expect(page.locator("[data-deletion]")).toHaveAttribute("data-deletion", "discret");
  // Lien de gestion : il sert aussi à suivre le partage (TEXTES-20, campagne d'essais du 6 décembre).
  await expect(page.locator("[data-deletion-warn]")).toHaveText("Ne l'envoyez à personne\u202f: il permet de suivre et de supprimer le partage.");
  page.once("dialog", (d) => void d.accept());
  await page.locator("[data-kept] a[data-shares-link]").click();
  await expect(page.locator("[data-share-card]").filter({ hasText: "Note du compte" })).toHaveCount(1);

  // Se déconnecter (D42-73) : plus aucun salon ni partage du compte sur l'appareil ; puis le même pseudo à la création d'un autre compte : « Ce pseudo n'est pas disponible ».
  // Ordinateur : « Se déconnecter » est dans le menu du compte (au nom du pseudo, 4 décembre), dans
  // la barre du site ; l'écran Discussions, en plein écran (9 décembre, §1), n'a pas cette barre.
  // Téléphone : sous la liste des sections de la page Compte (audit visuel B13).
  if (!isMobile) await aller(page, "/shares");
  await ouvrirDeconnexion(page);
  await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.locator("[data-nav-logout], [data-compte-sortie]")).toHaveCount(0);
  // La fenêtre fermée rend son entrée d'historique (retour arrière) : attendre qu'elle soit partie.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Ordinateur : la page reste ; téléphone (depuis la page Compte) : « Se connecter ».
  await expect(page).toHaveURL(isMobile ? /\/account\/sign-in$/ : /\/shares$/);
  await aller(page, "/rooms");
  await expect(page.locator("[data-rooms-signin]")).toBeVisible();
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await expect.poll(() => bases(page)).not.toContain("shhdrop-partages");
  await aller(page, "/shares");
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await page.reload();
  // Liste vide sans compte : la seule carte « Gardez vos partages » (pas deux cartes).
  await expect(page.locator("[data-shares-session]")).toBeVisible();
  await expect(page.locator("[data-shares-empty]")).toHaveCount(0);
  await page.goto(shh.origin + "/rooms");
  await expect(page.locator("[data-rooms-signin]")).toBeVisible();
  await expect(page.locator("[data-share-card]")).toHaveCount(0);
  await shot(page, "salons-deconnecte", isMobile);
  await page.goto(shh.origin + "/account/sign-up");
  await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-field-status]")).toHaveAttribute("data-field-status", "ko", { timeout: 30_000 });
  await expect(page.locator("[data-pseudo-err]")).toHaveText("Ce pseudo n'est pas disponible");
  await expect(page.locator("[data-pseudo-tip]")).toHaveAttribute("aria-label", "Pas disponible");
  await shot(page, "pseudo-pris", isMobile);

  // Reconnexion : le salon et le partage reviennent du coffre.
  await connecter(page, shh.origin, cle);
  await aller(page, "/rooms");
  await confirmerSalons(page);
  await expect(page.locator("[data-share-card][data-sorte=salon]")).toBeVisible({ timeout: 30_000 });
  await aller(page, "/shares");
  await expect(page.locator("[data-share-card]").filter({ hasText: "Note du compte" })).toHaveCount(1, { timeout: 30_000 });
});

test("accès offert et compte : rien à arrêter sur la carte (aucune requête d'arrêt), puis suppression du compte qui révoque le pass", async ({ page, shh, isMobile }) => {
  await passOffert(page, shh);
  await inscrire(page, shh.origin, `Max${randomBytes(3).toString("hex")}`);
  await quitterCompteCree(page);
  // Attendre la page de suite (création d'un salon) : sinon elle remplace la page Compte.
  // Attente positive (page « Créer un salon » affichée) : les deux attentes négatives seules
  // passaient aussi pendant la transition de page, sans titre (téléphone : transition de vue).
  await expect(page).not.toHaveURL(/\/account\/sign-up/);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Compte créé.");
  await expect(titre(page, "Créer une discussion")).toBeVisible();
  // D42-44 : la route d'arrêt n'existe plus ; le site ne doit jamais l'appeler.
  const arrets: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/payment/cancel")) arrets.push(r.url());
  });
  await aller(page, "/account");
  const carte = page.locator("[data-carte-compte]");
  if (isMobile) await page.locator('[data-onglet="sec-capacites"]').click(); // la carte est dans « Mes capacités »
  await expect(carte.locator("[data-carte-offre-texte]")).toHaveText(/^Pro offert jusqu'au \d{1,2} \S+ \d{4}$/);
  await expect(carte.locator("[data-carte-arret]")).toHaveCount(0);
  await expect(bouton(page, "Arrêter l'abonnement")).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await shot(page, "compte-offre-payee", isMobile);
  if (isMobile) await page.locator("[data-compte-retour]").click();

  // Suppression du compte : le pass est révoqué au vrai serveur, puis le compte supprimé.
  const revocations: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/payment/revoke")) revocations.push(r.headers()["x-shh-pass"] ?? "");
  });
  await versSuppression(page);
  await expect(page.locator("[data-delete-sub]")).toContainText("Votre accès offert Pro");
  await expect(page.locator("main")).not.toContainText(/abonnement|renouvel/i);
  await bouton(page, "Confirmer la suppression de mon compte").click();
  await expect(titre(page, "Compte supprimé.")).toBeVisible({ timeout: 30_000 });
  expect(revocations).toHaveLength(1);
  expect(arrets).toEqual([]);
  const etat = await fetch(shh.origin + "/api/payment/status", { method: "POST", headers: { "X-Shh-Pass": revocations[0]! } });
  expect(((await etat.json()) as { etat: string }).etat).toBe("revoquee");
});
