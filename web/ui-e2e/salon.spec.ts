// Salon de bout en bout PAR L'INTERFACE : vrai binaire Go avec SHH_SALONS=1 et
// SHH_COMPTES=1 (créer un salon exige un compte, D42-26), site construit avec SHH_SITE_COMPTES=1
// (web/dist-comptes, comptes-site.ts), origine http://localhost:<port> (rp.id des passkeys).
// Deux navigateurs : la créatrice (compte par passkey avec l'authentificateur virtuel de Chromium,
// création, salon prêt, entrée) et un invité (lien, mot de passe, page d'explication, pseudonyme),
// qui échangent de vrais messages chiffrés par MLS : texte, lien, réponse, réaction,
// modification, retrait, « écrit », coches « vu ».
// Puis le test bloquant « le serveur ne voit rien » étendu au salon par l'interface : aucun
// texte de message, pseudonyme, mot de passe, clé du lien ni de gestion dans le dossier de
// données (base, WAL, conversations, pièces) ni dans les sorties du serveur.
// WebKit : aucun authentificateur virtuel (CDP) pour créer le compte ; écarté (R14).
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { findIn, needle, scanDir } from "../e2e/scan";
import { siteComptes } from "./comptes-site";
import { axe, capture, expect, test as base } from "./fixtures";
import { quitterCompteCree } from "./inscription-helpers";

const FICHIERS = fileURLToPath(new URL("./files", import.meta.url));

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(600_000); // parcours long : rechargement, exclusion, troisième et quatrième navigateurs
test.skip(({ browserName }) => browserName !== "chromium", "salon.spec.ts : Chromium seulement — la créatrice crée son compte avec une passkey, et WebKit n'a pas d'authentificateur virtuel WebAuthn (CDP) ; passage manuel sur iPhone et Mac avant l'ouverture (conception du compte par passkey, R14)");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** Option du menu « ⋮ » de l'en-tête du salon (5 décembre) : ouvre le menu, puis l'option. */
const option = async (page: Page, name: string) => {
  await page.locator("[data-salon-options]").click();
  await page.locator("#salon-options").getByRole("button", { name, exact: true }).click();
};
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const saisie = (page: Page) => page.getByLabel("Message", { exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });

/**
 * Inscription complète par l'interface avec une passkey (authentificateur virtuel), suite
 * « salon » : pseudo, passkey, clé de récupération notée, un groupe retapé.
 */
async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: base.info().project.use.isMobile ? "internal" : "usb" /* ordinateur : authentificateur externe (D42-59, passkey créée sur le téléphone, cross-platform) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  await expect(titre(page, "Créer un compte")).toBeVisible();
  await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  await bouton(page, "Créer avec une passkey").or(bouton(page, "Créer avec mon téléphone")).click();
  await expect(titre(page, "Votre clé de récupération")).toBeVisible({ timeout: 30_000 });
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  await bouton(page, "Copier").click(); // « Je l\'ai notée » attend la clé copiée ou téléchargée
  await bouton(page, "Je l\'ai notée").click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
  await bouton(page, "Terminer").click();
  await expect(titre(page, "Compte créé.")).toBeVisible({ timeout: 30_000 });
}
async function envoyer(page: Page, texte: string): Promise<void> {
  await saisie(page).fill(texte);
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(fil(page).locator("p.texte").getByText(texte, { exact: true })).toBeVisible();
}

/** Bulle d'un message par son texte (élément de liste du fil). */
const bulle = (page: Page, texte: string) => fil(page).locator("li").filter({ has: page.locator("p.texte", { hasText: texte }) });

/**
 * Autre personne : autre navigateur ET autre connexion. Sur la boucle locale, le serveur croit
 * X-Shh-Client-IP comme s'il venait de Caddy (comme salons-rejoints.spec.ts, endoflife.spec.ts) :
 * chaque personne a sa connexion, comme en vrai (limite générale : 600 requêtes par minute et par
 * connexion depuis le 7 décembre, limits.AllowRequest ; la minute la plus chargée du test en
 * compte 55 à 66).
 */
/** Tout ce que l'interface de chaque participant envoie : requêtes et trames WebSocket. */
const envois: { label: string; data: Buffer }[] = [];
function ecouter(ctx: BrowserContext): void {
  ctx.on("request", (r) => void envois.push({ label: `${r.method()} ${r.url()}`, data: Buffer.concat([Buffer.from(`${r.url()}\n${JSON.stringify(r.headers())}\n`), r.postDataBuffer() ?? Buffer.alloc(0)]) }));
  const page = (p: Page) => p.on("websocket", (ws) => ws.on("framesent", (f) => void envois.push({ label: "trame", data: Buffer.from(f.payload) })));
  ctx.pages().forEach(page);
  ctx.on("page", page);
}
async function autrePersonne(browser: Browser, use: object, ip: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ ...use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await ctx.setExtraHTTPHeaders({ "X-Shh-Client-IP": ip });
  ecouter(ctx);
  return ctx;
}

