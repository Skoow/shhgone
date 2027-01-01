// « Mon compte » de secours, PAR L'INTERFACE, sur le vrai serveur et le site publié (web/dist).
// Compte créé par HTTP comme dans l'app, puis ouvert ici (compte-helpers.ts). Chaque test a son
// serveur neuf. Couvert : clé de récupération, passkey créée ici, connexion en un
// geste, session gardée au rechargement, « Se déconnecter », autre sortie PRF (clé demandée une fois,
// enveloppe ajoutée), passkey sans PRF, téléphone déconnecté puis reconnecté par le code, passkey retirée, nouvelle clé,
// pseudo, export, suppression, bannissement, anti-robot ; et « le serveur ne voit rien » vu du
// navigateur : sorties PRF, clé de récupération et pseudo affiché, ni dans le dossier de données, ni
// dans les sorties du serveur, ni dans une requête.
// WebKit : aucun authentificateur virtuel (CDP) ; essai à la main sur iPhone et Mac (R14).
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { findIn, needle, scanDir, type Needle } from "../e2e/scan";
import { appOuverte, authentificateur, autreTelephone, ecrireBase, bouton, champ, compteDeLApp, confirmerSuppression, connecter, deconnecter, deuxPreuves, ouvrirCompte, ouvrirParCle, repondre, saisirCle, sansPasskey, retirerPasskey, prouverCle, seConnecter, test as avecCompte, titre } from "./compte-helpers";
import { capture, expect } from "./fixtures";

const test = avecCompte.extend<{ requetes: { url: string; headers: Record<string, string>; body: string }[] }>({
  // Toutes les requêtes /api/ du contexte.
  requetes: async ({ context }, use) => {
    const l: { url: string; headers: Record<string, string>; body: string }[] = [];
    context.on("request", (r: Request) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) l.push({ url: r.url(), headers: r.headers(), body: r.postData() ?? "" });
    });
    await use(l);
  },
});
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });
test.skip(({ browserName }) => browserName !== "chromium", "authentificateur virtuel WebAuthn : Chromium seulement");
test.setTimeout(180_000);

/**
 * Crochet de test (avant le site) : relève les sorties PRF rendues à la page ; `masque` : la même
 * passkey rend une AUTRE sortie PRF (XOR), comme le trousseau iCloud en QR ou sous une autre
 * version d'iOS (conception §4, R6). Rien n'est changé d'autre.
 */
async function crochetPrf(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const w = window as unknown as { __prf: string[]; __masque: boolean };
    // Gardées pour l'onglet (sessionStorage) : chaque page rechargée repart de là.
    w.__prf = JSON.parse(sessionStorage.getItem("test-prf") ?? "[]") as string[];
    w.__masque = sessionStorage.getItem("test-masque") === "1";
    const c = navigator.credentials;
    if (!c) return;
    const enrober = (f: typeof c.get) =>
      async function (this: CredentialsContainer, o?: CredentialRequestOptions) {
        const cred = (await f.call(c, o)) as PublicKeyCredential | null;
        if (!cred) return cred;
        const g = cred.getClientExtensionResults.bind(cred);
        const r = g() as { prf?: { results?: { first?: ArrayBuffer } } };
        const first = r.prf?.results?.first;
        if (first) {
          const b = new Uint8Array(first.slice(0));
          if (w.__masque) for (let i = 0; i < b.length; i++) b[i] = b[i]! ^ 0x5a;
          w.__prf.push(btoa(String.fromCharCode(...b)));
          sessionStorage.setItem("test-prf", JSON.stringify(w.__prf));
          r.prf!.results!.first = b.buffer;
        }
        cred.getClientExtensionResults = () => r as AuthenticationExtensionsClientOutputs;
        return cred;
      };
    c.get = enrober(c.get) as typeof c.get;
    c.create = enrober(c.create as unknown as typeof c.get) as unknown as typeof c.create;
  });
}

/** Toutes les formes de la clé de récupération (affichée, collée, minuscules). */
const formesCle = (c: string): Needle[] => [needle("clé (groupée)", c), needle("clé (texte)", c.replaceAll("-", "")), needle("clé (minuscules)", c.toLowerCase()), needle("clé (minuscules, texte)", c.replaceAll("-", "").toLowerCase())];
const sortiesPrf = async (page: Page): Promise<Needle[]> => ((await page.evaluate(() => (window as unknown as { __prf: string[] }).__prf)) ?? []).map((b, i) => needle(`sortie PRF ${i}`, new Uint8Array(Buffer.from(b, "base64"))));

test("clé de récupération, passkey créée ici ; connexion en un geste, session gardée au rechargement, oubliée par « Se déconnecter »", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  const c = await ouvrirCompte(page, shh, "Zoe");
  await expect(page.locator("[data-pseudo-lu]")).toContainText(c.pseudo);
  await page.reload();
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
  await deconnecter(page);
  await page.goto(shh.origin + "/account");
  await expect(titre(page, "Se connecter")).toBeVisible();
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  // Aucune requête ne porte une sortie PRF, la clé de récupération ni le pseudo tel qu'affiché.
  const prf = await sortiesPrf(page);
  expect(prf.length).toBeGreaterThanOrEqual(2);
  expect(requetes.some((r) => r.url.endsWith("/api/account/recovery"))).toBe(true);
  for (const r of requetes) {
    expect(r.body, r.url).not.toMatch(/"results"|hmacGetSecret/);
    expect(findIn(Buffer.from(`${r.url} ${JSON.stringify(r.headers)} ${r.body}`), [...prf, ...formesCle(c.cle), needle("pseudo affiché", c.pseudo)]), r.url).toEqual([]);
  }
});

test("autre sortie PRF de la même passkey : clé demandée une fois, enveloppe ajoutée ; connexion suivante sans la clé", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  const c = await ouvrirCompte(page, shh, "Ana");
  await deconnecter(page);
  await page.evaluate(() => sessionStorage.setItem("test-masque", "1"));
  const recup = () => requetes.filter((r) => r.url.endsWith("/api/account/recovery")).length;
  const avant = recup();
  expect(await connecter(page, shh.origin)).toBe("cle");
  await expect(page.locator("[data-repli]")).toHaveText("Cet appareil ne permet pas d'ouvrir tes données avec cette passkey. Entre ta clé de récupération une fois : cet appareil s'en souviendra.");
  await champ(page, "Clé de récupération").fill(c.cle);
  await bouton(page, "Ouvrir").click();
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
  const poses = () => requetes.filter((r) => r.url.endsWith("/api/account/passkeys/envelope")).length;
  expect(poses()).toBe(1);
  await deconnecter(page);
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  expect(poses()).toBe(1);
  // La clé est vérifiée sur l'appareil : aucune requête de récupération, qui fermerait la session.
  expect(recup()).toBe(avant);
});