test("deux navigateurs : création avec un compte, invitation, messages chiffrés, et le serveur ne voit rien", async ({ page, shh, browser, browserName }, info) => {
  const r = randomBytes(4).toString("hex");
  const pseudoA = `Lea${r.slice(0, 4)}`;
  const pseudoB = `Hugo${r.slice(4, 8)}`;
  envois.length = 0;
  ecouter(page.context());

  // --- Créatrice : compte (pseudo choisi à l'inscription), création, salon prêt ----------------------
  await inscrire(page, shh.origin, pseudoA);
  await quitterCompteCree(page);
  await expect(titre(page, "Créer une discussion")).toBeVisible();
  await capture(page, "salon-nouveau");
  expect(await axe(page)).toEqual([]);
  await expect(page).toHaveURL(/\/room\/new$/);
  // Plus de choix du nombre de participants (D42-46) : le salon prend toujours les places du
  // palier du compte (compte récent : 4, conception du compte §11).
  await expect(page.getByText("Participants, vous compris")).toHaveCount(0);
  // Plus de « Garder dans mon historique » : le salon est gardé d'office dans « Partages »
  // (D42-30) ; « Salon prêt » ne montre plus le lien de gestion.
  await expect(page.getByRole("switch", { name: "Garder dans mon historique" })).toHaveCount(0);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  await capture(page, "salon-pret");
  expect(await axe(page)).toEqual([]);
  // Lien et mot de passe affichés (jamais dans la barre d'adresse).
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  expect(lien).toMatch(new RegExp(`^${shh.origin.replace(/[.]/g, "\\.")}/room#c[A-Za-z0-9_-]{43}$`));
  expect(mdp).toMatch(/^.{11}$/);
  expect(page.url()).not.toContain("#");
  // Lien de gestion gardé sur l'appareil (autre onglet du même navigateur). Nouvel onglet : l'écran
  // verrouillé couvre « Salons » jusqu'à la passkey du compte (verrou d'ouverture, décision du
  // propriétaire du 16 décembre) ; le lien de gestion n'est jamais dans la page ni dans
  // l'historique (audit du 5 décembre) : lu dans la base.
  const liste = await page.context().newPage();
  await liste.goto(shh.origin + "/rooms");
  await expect(liste.locator("[data-verrou]")).toBeVisible({ timeout: 30_000 });
  // Aucun lien à fragment, hormis « Aller au contenu » (#contenu, ancre de la page, AppShell).
  expect(await liste.locator("[href*='#']:not([href='#contenu'])").count()).toBe(0);
  const gestion = await liste.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ko) => {
      const r = indexedDB.open("shhdrop-partages", 1);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    const lire = <T,>(store: string, f: (s: IDBObjectStore) => IDBRequest<T>) =>
      new Promise<T>((ok, ko) => {
        const q = f(db.transaction(store, "readonly").objectStore(store));
        q.onsuccess = () => ok(q.result);
        q.onerror = () => ko(q.error);
      });
    const cle = await lire<CryptoKey>("meta", (s) => s.get("key"));
    const ids = await lire<IDBValidKey[]>("entries", (s) => s.getAllKeys());
    for (const id of ids) {
      const r = await lire<{ iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer> }>("entries", (s) => s.get(id));
      const aad = new TextEncoder().encode("shhdrop/partages/v1/" + String(id));
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: aad }, cle, r.ct);
      const v = JSON.parse(new TextDecoder().decode(pt)) as { gestion?: string };
      if (v.gestion) return v.gestion;
    }
    return "";
  });
  await liste.close();
  expect(gestion).toMatch(/\/room#s[A-Za-z0-9_-]{43}$/);
  // Le créateur est entré tout seul, sans la page d'explication (décision du 6 décembre, réponses
  // finales, n° 2 ; 9 décembre, §1 : plus de page « Salon prêt »), avec le pseudo de son compte (D42-63).
  await expect(bouton(page, "Entrer dans la discussion")).toHaveCount(0);
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);

  // --- Invité : autre navigateur, lien, mot de passe, explication, pseudonyme ------------------------
  const ctxB: BrowserContext = await autrePersonne(browser as Browser, info.project.use, "198.51.100.41");
  const pageB = await ctxB.newPage();
  const erreursB: string[] = [];
  pageB.on("pageerror", (e) => erreursB.push(e.message));
  // WebKit : pendant une capture, Playwright injecte puis retire un <style> en ligne que la CSP
  // refuse (fixtures.ts, swallowHarnessStyle) ; ce refus-là, pendant une capture de B, est ignoré.
  let enCaptureB = false;
  pageB.on("console", (m) => {
    const x = m.text();
    if (!/Refused to|Content Security Policy/.test(x)) return;
    if (enCaptureB && browserName === "webkit" && x.startsWith("Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive")) return;
    erreursB.push(x);
  });
  const captureB = async (nom: string) => {
    enCaptureB = true;
    try {
      await capture(pageB, nom);
      await pageB.evaluate(() => 0); // aller-retour : les messages de la capture sont arrivés
    } finally {
      enCaptureB = false;
    }
  };
  let ctxC: BrowserContext | undefined;
  let ctxE: BrowserContext | undefined;
  try {
    await pageB.goto(lien);
    await expect(titre(pageB, "Discussion")).toBeVisible();
    expect(pageB.url()).toBe(shh.origin + "/room"); // « # » retiré de la barre
    await champ(pageB, "Mot de passe de la discussion").fill("mauvais-mdp");
    await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
    await expect(pageB.getByText(/Mot de passe incorrect\. Essais restants/)).toBeVisible({ timeout: 30_000 });
    await champ(pageB, "Mot de passe de la discussion").fill(mdp);
    await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
    await expect(titre(pageB, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
    // Un seul libellé pour la photo.
    await expect(pageB.getByText("Photo pour cette discussion", { exact: false })).toHaveCount(1);
    await expect(pageB.getByText("Photo de profil", { exact: false })).toHaveCount(0);
    // Trois lignes courtes au-dessus du bouton, avec l'heure de fin ; plus de « Comment ça marche »
    // (point 19, 4 décembre) ; jamais plus que 24 h.
    await expect(pageB.locator("[data-points-essentiels] li")).toHaveCount(3);
    await expect(pageB.locator("[data-points-essentiels]")).not.toContainText(/dans 24\s*h\s*0[1-9]/u);
    await expect(pageB.locator("[data-points-essentiels]")).toContainText(/Tout s'efface (?:demain )?à \d{1,2}\s*h\s*\d\d au plus tard/u); // « demain à … » si la fin tombe le lendemain (SALON-ACCES-23)
    await expect(pageB.locator("a[data-comment]")).toHaveCount(0);
    await captureB("salon-explication");
    expect(await axe(pageB)).toEqual([]);
    // Le pseudo de la créatrice est celui de son compte : refusé avant même de prendre une place
    // (vérifié par le serveur, sans salon), casse et sosies compris. L'unicité dans le salon
    // (« Déjà pris dans ce salon. ») ne se voit plus qu'après le clic « Entrer » (la place n'est
    // prise qu'alors, décision n° 6 du 6 décembre) : éprouvée plus bas avec le pseudo d'un invité.
    for (const v of [pseudoA, pseudoA.toUpperCase(), pseudoA.toLowerCase(), pseudoA.replace("L", "I")]) {
      await champ(pageB, "Pseudonyme pour cette discussion").fill(v);
      await bouton(pageB, "Entrer dans la discussion").click();
      await expect(pageB.getByText("Ce pseudo est déjà pris sur Shhgone. Choisissez-en un autre.")).toBeVisible({ timeout: 30_000 });
      await expect(fil(pageB)).toHaveCount(0);
    }
    // Invité : pas un mot réservé (ADMlN = admin, sosie compris) : refusé sur l'appareil (liste
    // publique du moteur), message propre depuis la campagne d'essais du 6 décembre.
    await champ(pageB, "Pseudonyme pour cette discussion").fill("ADMlN");
    await bouton(pageB, "Entrer dans la discussion").click();
    await expect(pageB.getByText("Ce pseudonyme est réservé.")).toBeVisible();
    // Accents permis (décision n° 27) : l'aide le dit.
    await expect(pageB.getByText("2\u202fà 24\u202flettres (accents permis), chiffres, - ou _. Vu seulement par les membres de la discussion.")).toBeVisible();
    await champ(pageB, "Pseudonyme pour cette discussion").fill(pseudoB);
    await bouton(pageB, "Entrer dans la discussion").click();
    await expect(fil(pageB)).toBeVisible();

    // --- Échanges -----------------------------------------------------------------------------------
    const t1 = `Bonjour depuis A ${r}`;
    await envoyer(page, t1);
    await expect(fil(pageB).locator("p.texte").getByText(t1, { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(bulle(pageB, t1)).toContainText(pseudoA);
    const t2 = `Réponse de B ${r} https://exemple.org/page`;
    await saisie(pageB).fill("en train…");
    await expect(zone(page).getByText(`${pseudoB} écrit…`)).toBeVisible({ timeout: 15_000 });
    // En-tête (9 décembre, H2) : « Hugo écrit… » à la place de « N en ligne ».
    await expect(page.locator("[data-salon-etat] [data-etat-ecrit]")).toHaveText(`${pseudoB} écrit…`);
    await saisie(pageB).fill("");
    // Réponse citée.
    await bulle(pageB, t1).getByRole("button", { name: "Actions du message" }).click();
    await bulle(pageB, t1).getByRole("menuitem", { name: "Répondre" }).click();
    await expect(pageB.getByText(`Réponse à ${pseudoA}`)).toBeVisible();
    await envoyer(pageB, t2);
    const chezA = bulle(page, `Réponse de B ${r}`);
    await expect(chezA).toBeVisible({ timeout: 30_000 });
    await expect(chezA.locator(".cite")).toContainText(t1); // bouton « Voir le message cité » (ou citation simple)
    // Lien https cliquable, sans aperçu, sans référent.
    const a = chezA.getByRole("link", { name: "https://exemple.org/page" });
    await expect(a).toHaveAttribute("rel", "noopener noreferrer");
    await expect(a).toHaveAttribute("referrerpolicy", "no-referrer");
    // Coches : « Vu » chez A quand B a vu le message (accusés groupés, 2,5 s).
    await expect(bulle(page, t1).locator(".coche")).toHaveText("Vu", { timeout: 30_000 });
    // Fiche « Infos » (v3 §14.2) : nos messages seulement, heure de chaque accusé par lecteur.
    await bulle(pageB, t1).getByRole("button", { name: "Actions du message" }).click();
    await expect(bulle(pageB, t1).getByRole("menuitem", { name: "Répondre" })).toBeVisible();
    await expect(bulle(pageB, t1).getByRole("menuitem", { name: "Infos" })).toHaveCount(0); // pas pour le message d'un autre
    await pageB.keyboard.press("Escape");
    await bulle(page, t1).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, t1).getByRole("menuitem", { name: "Infos", exact: true }).click();
    const fiche = page.getByRole("dialog", { name: "Infos du message" });
    await expect(fiche.getByText(/^Envoyé : \d{1,2} h \d{2}$/)).toBeVisible();
    await expect(fiche.locator("li").filter({ hasText: pseudoB }).locator("dd")).toHaveText([/^\d{1,2} h \d{2}$/, /^\d{1,2} h \d{2}$/]);
    await capture(page, "salon-infos");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(fiche).toHaveCount(0);
    // Réaction.
    await bulle(page, `Réponse de B ${r}`).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, `Réponse de B ${r}`).getByRole("button", { name: "Réagir 👍" }).click();
    await expect(bulle(pageB, `Réponse de B ${r}`).locator(".reactions")).toContainText("👍 1", { timeout: 30_000 });
    // Modification (auteur seulement), puis retrait pour tous.
    await bulle(page, t1).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, t1).getByRole("menuitem", { name: "Modifier" }).click();
    const t1b = `Bonjour corrigé ${r}`;
    await saisie(page).fill(t1b);
    await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(fil(pageB).locator("p.texte").getByText(t1b, { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(bulle(pageB, t1b)).toContainText("modifié");
    const t3 = `À retirer ${r}`;
    await envoyer(page, t3);
    await expect(fil(pageB).locator("p.texte").getByText(t3, { exact: true })).toBeVisible({ timeout: 30_000 });
    await bulle(page, t3).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, t3).getByRole("menuitem", { name: "Retirer pour tous" }).click();
    await page.getByRole("dialog", { name: "Retirer pour tous" }).getByRole("button", { name: "Retirer pour tous" }).click(); // confirmation
    await expect(fil(pageB).locator("p.texte").getByText(t3, { exact: true })).toHaveCount(0, { timeout: 30_000 });
    await expect(fil(pageB).getByText("Message retiré").first()).toBeVisible();
    // --- Pièces : une image affichée chez B, un document enregistré chez B ---------------
    const nomDoc = `notes-${r}.txt`;
    const contenuDoc = `Contenu repère du document ${r} `.repeat(50);
    const image = readFileSync(join(FICHIERS, "lac-gele.jpg"));
    await zone(page).locator('[data-joindre="document"]').setInputFiles([
      { name: `photo-${r}.jpg`, mimeType: "image/jpeg", buffer: image },
      { name: nomDoc, mimeType: "text/plain", buffer: Buffer.from(contenuDoc) },
    ]);
    // Image : déchiffrée et affichée d'office chez B (16 Mo au plus).
    await expect(fil(pageB).locator("img.img")).toHaveCount(1, { timeout: 60_000 });
    await expect(fil(pageB).getByText(nomDoc, { exact: true })).toBeVisible({ timeout: 60_000 });
    const telechargement = pageB.waitForEvent("download");
    await fil(pageB).locator("li").filter({ hasText: nomDoc }).getByRole("button", { name: "Enregistrer" }).click();
    const dl = await telechargement;
    expect(dl.suggestedFilename()).toBe(nomDoc);
    expect(readFileSync((await dl.path())!, "utf8")).toBe(contenuDoc);
    // Accusés de pièce (v3 §14.2) chez l'expéditrice : document « Téléchargé ». Photo « Ouvert »
    // seulement quand B l'ouvre dans la visionneuse (décision du propriétaire du 6 décembre,
    // campagne d'essais, n° 26) : la voir dans le fil ne suffit plus.
    await expect(fil(page).locator("li").filter({ hasText: nomDoc }).locator(".accuses")).toHaveText("Téléchargé", { timeout: 30_000 });
    const accusePhoto = fil(page).locator("li").filter({ hasText: `photo-${r}.jpg` }).locator(".accuses");
    await expect(accusePhoto.filter({ hasText: "Ouvert" })).toHaveCount(0); // aucun accusé tant que la photo n'est pas ouverte
    await fil(pageB).getByRole("button", { name: `Ouvrir photo-${r}.jpg dans la visionneuse` }).click();
    const vis = pageB.locator("[data-visionneuse]");
    await expect(vis).toBeVisible();
    await expect(vis.locator("img")).toBeVisible({ timeout: 30_000 });
    await expect(vis.getByRole("button", { name: "Enregistrer" })).toBeVisible();
    await vis.getByRole("button", { name: "Agrandir" }).click();
    await vis.getByRole("button", { name: "Fermer" }).click();
    await expect(vis).toBeHidden();
    await expect(accusePhoto).toHaveText("Ouvert", { timeout: 30_000 });
    // Texte trop long (§39.5) : refusé, proposé en fichier « message.txt », reçu chez A.
    const long = `Très long ${r} `.repeat(150);
    await saisie(pageB).fill(long);
    await zone(pageB).getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(pageB.getByText("Ce texte est trop long pour un message", { exact: false })).toBeVisible();
    await bouton(pageB, "Envoyer en fichier .txt").click();
    await expect(fil(page).getByText("message.txt", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(saisie(pageB)).toHaveValue("");
    // Silencieux (v3 §14.4) : 1 h, puis son réactivé ; dans le ⋮ (lot 4, 12 décembre).
    await expect(page.locator('[data-opt-notif="couper"]')).toHaveText("Mettre en sourdine");
    await option(page, "Mettre en sourdine");
    await bouton(page, "Pendant 1\u202fh").click();
    await expect(page.locator("[data-salon] .muet")).toBeVisible(); // cloche barrée sous le titre
    await expect(page.locator('[data-opt-notif="reactiver"]')).toHaveText("Réactiver le son");
    await option(page, "Réactiver le son");
    await expect(page.locator("[data-salon] .muet")).toHaveCount(0);
    // Écran « Fichiers » : les pièces, du plus récent au plus ancien ; bouton de l'en-tête, dans le
    // ⋮ sur téléphone (13 décembre).
    const fichiersB = pageB.locator("[data-salon-fichiers]");
    if (await fichiersB.isVisible()) await fichiersB.click();
    else await option(pageB, "Fichiers");
    await expect(pageB.getByRole("dialog").getByText(nomDoc, { exact: true })).toBeVisible();
    await captureB("salon-fichiers");
    // Sélection multiple (v3 §14.3) : une archive .zip faite sur l'appareil, sans compression.
    const dlg = pageB.getByRole("dialog");
    // Demande du 9 décembre (M) : filtres sur une ligne, plus de filtre par membre ; les cases
    // n'apparaissent qu'après « Sélectionner » ; « Télécharger » devient une coche une fois fait.
    await expect(dlg.getByRole("radiogroup").locator("label")).toHaveText(["Tout", "Photos", "Vidéos", "Docs"]);
    await expect(dlg.getByRole("checkbox")).toHaveCount(0);
    await expect(dlg.locator('[data-fichier-dl="a-faire"]')).toHaveCount(3);
    await dlg.getByRole("button", { name: "Sélectionner", exact: true }).click();
    await expect(dlg.getByRole("checkbox")).toHaveCount(3);
    await dlg.getByRole("button", { name: "Tout sélectionner", exact: true }).click();
    const zipDl = pageB.waitForEvent("download");
    await dlg.getByRole("button", { name: "Télécharger (3)", exact: true }).click();
    const archive = await zipDl;
    await expect(dlg.locator('[data-fichier-dl="fait"]')).toHaveCount(3);
    await expect(dlg.getByRole("checkbox")).toHaveCount(0);
    expect(archive.suggestedFilename()).toBe("salon.zip");
    const octetsZip = readFileSync((await archive.path())!);
    expect([...octetsZip.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(octetsZip.includes(Buffer.from(contenuDoc))).toBe(true); // stocké : octets tels quels
    expect(octetsZip.includes(Buffer.from(nomDoc))).toBe(true);
    await pageB.keyboard.press("Escape");
    // Album (v3 §14.3) : deux photos envoyées ensemble, en grille chez B ; chacune reste un message.
    await zone(page).locator('[data-joindre="document"]').setInputFiles([
      { name: `album-1-${r}.jpg`, mimeType: "image/jpeg", buffer: image },
      { name: `album-2-${r}.jpg`, mimeType: "image/jpeg", buffer: image },
    ]);
    await expect(fil(pageB).locator("li.msg.album img.img")).toHaveCount(2, { timeout: 60_000 });
    // Album : une grille ; le nom de l'auteur au plus une fois, au-dessus (début de série), jamais sur chaque photo.
    expect(await fil(pageB).locator("li.albums .auteur").count()).toBeLessThanOrEqual(1);
    await expect(fil(pageB).locator("li.msg.album .auteur")).toHaveCount(0);
    await fil(pageB).locator("li.msg.album").last().scrollIntoViewIfNeeded();
    await captureB("salon-album");
    // Appui long au doigt sur une photo de l'album : le menu du message (9 décembre, H1), fond
    // flouté, bulle nette ; pilule des réactions au-dessus, carte des actions dessous, dans l'écran.
    // Échap le ferme et rend le focus au ⋮. Choisir plusieurs pièces se fait dans « Fichiers » (M).
    const photo1 = fil(pageB).locator("li.msg.album").first().locator(".bulle");
    await expect.poll(() => fil(pageB).locator("li.msg.album img.img").evaluateAll((l) => l.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
    const b1 = (await photo1.boundingBox())!;
    const doigt = { pointerType: "touch", button: 0, isPrimary: true, clientX: b1.x + 12, clientY: b1.y + 12 };
    await photo1.dispatchEvent("pointerdown", doigt);
    const menuMsg = pageB.locator("[data-menu-msg]");
    await expect(menuMsg.getByRole("menu")).toBeVisible();
    await photo1.dispatchEvent("pointerup", doigt);
    await expect(menuMsg.getByRole("menuitem").first()).toHaveText("Répondre");
    await expect(menuMsg.getByRole("menuitem").first()).toBeFocused();
    await expect(menuMsg.getByRole("group", { name: "Réagir" }).getByRole("button", { name: "Réagir avec un autre émoji" })).toBeVisible();
    const vue = pageB.viewportSize()!;
    for (const boite of [await menuMsg.locator(".pilule").boundingBox(), await menuMsg.locator(".carte").boundingBox()]) {
      expect(boite!.x).toBeGreaterThanOrEqual(0);
      expect(boite!.y).toBeGreaterThanOrEqual(0);
      expect(boite!.x + boite!.width).toBeLessThanOrEqual(vue.width);
      expect(boite!.y + boite!.height).toBeLessThanOrEqual(vue.height);
    }
    await captureB("salon-menu-message");
    expect(await axe(pageB)).toEqual([]);
    await pageB.keyboard.press("Escape");
    await expect(menuMsg).toHaveCount(0);
    await expect(fil(pageB).locator("li.msg.album").first().locator("[data-plus]")).toBeFocused();

    // Captures (preuve) et audit d'accessibilité (WCAG 2.1 A et AA) des écrans du salon.
    await capture(page, "salon-conversation");
    await captureB("salon-conversation-invite");
    expect(await axe(page)).toEqual([]);
    // Participants : en ligne, pseudonymes, « vous ».
    if (!(await page.getByRole("dialog", { name: "Paramètres de la discussion" }).isVisible())) await option(page, "Paramètres de la discussion");
    await expect(page.getByText(pseudoB, { exact: true }).last()).toBeVisible();

    // --- règle d'effacement, code de vérification, destruction ----------------------------
    await page.locator("#salon-params label").filter({ has: page.getByRole("radio", { name: "1\u202fh", exact: true }) }).click();
    await expect(fil(pageB).getByText(`${pseudoA} a réglé l'effacement après lecture\u202f: 1\u202fh`)).toBeVisible({ timeout: 30_000 });
    // Un seul code, le même chez tous (décision du 12 décembre ; ⋮ → « Vérifier le chiffrement ») :
    // 5 groupes de 5 chiffres, marqué comparé sur l'appareil.
    await page.keyboard.press("Escape");
    await option(page, "Vérifier le chiffrement");
    const codeDe = (p: Page) => p.locator("[data-chiffrement] [data-code-salon]");
    await expect(codeDe(page)).toHaveText(/^\d{5}( \d{5}){4}$/);
    const codeChezA = (await codeDe(page).textContent())!.trim();
    await page.keyboard.press("Escape");
    if (await pageB.getByRole("dialog", { name: "Paramètres de la discussion" }).isVisible()) await pageB.keyboard.press("Escape");
    await option(pageB, "Vérifier le chiffrement");
    await expect(codeDe(pageB)).toHaveText(codeChezA);
    const marque = pageB.locator("[data-chiffrement]").getByRole("button", { name: "J'ai comparé ce code", exact: true });
    await expect(marque).toHaveAttribute("aria-pressed", "false");
    await marque.click();
    await expect(pageB.locator("[data-chiffrement]").getByRole("button", { name: "Code vérifié", exact: true })).toHaveAttribute("aria-pressed", "true");
    await captureB("salon-participants");
    expect(await axe(pageB)).toEqual([]);
    await pageB.keyboard.press("Escape");
    // Destruction : créateur seulement, dans ses Paramètres (D42-62) ; « Signaler cette discussion » :
    // membres seulement, dans le ⋮ (D42-63 ; lot 4, 12 décembre).
    await option(pageB, "Membres");
    const panneauB = pageB.getByRole("dialog", { name: "Membres" });
    await expect(panneauB.getByRole("button", { name: "Détruire la discussion" })).toHaveCount(0);
    await pageB.keyboard.press("Escape");
    await pageB.locator("[data-salon-options]").click();
    await expect(pageB.locator("#salon-options").getByRole("button", { name: "Signaler cette discussion", exact: true })).toBeVisible();
    await expect(pageB.locator("#salon-options").getByRole("button", { name: "Quitter et signaler" })).toHaveCount(0);
    await pageB.keyboard.press("Escape");
    await option(page, "Paramètres de la discussion");
    const panneauA = page.getByRole("dialog", { name: "Paramètres de la discussion" });
    await expect(panneauA.getByRole("button", { name: "Détruire la discussion" })).toBeVisible();
    await expect(panneauA.getByRole("button", { name: "Signaler cette discussion" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.locator("[data-salon-options]").click();
    await expect(page.locator("#salon-options").getByRole("button", { name: "Signaler cette discussion" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect(erreursB).toEqual([]);

    const cle = (l: string) => l.slice(l.lastIndexOf("#") + 2);
    // --- Preuve de membre (D41-26) : B recharge, rouvre le lien, retrouve SA place ------------------
    await pageB.reload();
    await pageB.goto(lien);
    await champ(pageB, "Mot de passe de la discussion").fill(mdp);
    await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
    await expect(fil(pageB)).toBeVisible({ timeout: 60_000 });
    await expect(titre(pageB, "Une discussion qui s'efface")).toHaveCount(0); // pas d'explication ni de pseudonyme à redonner
    // Message retiré, relu de la base de l'appareil : son talon redonne « Message retiré », jamais
    // son texte (journal.ts, apresRetrait ; décision du propriétaire du 6 décembre).
    await expect(fil(pageB).getByText("Message retiré").first()).toBeVisible({ timeout: 30_000 });
    await expect(fil(pageB).getByText(t3)).toHaveCount(0);
    const t4 =`Après rechargement ${r}`;
    await envoyer(pageB, t4);
    await expect(bulle(page, t4)).toContainText(pseudoB, { timeout: 30_000 });
    // Même place : une seule arrivée de B chez A, pas de « Participant 3 ».
    await expect(fil(page).getByText(`${pseudoB} a rejoint la discussion`)).toHaveCount(1);
    await expect(page.getByText("Participant 3")).toHaveCount(0);

    // --- Exclusion : B exclu, nouvelle invitation, C entre et lit ---------------
    // Participants : dans le panneau « Paramètres du salon » (souvent encore ouvert).
    const exclureB = page.getByRole("button", { name: `Exclure ${pseudoB}`, exact: true });
    if (!(await exclureB.isVisible())) await option(page, "Paramètres de la discussion");
    await exclureB.click();
    await page.getByRole("button", { name: "Exclure", exact: true }).last().click(); // confirmation
    await expect(titre(pageB, "Exclu de la discussion")).toBeVisible({ timeout: 30_000 }); // titre propre à l'exclusion (CONV-19)
    await expect(pageB.getByText("Vous avez été exclu de cette discussion.")).toBeVisible();
    // La nouvelle invitation : ⋮ → « Inviter » (et la carte « Invitez » du fil), dit par la confirmation.
    await expect(page.getByText(`${pseudoB} ne fait plus partie de la discussion. La nouvelle invitation est dans ⋮ → « Inviter ».`, { exact: true })).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await option(page, "Inviter");
    const invit = page.locator("[data-invitez=feuille]");
    await expect(invit.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val")).not.toHaveText(lien, { timeout: 30_000 });
    const lien2 = (await invit.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
    const mdp2 = (await invit.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
    expect(lien2).toMatch(/\/room#c[A-Za-z0-9_-]{43}$/);
    expect(lien2).not.toBe(lien);
    expect(mdp2).not.toBe(mdp);
    await capture(page, "salon-nouvelle-invitation");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(fil(page).getByText("L'invitation a changé", { exact: false })).toBeVisible({ timeout: 30_000 });
    // L'exclu, avec l'ancien lien et l'ancien mot de passe : plus rien.
    await pageB.goto(lien);
    await expect(titre(pageB, "Discussion introuvable")).toBeVisible({ timeout: 30_000 });
    ctxC = await autrePersonne(browser as Browser, info.project.use, "198.51.100.42");
    const pageC = await ctxC.newPage();
    const pseudoC = `Ines${r.slice(0, 3)}`;
    await pageC.goto(lien2);
    await champ(pageC, "Mot de passe de la discussion").fill(mdp2);
    await bouton(pageC, "Continuer").or(bouton(pageC, "Plus tard")).click();
    await expect(titre(pageC, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
    await champ(pageC, "Pseudonyme pour cette discussion").fill(pseudoC);
    await bouton(pageC, "Entrer dans la discussion").click();
    await expect(fil(pageC)).toBeVisible();
    const t5 = `Après exclusion ${r}`;
    await expect(fil(page).getByText(`${pseudoC} a rejoint la discussion`)).toBeVisible({ timeout: 60_000 });
    // Siège de B redonné à C : la ligne d’exclusion garde le nom de B.
    await expect(fil(page).getByText(`${pseudoB} ne fait plus partie de la discussion`)).toBeVisible();
    if (await page.getByRole("dialog", { name: "Paramètres de la discussion" }).isVisible()) await page.keyboard.press("Escape");
    await envoyer(page, t5);
    await expect(fil(pageC).locator("p.texte").getByText(t5, { exact: true })).toBeVisible({ timeout: 30_000 });

    // --- Exigence C-3 32 : la créatrice revient sans son lien de gestion (autre navigateur : ni
    // preuve), entre comme simple membre, colle son lien de gestion DANS la
    // conversation : rien n'est envoyé, elle retrouve ses droits ; l'ancienne page est délogée.
    ctxE = await autrePersonne(browser as Browser, info.project.use, "198.51.100.43");
    const pageE = await ctxE.newPage();
    const pseudoE = `Lea${r.slice(4, 8)}x`;
    await pageE.goto(lien2);
    await champ(pageE, "Mot de passe de la discussion").fill(mdp2);
    await bouton(pageE, "Continuer").or(bouton(pageE, "Plus tard")).click();
    await expect(titre(pageE, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
    // Unicité dans le salon (pseudo d'un invité présent, pas d'un compte) : refus après le clic
    // « Entrer » (décision n° 6), casse et sosie compris ; rien n'est annoncé.
    for (const v of [pseudoC, pseudoC.toUpperCase(), pseudoC.replace("I", "l")]) {
      await champ(pageE, "Pseudonyme pour cette discussion").fill(v);
      await bouton(pageE, "Entrer dans la discussion").click();
      await expect(pageE.getByText("Déjà pris dans cette discussion.")).toBeVisible({ timeout: 30_000 });
      await expect(fil(pageE)).toHaveCount(0);
    }
    await champ(pageE, "Pseudonyme pour cette discussion").fill(pseudoE);
    await bouton(pageE, "Entrer dans la discussion").click();
    await expect(fil(pageE)).toBeVisible();
    await expect(fil(page).getByText(`${pseudoE} a rejoint la discussion`)).toBeVisible({ timeout: 60_000 });
    // Simple membre : « Membres » (les Paramètres de la discussion sont au créateur).
    await option(pageE, "Membres");
    await pageE.getByText("Vous avez créé cette discussion\u202f?").click();
    await expect(pageE.getByText("Vous êtes revenu sans votre lien de gestion\u202f: vous ne pouvez plus exclure ni changer l'invitation. Collez votre lien de gestion pour retrouver ces droits.")).toBeVisible();
    await expect(pageE.getByRole("button", { name: `Exclure ${pseudoC}`, exact: true })).toHaveCount(0);
    await pageE.keyboard.press("Escape");
    // Collé dans la saisie : vidée aussitôt, rien envoyé, choix proposé.
    await saisie(pageE).fill(`mon lien ${gestion}`);
    await expect(saisie(pageE)).toHaveValue("");
    await expect(pageE.getByText("Vous avez collé un lien de gestion. Il n'a pas été envoyé", { exact: false })).toBeVisible();
    await capture(pageE, "salon-lien-gestion-colle");
    expect(await axe(pageE)).toEqual([]);
    await bouton(pageE, "Retrouver mes droits de créateur").click();
    await expect(pageE.getByText("Vous avez retrouvé vos droits de créateur.")).toBeVisible({ timeout: 30_000 });
    // L'ancienne page de la créatrice est délogée ; la nouvelle a les droits (exclure C).
    await expect(titre(page, "Ouverte ailleurs")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Votre place de créateur a été reprise", { exact: false })).toBeVisible();
    // Restes, point 3 : S_gestion encore en mémoire de l'onglet de A → « Détruire le salon » proposé.
    await expect(bouton(page, "Détruire la discussion")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Pour détruire la discussion, ouvrez votre lien de gestion", { exact: false })).toHaveCount(0);
    await capture(page, "salon-fin-deloge");
    expect(await axe(page)).toEqual([]);
    if (!(await pageE.getByRole("dialog", { name: "Paramètres de la discussion" }).isVisible())) await option(pageE, "Paramètres de la discussion");
    await expect(pageE.getByRole("button", { name: `Exclure ${pseudoC}`, exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(pageE.getByText("Vous avez créé cette discussion\u202f?")).toHaveCount(0);
    if (await pageE.getByRole("dialog", { name: "Paramètres de la discussion" }).isVisible()) await pageE.keyboard.press("Escape");
    const t6 = `Créatrice de retour ${r}`;
    await envoyer(pageE, t6);
    await expect(fil(pageC).locator("p.texte").getByText(t6, { exact: true })).toBeVisible({ timeout: 30_000 });
    // Le lien collé n'est arrivé chez personne.
    await expect(fil(pageC).getByText(cle(gestion), { exact: false })).toHaveCount(0);

    // --- Le serveur ne voit rien (test bloquant, étendu au salon par l'interface) -------------------
    const reperes = [
      needle("texte 1", t1),
      needle("texte 1 modifié", t1b),
      needle("texte 2", `Réponse de B ${r}`),
      needle("texte retiré", t3),
      needle("nom du document", nomDoc),
      needle("nom de la photo", `photo-${r}.jpg`),
      needle("contenu du document", contenuDoc.slice(0, 60)),
      needle("début de la photo (après les tables JPEG)", new Uint8Array(image.subarray(700, 764))),
      needle("pseudo A", pseudoA),
      needle("pseudo B", pseudoB),
      needle("pseudo C", pseudoC),
      needle("mot de passe du salon", mdp),
      needle("nouveau mot de passe", mdp2),
      needle("nouvelle clé du lien (base64url)", cle(lien2)),
      needle("nouvelle clé du lien (octets)", new Uint8Array(Buffer.from(cle(lien2), "base64url"))),
      needle("texte après rechargement", t4),
      needle("texte après exclusion", t5),
      needle("pseudo E", pseudoE),
      needle("texte de la créatrice revenue", t6),
      needle("texte long envoyé en .txt", long.slice(0, 60)),
      needle("clé du lien (base64url)", cle(lien)),
      needle("lien de gestion (base64url)", cle(gestion)),
      needle("clé du lien (octets)", new Uint8Array(Buffer.from(cle(lien), "base64url"))),
      needle("secret de gestion (octets)", new Uint8Array(Buffer.from(cle(gestion), "base64url"))),
    ];
    const dir = shh.server.dataDir;
    expect(scanDir(dir, reperes)).toEqual([]);
    // Ce qui est parti, même ignoré par le serveur. Le pseudo de A est celui de son compte : lui seul y va en clair.
    const interdits = reperes.filter((n) => n.label !== "pseudo A");
    expect(envois.flatMap((e) => findIn(e.data, interdits).map((l) => `${e.label} : ${l}`))).toEqual([]);
    expect(envois.some((e) => e.label === "trame") && envois.some((e) => e.label.endsWith("/api/rooms/join"))).toBe(true); // témoins
    // Lien de gestion ouvert SEUL (32), dans un autre navigateur : il ne fait entrer
    // personne, dit l'état du salon, propose de le détruire (confirmation annulée ici).
    const ctxD: BrowserContext = await autrePersonne(browser as Browser, info.project.use, "198.51.100.44");
    try {
      const pageD = await ctxD.newPage();
      await pageD.goto(gestion);
      await expect(titre(pageD, "Lien de gestion")).toBeVisible({ timeout: 30_000 });
      expect(pageD.url()).toBe(shh.origin + "/room");
      await expect(pageD.getByText("Personnes dans la discussion\u202f: 2", { exact: false })).toBeVisible();
      await expect(fil(pageD)).toHaveCount(0);
      expect(await axe(pageD)).toEqual([]);
      await bouton(pageD, "Détruire la discussion").first().click();
      await bouton(pageD, "Annuler").click(); // confirmation ouverte, puis annulée
      await expect(bouton(pageD, "Détruire la discussion")).toBeVisible();
      // Destruction refusée par le serveur (429, ici à chaque essai) : l'erreur est dite avec
      // « Réessayer », jamais « détruit » ; le salon continue (la créatrice le détruit plus bas).
      await pageD.route("**/api/rooms/destroy", (route) => route.fulfill({ status: 429, contentType: "application/json", headers: { "Retry-After": "1" }, body: JSON.stringify({ error: "limit" }) }));
      await bouton(pageD, "Détruire la discussion").first().click();
      await pageD.getByRole("button", { name: "Détruire la discussion" }).last().click(); // confirmation
      await expect(pageD.locator("[data-detruire-echec]")).toHaveText("La destruction n'a pas abouti. Réessayez.");
      await bouton(pageD, "Réessayer").click();
      await expect(pageD.locator("[data-detruire-echec]")).toHaveText("La destruction n'a pas abouti. Réessayez.");
      await expect(titre(pageD, "Lien de gestion")).toBeVisible();
      await expect(pageD.getByText("Cette discussion a été détruite.", { exact: false })).toHaveCount(0);
    } finally {
      await ctxD.close();
    }
    // Destruction par la créatrice délogée, depuis son écran de fin : seul
    // J_gestion part ; fin chez C et E, plus rien sur le disque.
    await bouton(page, "Détruire la discussion").first().click();
    await page.getByRole("button", { name: "Détruire la discussion" }).last().click(); // confirmation
    await expect(page.getByText("Cette discussion a été détruite.", { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(bouton(page, "Reprendre la main ici")).toHaveCount(0);
    await expect(titre(pageC, "Conversation terminée")).toBeVisible({ timeout: 30_000 });
    await expect(pageC.getByText("Cette discussion a été détruite.", { exact: false })).toBeVisible();
    await capture(pageC, "salon-fin");
    await expect(titre(page, "Conversation terminée")).toBeVisible({ timeout: 30_000 });
    await expect(titre(pageE, "Conversation terminée")).toBeVisible({ timeout: 30_000 });
    expect(scanDir(dir, reperes)).toEqual([]);
    await shh.server.stop();
    expect(scanDir(dir, reperes)).toEqual([]);
    expect(findIn(shh.server.stdout(), [needle("témoin", "SHH_LISTENING")])).toEqual(["témoin"]);
    expect(findIn(shh.server.stdout(), reperes)).toEqual([]);
    expect(findIn(shh.server.stderr(), reperes)).toEqual([]);
  } finally {
    await ctxC?.close();
    await ctxE?.close();
    await ctxB.close();
  }
});