test("passkey sans PRF : session rouverte au rechargement sans clé ; « Se déconnecter » efface la clé locale, elle est redemandée", async ({ page, shh }) => {
  const c = await ouvrirCompte(page, shh, "Max", false);
  await page.reload();
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
  await deconnecter(page);
  expect(await connecter(page, shh.origin)).toBe("cle");
  await champ(page, "Clé de récupération").fill(c.cle);
  await bouton(page, "Ouvrir").click();
  await expect(page.locator("[data-cle-locale]")).toContainText(/s'ouvrent grâce à une clé gardée ici/);
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
});

test("autre navigateur : le premier est fermé ; l'ancienne passkey retirée, nouvelle clé ; l'ancienne clé ne sert plus", async ({ page, shh, browser }, info) => {
  const c = await ouvrirCompte(page, shh, "Leo");
  const ctx = await browser.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const p2 = await ctx.newPage();
    await authentificateur(p2);
    await p2.goto(shh.origin + "/account/sign-in");
    await p2.getByRole("link", { name: "J'ai ma clé de récupération" }).click();
    await champ(p2, "Clé de récupération").fill("ABCD-EFGH");
    await bouton(p2, "Ouvrir").click();
    await expect(p2.getByText("Il manque 24 caractères.")).toBeVisible();
    await saisirCle(p2, shh.origin, c.cle.toLowerCase().replaceAll("-", " "));
    // La passkey créée ici attend l'accord du téléphone.
    await sansPasskey(p2);
    const pks = p2.locator("[data-passkeys] > li");
    const ajouter = p2.locator("[data-passkey-ajouter]");
    await ajouter.click();
    await expect(p2.locator('[data-demande="attente"]')).toContainText("Ajout d'une passkey", { timeout: 30_000 });
    await capture(p2, "demande-passkey");
    await repondre(shh, c, true);
    await expect(p2.locator('[data-demande="prete"]')).toBeVisible({ timeout: 40_000 });
    await p2.locator("[data-demande-faire]").click();
    await capture(p2, "passkey-ajout");
    await bouton(p2, "Créer la passkey").click();
    await expect(pks).toHaveCount(3, { timeout: 30_000 });
    // Et vaut celle du téléphone (compte-helpers.ts).
    await ecrireBase(shh, "UPDATE passkeys SET seule = 0");
    await page.reload();
    await expect(titre(page, "Se connecter")).toBeVisible({ timeout: 30_000 });

    // Trois passkeys (app, premier navigateur, celui-ci) : l'une se retire, session récente (clé).
    await expect(pks).toHaveCount(3);
    await retirerPasskey(p2, "App");
    await deuxPreuves(p2);
    await p2.locator("[data-demande-faire]").click();
    await expect(pks).toHaveCount(2, { timeout: 30_000 });

    // Nouvelle clé, proposée après usage (Q10).
    await p2.locator('[data-ouvre="cle"]').click();
    await bouton(p2, "Créer une nouvelle clé").click();
    await expect(p2.locator("[data-cle] .g")).toHaveCount(8, { timeout: 30_000 });
    await capture(p2, "cle-nouvelle");
    const nouvelle = (await p2.locator("[data-cle] .g").allTextContents()).join("-");
    expect(nouvelle).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    await bouton(p2, "Copier").click(); // « Je l'ai notée » attend la clé copiée ou téléchargée
    await bouton(p2, "Je l'ai notée").click();
    const label = (await p2.locator("label").filter({ hasText: "Tape le groupe" }).textContent())!;
    await p2.getByLabel(label.trim(), { exact: true }).fill(nouvelle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
    await bouton(p2, "Enregistrer la nouvelle clé").click();
    await expect(p2.getByText("Nouvelle clé enregistrée. L'ancienne ne sert plus.").first()).toBeVisible({ timeout: 30_000 });
    // Deux entrées d'historique (l'écran et la garde de la clé) : « Précédent » ne quitte pas la page Compte.
    await p2.locator("[data-compte-retour]").click();
    await expect(titre(p2, "Mon compte")).toHaveCount(1);
    await deconnecter(p2);
    await p2.goto(shh.origin + "/account/recovery");
    await champ(p2, "Clé de récupération").fill(c.cle);
    await bouton(p2, "Ouvrir").click();
    await expect(p2.getByText("Cette clé de récupération n'ouvre aucun compte.")).toBeVisible({ timeout: 30_000 });
  } finally {
    await ctx.close();
  }
});

const bloc = (page: Page) => page.locator("[data-telephone]");
const demanderDeconnexion = async (page: Page) => {
  await bloc(page).locator("[data-telephone-fermer]").click();
  await page.locator("[data-telephone-confirmer]").click();
};

// D42-225 : téléphone volé, clé et passkey ensemble : tout de suite ; il ne revient que par le code du site.
test("« Ton téléphone », deux preuves : déconnecté aussitôt, il ne revient que par le code affiché ; le nouveau ferme l'ancien", async ({ page, shh }) => {
  const c = await ouvrirCompte(page, shh, "Tel");
  const b = bloc(page);
  await expect(b.locator("[data-telephone-etat]")).toContainText("Connecté depuis");
  await demanderDeconnexion(page);
  await deuxPreuves(page);
  expect(await appOuverte(shh, c.session)).toBe(true);
  await capture(page, "demande-prete");
  await b.locator("[data-demande-faire]").click();
  await expect(b.locator("[data-telephone-etat]")).toContainText("Aucun téléphone connecté", { timeout: 30_000 });
  await capture(page, "telephone-deconnecte");
  expect(await appOuverte(shh, c.session)).toBe(false);

  const entrer = await autreTelephone(shh, c);
  expect((await entrer("00000000")).status).toBe(403);
  await b.locator("[data-telephone-connecter]").click();
  const code = page.locator("[data-telephone-code]");
  await expect(code).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500); // la feuille finit de s'ouvrir
  await capture(page, "telephone-code");
  const n = await entrer((await code.textContent())!.replace(/\D/g, ""));
  expect(n.status).toBe(200);
  await expect(code).toHaveCount(0, { timeout: 30_000 }); // le site voit entrer le téléphone
  await expect(b.locator("[data-telephone-etat]")).toContainText("Connecté depuis");

  await expect(page.locator("[data-message]")).toHaveText("Téléphone connecté.");
  const suivant = await autreTelephone(shh, c);
  await b.locator("[data-telephone-connecter]").click();
  await expect(code).toBeVisible({ timeout: 30_000 });
  const d = await suivant((await code.textContent())!.replace(/\D/g, ""));
  expect(d.status).toBe(200);
  expect([await appOuverte(shh, n.corps.session), await appOuverte(shh, d.corps.session)]).toEqual([false, true]);
});

// Ordinateur sans la passkey : la clé seule.
test("une seule preuve : la demande attend le téléphone, s'annule ; refusée, le site se ferme et la clé est à changer ; acceptée, elle se fait", async ({ page, shh }) => {
  const c = await compteDeLApp(shh, `Une${randomBytes(3).toString("hex")}`);
  await saisirCle(page, shh.origin, c.cle);
  await sansPasskey(page);
  await bloc(page).locator("[data-telephone-fermer]").click();
  await capture(page, "telephone-deconnecter");
  await page.locator("[data-telephone-confirmer]").click();
  await expect(bloc(page).locator('[data-demande="attente"]')).toContainText("Sans réponse, c'est accordé le", { timeout: 30_000 });
  await capture(page, "telephone-demande");
  expect(await appOuverte(shh, c.session)).toBe(true);
  await bloc(page).locator("[data-demande-annuler]").click();
  await expect(bloc(page).locator("[data-demande]")).toHaveCount(0);

  await demanderDeconnexion(page);
  await expect(bloc(page).locator("[data-demande]")).toBeVisible({ timeout: 30_000 });
  await repondre(shh, c, false);
  // Vu tout seul, sans recharger.
  await expect(page.locator("[data-session-fermee]")).toContainText("Ton téléphone a refusé la demande", { timeout: 30_000 });
  await capture(page, "session-refusee");
  await saisirCle(page, shh.origin, c.cle);
  await sansPasskey(page);
  await expect(page.locator('[data-ouvre="cle"]')).toContainText("À changer");
  await page.locator('[data-ouvre="cle"]').click();
  await expect(page.getByText("Ton téléphone a refusé une demande faite avec cette clé.")).toBeVisible();
  await capture(page, "cle-a-changer");
  await page.goBack(); // « Précédent » revient à la page Compte

  await demanderDeconnexion(page);
  await expect(bloc(page).locator("[data-demande]")).toBeVisible({ timeout: 30_000 });
  await repondre(shh, c, true);
  expect(await appOuverte(shh, c.session)).toBe(false);
  await expect(bloc(page).locator("[data-telephone-etat]")).toContainText("Aucun téléphone connecté", { timeout: 20_000 });
});

// Demande du propriétaire (30 décembre 2026) : téléphone perdu, sa passkey retirée, plus aucune passkey ; le nouveau téléphone
// entre par la clé de récupération et le code du site ; puis le compte se supprime sans passkey.
test("téléphone perdu : déconnecté avec sa passkey, la seule ; la clé ouvre toujours le compte, et suffit à le supprimer", async ({ page, shh }) => {
  const c = await compteDeLApp(shh, `Per${randomBytes(3).toString("hex")}`);
  await saisirCle(page, shh.origin, c.cle);
  await sansPasskey(page);
  await expect(page.locator("[data-telephone-nom]")).toHaveText("Google Pixel 9");
  await expect(page.locator("[data-telephone-versions]")).toHaveText("Android 16 · Shhgone 1.2.0");
  await capture(page, "compte");
  await bloc(page).locator("[data-telephone-fermer]").click();
  await page.locator("[data-telephone-passkey]").check();
  await page.locator("[data-telephone-confirmer]").click();
  await expect(bloc(page).locator('[data-demande="attente"]')).toContainText("retrait de sa passkey", { timeout: 30_000 });
  // 24 h passent : le serveur le fait lui-même.
  await ecrireBase(shh, "UPDATE attentes SET fin = 60");
  await expect(bloc(page).locator("[data-telephone-etat]")).toContainText("Aucun téléphone connecté", { timeout: 90_000 });
  await expect(page.locator("[data-passkeys-aucune]")).toBeVisible({ timeout: 30_000 });
  expect(await appOuverte(shh, c.session)).toBe(false);
  await capture(page, "sans-passkey");
  await deconnecter(page);
  await saisirCle(page, shh.origin, c.cle);
  await sansPasskey(page, true);
  await page.reload(); // session plus récente : la clé est redemandée, elle seule
  await page.locator("[data-supprimer-compte]").click();
  await capture(page, "supprimer");
  await confirmerSuppression(page);
  await expect(page.locator("[data-preuve]")).toBeVisible();
  await expect(page.locator("[data-preuve-passkey]")).toHaveCount(0);
  await capture(page, "confirmer-cle");
  await prouverCle(page, c.cle);
  await expect(titre(page, "Compte supprimé.")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-passkey-gestionnaire]")).toHaveCount(0);
  await capture(page, "supprime");
});

test("clé en cours de création : « Précédent » et le retour demandent, une fois ; ensuite « Précédent » marche comme avant", async ({ page, shh }) => {
  await ouvrirCompte(page, shh, "Pre");
  await ecrireBase(shh, "UPDATE appareils SET coupe = 1");
  let questions = 0;
  let quitter = false;
  page.on("dialog", (d) => (questions++, quitter ? d.accept() : d.dismiss()));
  const compte = page.locator("[data-profil]");
  const nouvelle = async () => {
    await page.locator('[data-ouvre="cle"]').click();
    await bouton(page, "Créer une nouvelle clé").click();
    await expect(page.locator("[data-cle] .g")).toHaveCount(8, { timeout: 30_000 });
  };
  await nouvelle();
  await page.goBack().catch(() => undefined);
  await expect(page.locator("[data-cle] .g")).toHaveCount(8);
  expect(questions).toBe(1);
  quitter = true;
  await page.goBack().catch(() => undefined);
  await expect(compte).toBeVisible();
  expect(questions).toBe(2);
  await nouvelle();
  await page.locator("[data-compte-retour]").click();
  await expect(compte).toBeVisible();
  expect(questions).toBe(3);
  // Plus aucune entrée de trop : l'écran suivant s'ouvre et se ferme par « Précédent », la page reste.
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => [history.state?.shhCouche ?? 0, history.state?.shhStay ?? false])).toEqual([0, false]);
  await page.locator("[data-supprimer-compte]").click();
  await expect(titre(page, "Supprimer mon compte")).toBeVisible();
  await page.goBack();
  await expect(compte).toBeVisible();
  await expect(page).toHaveURL(/\/account$/u);
});

test("« Vérifier ma clé » : comparée sur l'appareil, jamais envoyée ; mal recopiée, refusée", async ({ page, shh, requetes }) => {
  const c = await ouvrirCompte(page, shh, "Rap");
  // La clé vient de servir : rien à vérifier, seule une nouvelle est proposée. Ouvert par la passkey : la vérifier revient.
  await page.locator('[data-ouvre="cle"]').click();
  await expect(bouton(page, "Créer une nouvelle clé")).toBeVisible();
  await expect(bouton(page, "Vérifier ma clé")).toHaveCount(0);
  await page.locator("[data-compte-retour]").click();
  await deconnecter(page);
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  requetes.length = 0;
  await page.locator('[data-ouvre="cle"]').click();
  await bouton(page, "Vérifier ma clé").click();
  await champ(page, "Clé de récupération").fill((c.cle[0] === "A" ? "B" : "A") + c.cle.slice(1));
  await bouton(page, "Vérifier").click();
  await expect(page.locator("main [aria-invalid=true]")).toBeVisible();
  await expect(page.locator("[data-cle-verifiee]")).toHaveCount(0);
  await champ(page, "Clé de récupération").fill(c.cle.toLowerCase());
  await bouton(page, "Vérifier").click();
  await expect(page.locator("[data-cle-verifiee]")).toHaveText("Clé vérifiée\u202f: elle ouvre bien ton compte.", { timeout: 30_000 });
  expect(requetes.some((r) => r.url.endsWith("/api/account/recovery/envelope"))).toBe(true);
  for (const r of requetes) expect(findIn(Buffer.from(r.body), formesCle(c.cle)), r.url).toEqual([]);
});

test("bouton occupé : rien ne bouge (un double appui ne tombe pas sur le bouton voisin)", async ({ page, shh }) => {
  await ouvrirCompte(page, shh, "Noa");
  await deconnecter(page);
  await connecter(page, shh.origin);
  await page.reload(); // session plus récente : une passkey est demandée, donc une requête
  await expect(titre(page, "Mon compte")).toBeVisible();
  await page.locator('[data-ouvre="cle"]').click();
  await page.route("**/api/**", () => undefined); // réseau figé
  const b = bouton(page, "Créer une nouvelle clé");
  const avant = await b.boundingBox();
  await b.click();
  await expect(b).toHaveAttribute("aria-busy", "true");
  expect(await b.boundingBox()).toEqual(avant);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// JPEG de 8 × 8 points.
const PHOTO = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCEAeon/9k=";

test("photo de profil : montrée en haut et sur Mon compte, sans refus de la CSP", async ({ page, shh }) => {
  await authentificateur(page);
  const c = await compteDeLApp(shh, `Lou${randomBytes(3).toString("hex")}`, Buffer.from(PHOTO, "base64"));
  await ouvrirParCle(page, shh, c.cle);
  const photos = page.locator('.av img[src^="blob:"]');
  await expect(photos).toHaveCount(2);
  for (const p of await photos.all()) await expect(p).toHaveJSProperty("naturalWidth", 8);
});

test("nom et photo : rien à modifier sur le site, et le serveur refuse à sa session de les écrire", async ({ page, shh }) => {
  await ouvrirCompte(page, shh, "Eva");
  await expect(page.locator("[data-profil] button, [data-profil] input")).toHaveCount(0);
  const jeton = page.waitForRequest((r) => r.url().endsWith("/api/account") && r.headers()["x-shh-session"] !== undefined);
  await page.reload();
  const session = (await jeton).headers()["x-shh-session"]!;
  // Coffre bien formé (taille, sorte, version) : c'est la session qui est refusée.
  const coffre = (sorte: string) => ({ if_gen: 1, blob: Buffer.concat([Buffer.from(sorte), Buffer.from([0, 0, 0, 0, 0, 0, 0, 2]), Buffer.alloc(4096 + 45 - 17)]).toString("base64url") });
  const nom = { p_canon: "zoe", pseudo: "zoe" };
  for (const [method, route, corps] of [["PUT", "vault/profile", coffre("SHH-PROF1")], ["PUT", "vault/private", coffre("SHH-ACCT1")], ["POST", "username", nom], ["POST", "username/check", nom]] as const) {
    const r = await page.evaluate(
      async ([method, route, session, corps]) => {
        const r = await fetch(`/api/account/${route}`, { method, headers: { "Content-Type": "application/json", "X-Shh-Session": session }, body: corps });
        return [r.status, ((await r.json()) as { error: string }).error];
      },
      [method, route, session, JSON.stringify(corps)] as const,
    );
    expect(r, route).toEqual([403, "sorte"]);
  }
});

test("suppression par la clé et la passkey ; la passkey n'ouvre plus rien ; le serveur ne voit rien", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  const c = await ouvrirCompte(page, shh, "Ines");
  const reperes = [...(await sortiesPrf(page)), ...formesCle(c.cle), needle("pseudo affiché", c.pseudo)];
  expect(reperes.length).toBeGreaterThan(5);
  const dir = shh.server.dataDir;
  expect(scanDir(dir, reperes)).toEqual([]);
  expect(scanDir(dir, [needle("h", c.h)]).length).toBeGreaterThan(0); // témoin
  await page.locator("[data-supprimer-compte]").click();
  await confirmerSuppression(page);
  await deuxPreuves(page);
  await page.locator("[data-demande-faire]").click();
  await confirmerSuppression(page);
  await expect(titre(page, "Compte supprimé.")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-passkey-gestionnaire]")).toContainText(`Supprime aussi la passkey « ${c.pseudo} »`);
  await page.goto(shh.origin + "/account/sign-in");
  await seConnecter(page).click();
  // signalUnknownCredential a pu faire oublier la passkey : aucune passkey, ou « liée à aucun compte ».
  await expect(page.getByText("Cette passkey n'est liée à aucun compte.").or(seConnecter(page)).first()).toBeVisible({ timeout: 30_000 });
  await expect(titre(page, "Mon compte")).toHaveCount(0);
  for (const r of requetes) expect(r.body, r.url).not.toMatch(/"results"|hmacGetSecret/);
  await shh.server.stop();
  expect(scanDir(dir, [...reperes, needle("h", c.h)])).toEqual([]);
  expect(findIn(shh.server.stdout(), reperes)).toEqual([]);
  expect(findIn(shh.server.stderr(), reperes)).toEqual([]);
});

// D42-167 : compte bloqué (ligne posée en base, comme le fait Bannir) : la passkey et la clé de
// récupération disent le motif, le numéro, la date et l'adresse ; levé, le compte s'ouvre de nouveau.
test("compte banni : motif, numéro et adresse pour contester, puis compte rendu", async ({ page, shh }) => {
  const c = await ouvrirCompte(page, shh, "Ban");
  await deconnecter(page);
  const { DatabaseSync } = await import("node:sqlite");
  const base = <T,>(f: (db: InstanceType<typeof DatabaseSync>) => T): T => {
    const db = new DatabaseSync(join(shh.server.dataDir, "comptes.db"));
    try {
      // Le serveur écrit dans la même base : attendre son tour.
      db.exec("PRAGMA busy_timeout = 5000");
      return f(db);
    } finally {
      db.close();
    }
  };
  const jour = Math.floor(Date.now() / 86_400_000) * 86_400;
  base((db) => {
    db.exec(`INSERT INTO bannis(id, debut_jour, motif, p_exact, h) SELECT zeroblob(8), ${jour}, 8, p_exact, h FROM comptes`);
  });
  const efface = new Intl.DateTimeFormat("fr", { day: "numeric", month: "long", timeZone: "UTC" }).format((jour + 8 * 86_400) * 1000);
  const message = page.getByText(/^Ce compte a été banni[^]*motif\s: Arnaque[^]*contact@shhgone\.com avec le numéro B-0000-0000-00000/u);
  await page.goto(shh.origin + "/account/sign-in");
  await seConnecter(page).click();
  await expect(message).toContainText(`effacé le ${efface}`, { timeout: 30_000 });
  await capture(page, "compte-banni");
  await page.goto(shh.origin + "/account/recovery");
  await champ(page, "Clé de récupération").fill(c.cle);
  await bouton(page, "Ouvrir").click();
  await expect(message).toBeVisible({ timeout: 30_000 });
  base((db) => db.exec("DELETE FROM bannis"));
  expect(await connecter(page, shh.origin)).toBe("ouvert");
});

/** Preuve ALTCHA d'un corps de requête : temps de calcul rapporté par le Worker (ms), niveau du défi. */
function preuveDe(body: string): { took: number; niveau: number } {
  const j = JSON.parse(body) as { altcha?: string };
  expect(typeof j.altcha).toBe("string");
  const p = JSON.parse(Buffer.from(j.altcha!, "base64").toString()) as { took: number; salt: string };
  return { took: p.took, niveau: Number(/\.(\d)\?expires=/.exec(p.salt)![1]) };
}

// Décision du 26 novembre : ALTCHA sur la connexion (après le geste) et la récupération ; temps de
// calcul relevés, tels quels puis avec le processeur ralenti 4 fois (téléphone moyen).
for (const ralenti of [1, 4]) {
  test(`anti-robot : preuve jointe à la clé de récupération et à la connexion, niveau 0 (processeur ×${ralenti})`, async ({ page, shh, requetes }) => {
    const c = await compteDeLApp(shh, `Ana${randomBytes(3).toString("hex")}`);
    const cdp = await authentificateur(page);
    if (ralenti > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: ralenti });
    await ouvrirParCle(page, shh, c.cle);
    await deconnecter(page);
    expect(await connecter(page, shh.origin)).toBe("ouvert");
    const de = (fin: string) => requetes.filter((r) => new URL(r.url).pathname === "/api/account/" + fin).map((r) => preuveDe(r.body));
    const [cx, rc] = [de("signin/finish"), de("recovery")];
    expect([cx.length, rc.length]).toEqual([1, 1]);
    // signin/begin, chargée avant le geste, ne porte aucune preuve.
    for (const r of requetes.filter((x) => new URL(x.url).pathname === "/api/account/signin/begin")) expect(r.body).not.toContain("altcha");
    for (const p of [cx[0]!, rc[0]!]) expect(p.niveau).toBe(0);
    console.log(`[mesure anti-robot] ${test.info().project.name} ${JSON.stringify({ ralenti, connexion: cx[0], recup: rc[0] })}`);
  });
}
