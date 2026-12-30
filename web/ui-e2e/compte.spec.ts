// Compte par passkey de bout en bout, PAR L'INTERFACE (conception 2026-11-22-compte-passkey-design.md
// §3, §5, §14). Vrai binaire Go avec SHH_COMPTES=1 (et SHH_SALONS=1), origine
// http://localhost:<port> (rp.id des passkeys), clé K_serveur tirée au hasard ; site construit avec
// SHH_SITE_COMPTES=1 (web/dist-comptes, comptes-site.ts). Passkeys : authentificateur virtuel de
// Chromium (CDP WebAuthn.addVirtualAuthenticator, avec ou sans PRF). Chaque test a son serveur neuf.
// Couvert : inscription (pseudo, passkey, clé de récupération notée, un groupe retapé), connexion en
// un clic, rechargement (session gardée, D42-65), nouvel appareil par la clé de récupération (puis
// passkey créée sur cet appareil, retrait de l'ancienne, nouvelle clé), passkey sans PRF (clé locale
// effacée par « Se déconnecter »), réparation des enveloppes (même passkey, autre sortie PRF : clé
// demandée une fois, enveloppe ajoutée, connexion suivante sans la clé), suppression du compte par
// un geste, et « le serveur ne voit rien » vu du navigateur : sorties PRF (lues dans la page par un
// crochet de test), clé de récupération sous toutes ses formes, pseudo affiché, ni dans le dossier de
// données (-wal et -shm compris), ni dans les sorties du serveur, ni dans une requête.
// WebKit : aucun authentificateur virtuel (CDP) ; ces tests y sont écartés (R14 : passage manuel sur
// iPhone et Mac avant l'ouverture).
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { BrowserContext, CDPSession, Page, Request } from "@playwright/test";
import { findIn, needle, scanDir, type Needle } from "../e2e/scan";
import { siteComptes } from "./comptes-site";
import { capture, expect, test as base } from "./fixtures";
import { deverrouiller, ouvrirDeconnexion, versSuppression } from "./inscription-helpers";

const test = base.extend<{ requetes: { url: string; headers: Record<string, string>; body: string }[] }, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
  // Toutes les requêtes /api/ du contexte (fouillés par « le serveur ne voit rien »).
  requetes: async ({ context }, use) => {
    const l: { url: string; headers: Record<string, string>; body: string }[] = [];
    const f = (r: Request) => {
      if (new URL(r.url()).pathname.startsWith("/api/")) l.push({ url: r.url(), headers: r.headers(), body: r.postData() ?? "" });
    };
    context.on("request", f);
    await use(l);
  },
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });
test.skip(({ browserName }) => browserName !== "chromium", "compte.spec.ts : Chromium seulement — WebKit n'a pas d'authentificateur virtuel WebAuthn (CDP) ; passage manuel sur iPhone et Mac avant l'ouverture (conception du compte par passkey, R14)");
test.setTimeout(180_000);

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const connecte = (page: Page) => page.locator("[data-connecte]");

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

/** Authentificateur virtuel de cet onglet (plateforme, vérification de l'utilisateur, PRF ou non). */
async function authentificateur(page: Page, prf: boolean): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: base.info().project.use.isMobile ? "internal" : "usb" /* ordinateur : authentificateur externe (D42-59, passkey créée sur le téléphone, cross-platform) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: prf },
  });
  return { cdp, id: authenticatorId };
}

/** Inscription par la page jusqu'à « Terminer », pas encore touché ; rend la clé de récupération affichée (« XXXX-…-XXXX »). */
async function remplirInscription(page: Page, origin: string, pseudo: string): Promise<string> {
  await page.goto(origin + "/account/sign-up");
  await expect(titre(page, "Créer un compte")).toBeVisible();
  await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 }); // preuve anti-robot et cérémonie chargées
  await bouton(page, "Créer avec une passkey").or(bouton(page, "Créer avec mon téléphone")).click();
  await expect(titre(page, "Votre clé de récupération")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-pas-encore]")).toHaveText("Le compte n'existe qu'après « Terminer ».");
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  expect(cle).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  await bouton(page, "Copier").click(); // « Je l\'ai notée » attend la clé copiée ou téléchargée
  await bouton(page, "Je l\'ai notée").click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  const k = Number(/n°\s*(\d)/u.exec(label)![1]);
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[k - 1]!.toLowerCase());
  // Plus de case « Rester connecté » (D42-65) : la session est toujours gardée.
  await expect(page.getByLabel("Rester connecté sur cet appareil")).toHaveCount(0);
  return cle;
}

/** Inscription entière ; rend la clé de récupération. */
async function inscrire(page: Page, origin: string, pseudo: string): Promise<string> {
  const cle = await remplirInscription(page, origin, pseudo);
  await bouton(page, "Terminer").click();
  await expect(titre(page, "Compte créé.")).toBeVisible({ timeout: 30_000 });
  return cle;
}

/** Connexion par la passkey depuis la page de connexion ; rend la vue atteinte. */
async function connecter(page: Page, origin: string): Promise<"ouvert" | "cle"> {
  await page.goto(origin + "/account/sign-in");
  await expect(titre(page, "Se connecter")).toBeVisible();
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  const cle = page.locator("[data-repli]");
  await expect(connecte(page).or(cle)).toBeVisible({ timeout: 30_000 });
  return (await cle.isVisible()) ? "cle" : "ouvert";
}

async function parametres(page: Page): Promise<void> {
  await page.evaluate(() => {
    history.pushState(null, "", "/account");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(titre(page, "Compte")).toBeVisible();
}

/**
 * Section de la page Compte. Téléphone (décision du propriétaire du 12 décembre) : liste façon app,
 * une section ouverte cache la liste ; « ‹ Compte » y revient d'abord.
 */
async function section(page: Page, id: string): Promise<void> {
  const retour = page.locator("[data-compte-retour]");
  if (await retour.isVisible()) await retour.click();
  await page.locator(`[data-onglet="${id}"]`).click();
}

async function deconnecter(page: Page): Promise<void> {
  await parametres(page);
  await ouvrirDeconnexion(page); // page Compte (téléphone) ou menu du pseudo (ordinateur)
  await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter", exact: true }).click(); // confirmé (COMPTE-15)
  // Depuis la page Compte ou le menu : la page de connexion.
  await expect(titre(page, "Se connecter")).toBeVisible({ timeout: 30_000 });
}

/** Toutes les formes de la clé de récupération (affichée, collée, minuscules). */
const formesCle = (c: string): Needle[] => [needle("clé (groupée)", c), needle("clé (texte)", c.replaceAll("-", "")), needle("clé (minuscules)", c.toLowerCase()), needle("clé (minuscules, texte)", c.replaceAll("-", "").toLowerCase())];
const sortiesPrf = async (page: Page): Promise<Needle[]> => ((await page.evaluate(() => (window as unknown as { __prf: string[] }).__prf)) ?? []).map((b, i) => needle(`sortie PRF ${i}`, new Uint8Array(Buffer.from(b, "base64"))));

test("inscription, déconnexion, connexion en un clic ; session gardée au rechargement (D42-65), oubliée par « Se déconnecter »", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  await authentificateur(page, true);
  const pseudo = `Zoe${randomBytes(3).toString("hex")}`;
  const cle = await inscrire(page, shh.origin, pseudo);
  await expect(page.locator("[data-cle-locale]")).toHaveCount(0); // la passkey ouvre les données
  await deconnecter(page);
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  await page.reload();
  await page.goto(shh.origin + "/account");
  await expect(titre(page, "Compte")).toBeVisible({ timeout: 30_000 }); // session gardée (plus de case)
  await deverrouiller(page); // verrou d'ouverture (16 décembre) : posé à chaque chargement
  await deconnecter(page);
  await page.reload();
  await page.goto(shh.origin + "/account");
  await expect(titre(page, "Se connecter")).toBeVisible(); // « Se déconnecter » a tout effacé
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  // Aucune requête vers /api/account entre le clic et la cérémonie : la feuille est partie sans attendre
  // (couvert par source-rules.test.ts) ; ici, aucune requête ne porte une sortie PRF ni la clé.
  const prf = await sortiesPrf(page);
  expect(prf.length).toBeGreaterThanOrEqual(3);
  // Le pseudo affiché ne quitte jamais l'appareil : seule sa forme en minuscules part (account/api.ts).
  for (const r of requetes) {
    expect(r.body, r.url).not.toMatch(/"results"|hmacGetSecret/);
    expect(findIn(Buffer.from(`${r.url} ${JSON.stringify(r.headers)} ${r.body}`), [...prf, ...formesCle(cle), needle("pseudo affiché", pseudo)]), r.url).toEqual([]);
  }
});

// La réponse de la création se perd alors que le serveur a créé le compte : « Terminer » ne peut plus
// aboutir ; la page le dit et mène à la connexion, qui marche.
test("inscription : panne du serveur, puis réponse perdue ; « peut-être déjà créé », puis connexion", async ({ page, shh }) => {
  await authentificateur(page, true);
  let essai = 0;
  await page.route("**/api/account/signup/finish", async (r) => {
    essai++;
    if (essai === 1) return r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"x"}' });
    if (essai > 2) return r.continue();
    await r.fetch();
    return r.abort("connectionreset");
  });
  const peutEtre = page.getByText("Votre compte est peut-être déjà créé.", { exact: false });
  await remplirInscription(page, shh.origin, `Per${randomBytes(3).toString("hex")}`);
  for (const n of [1, 2, 3]) {
    await bouton(page, "Terminer").click();
    await expect.poll(() => essai).toBe(n);
  }
  await expect(peutEtre).toBeVisible({ timeout: 30_000 });
  await capture(page, "inscription-peut-etre-creee");
  await page.locator("main").getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(titre(page, "Se connecter")).toBeVisible();
  expect(await connecter(page, shh.origin)).toBe("ouvert");
});

// D42-59 (2 décembre) : sur ordinateur, la passkey du compte est toujours créée sur le téléphone
// (QR du navigateur) : options `authenticatorAttachment: "cross-platform"` et `hints: ["hybrid"]`,
// aucun choix « Créer avec cet ordinateur ». Téléphone : options inchangées (ni indice ni attachement).
// Le vrai QR et le vrai téléphone ne se testent pas ici (authentificateur virtuel) : passage manuel.
test("inscription : sur ordinateur, passkey demandée au téléphone (cross-platform, indice hybrid) ; sur téléphone, options inchangées", async ({ page, shh, isMobile }) => {
  await page.context().addInitScript(() => {
    const c = navigator.credentials;
    if (!c) return;
    const create = c.create.bind(c);
    c.create = async (o?: CredentialCreationOptions) => {
      const pk = o?.publicKey as (PublicKeyCredentialCreationOptions & { hints?: string[] }) | undefined;
      sessionStorage.setItem("test-options", JSON.stringify({ attachement: pk?.authenticatorSelection?.authenticatorAttachment ?? null, indices: pk?.hints ?? null }));
      return create(o);
    };
  });
  await authentificateur(page, true);
  await page.goto(shh.origin + "/account/sign-up");
  await expect(titre(page, "Créer un compte")).toBeVisible();
  await expect(bouton(page, "Créer avec cet ordinateur")).toHaveCount(0);
  if (isMobile) await expect(page.locator("[data-indice-qr]")).toHaveCount(0);
  else {
    // Encadré court (D42-65) : deux étapes et la note « i » (Bluetooth, sinon le téléphone) ; plus de titre (audit visuel B2).
    await expect(page.locator("[data-indice-etapes] li")).toHaveCount(2);
    await expect(page.locator("[data-indice-note]")).toHaveText("Bluetooth activé sur les deux appareils. Sinon, créez le compte depuis votre téléphone.");
  }
  await inscrire(page, shh.origin, `Tel${randomBytes(3).toString("hex")}`);
  const o = JSON.parse((await page.evaluate(() => sessionStorage.getItem("test-options"))) ?? "{}") as { attachement: string | null; indices: string[] | null };
  expect(o).toEqual(isMobile ? { attachement: null, indices: null } : { attachement: "cross-platform", indices: ["hybrid"] });
  // Passkey externe (le téléphone) : aucune offre « Ajouter mon téléphone » après la création.
  await expect(page.locator("[data-ajout-telephone]")).toHaveCount(0);
});

// Audit visuel M1 (16 décembre) : ni la liste des règles ni le bouton ne bougent quand une erreur
// paraît ; « a » ne dit « trop court » qu'une fois à l'écran (la règle rouge) ; rien dans le champ vide.
test("regles_ne_bougent_pas", async ({ page, shh }) => {
  await page.goto(shh.origin + "/account/sign-up");
  await expect(titre(page, "Créer un compte")).toBeVisible();
  const positions = () =>
    page.evaluate(() => [...document.querySelectorAll("[data-regle], form button[type=submit]")].map((e) => Math.round(e.getBoundingClientRect().top)));
  const avant = await positions();
  await expect(page.locator("[data-field-status=vide]")).toHaveCSS("box-shadow", "none");
  for (const saisie of ["a", "_ab", "Léa", "A".repeat(25), "Lea"]) {
    await champ(page, "Pseudo").fill(saisie);
    expect(await positions(), saisie).toEqual(avant);
  }
  await champ(page, "Pseudo").fill("a");
  await expect(page.locator("[data-regle=longueur]")).toHaveAttribute("data-etat", "ko");
  await expect(page.locator("[data-pseudo-err] .err-ic")).toHaveCount(0);
  await expect(page.locator("[data-pseudo-err] .sr-only")).toHaveText("3\u202fcaractères au moins"); // lecteurs d'écran seulement
  await champ(page, "Pseudo").fill("_ab");
  await expect(page.getByText("Commencez par une lettre ou un chiffre")).toBeVisible();
  await capture(page, "inscription-erreur-debut");
});

test("rappel des 6 mois : clé vérifiée sur l'appareil (jamais envoyée), mal recopiée refusée ; rappel dû 6 mois après, bandeau, puis plus après vérification", async ({ page, shh, requetes, isMobile }) => {
  await crochetPrf(page.context());
  await authentificateur(page, true);
  const pseudo = `Rap${randomBytes(3).toString("hex")}`;
  const cle = await inscrire(page, shh.origin, pseudo);
  await parametres(page);
  // Juste après l'inscription : aucun rappel.
  await expect(page.locator("[data-rappel-cle]")).toHaveCount(0);
  // Mal recopiée (un caractère changé) : refusée sur l'appareil.
  await section(page, "sec-recovery"); // une section à la fois (4 décembre)
  await bouton(page, "Vérifier ma clé").click();
  const faux = (cle[0] === "A" ? "B" : "A") + cle.slice(1);
  await champ(page, "Clé de récupération").fill(faux);
  await bouton(page, "Vérifier").click();
  await expect(page.locator("main [role=alert], main .err, main [aria-invalid=true]").first()).toBeVisible();
  await expect(page.locator("[data-cle-verifiee]")).toHaveCount(0);
  // Six mois plus tard (horloge de l'appareil avancée) : bandeau sur l'accueil et dans la section.
  await page.evaluate(() => {
    const vrai = Date.now.bind(Date);
    Date.now = () => vrai() + 200 * 86_400_000;
    history.pushState(null, "", "/shares");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.locator("[data-rappel-cle-app]")).toContainText("Vérifiez que vous avez toujours votre clé de récupération");
  await page.waitForTimeout(800); // fin de la transition d'écran
  await capture(page, "rappel-cle-bandeau");
  await page.locator("[data-rappel-cle-app]").getByRole("button", { name: "Vérifier" }).click();
  await expect(titre(page, "Compte")).toBeVisible();
  await expect(page.locator("[data-rappel-cle]")).toBeVisible();
  // Rappel dû : la page s'ouvre sur « Clé de récupération » (4 décembre : une section à la fois ;
  // téléphone, 12 décembre : la section en plein écran, la liste cachée).
  await expect(bouton(page, "Vérifier ma clé")).toBeVisible();
  if (isMobile) await expect(page.locator("[data-compte-retour]")).toBeVisible();
  else await expect(page.locator('[data-onglet="sec-recovery"]')).toHaveAttribute("aria-current", "true");
  await page.waitForTimeout(800);
  await capture(page, "rappel-cle-section");
  // La bonne clé, en minuscules : vérifiée, le rappel disparaît (mois noté dans le coffre privé).
  await bouton(page, "Vérifier ma clé").click();
  await champ(page, "Clé de récupération").fill(cle.toLowerCase());
  await bouton(page, "Vérifier").click();
  await expect(page.locator("[data-cle-verifiee]")).toHaveText("Clé vérifiée\u202f: elle ouvre bien votre compte. Prochain rappel dans 6\u202fmois.", { timeout: 30_000 });
  await expect(page.locator("[data-rappel-cle]")).toHaveCount(0);
  // Rien de la clé n'est parti : seule l'enveloppe chiffrée a été lue.
  expect(requetes.some((r) => r.url.endsWith("/api/account/recovery/envelope"))).toBe(true);
  for (const r of requetes) expect(findIn(Buffer.from(r.body), formesCle(cle)), r.url).toEqual([]);
});

test("nouvel appareil par la clé de récupération : passkey créée ici, ancienne retirée, nouvelle clé ; l'ancienne clé ne sert plus", async ({ page, shh, browser }, info) => {
  await crochetPrf(page.context());
  await authentificateur(page, true);
  const pseudo = `Leo${randomBytes(3).toString("hex")}`;
  const cle = await inscrire(page, shh.origin, pseudo);
  // Passkey de ce premier appareil renommée (libellé chiffré sur l'appareil) : on la retrouve ensuite.
  await parametres(page);
  await section(page, "sec-passkeys"); // une section à la fois (4 décembre)
  await page.getByRole("button", { name: /^Renommer / }).click();
  await champ(page, "Nom de la passkey").fill("Premier appareil");
  await page.getByRole("region", { name: "Appareils et passkeys" }).getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByRole("region", { name: "Appareils et passkeys" }).getByText("Premier appareil")).toBeVisible();

  // Autre appareil (autre navigateur, autre authentificateur, sans la passkey).
  const ctx = await browser.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris" });
  try {
    const p2 = await ctx.newPage();
    await crochetPrf(ctx);
    await authentificateur(p2, true);
    await p2.goto(shh.origin + "/account/sign-in");
    await p2.getByRole("link", { name: "J'ai ma clé de récupération" }).click();
    await expect(titre(p2, "Clé de récupération")).toBeVisible();
    await champ(p2, "Clé de récupération").fill("ABCD-EFGH");
    await bouton(p2, "Ouvrir").click();
    await expect(p2.getByText("Il manque 24 caractères.")).toBeVisible(); // COMPTE-18
    await champ(p2, "Clé de récupération").fill(cle.toLowerCase().replaceAll("-", " "));
    await bouton(p2, "Ouvrir").click();
    // Nouvel appareil (D42-119) : il attend l'accord du premier, resté connecté, qui accepte.
    await expect(titre(p2, "En attente d'accord")).toBeVisible({ timeout: 30_000 });
    await expect(p2.locator("[data-attente-accord]")).toContainText("Ouvrez Shhgone sur votre appareil habituel");
    await capture(p2, "attente-accord");
    // Page Compte remontée sans rechargement (un rechargement montrerait le verrou d'ouverture) ;
    // téléphone : section refermée d'abord, son entrée d'historique retirée (precedent.ts).
    const retour = page.locator("[data-compte-retour]");
    if (await retour.isVisible()) await retour.click();
    await page.waitForFunction(() => !(history.state as Record<string, unknown> | null)?.shhCouche);
    await page.evaluate(() => {
      history.pushState(null, "", "/shares");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await parametres(page);
    const demande = page.locator("[data-demande-appareil]");
    await expect(demande).toContainText("Un nouvel appareil veut entrer dans votre compte avec votre clé de récupération.", { timeout: 30_000 });
    await page.waitForTimeout(500); // fin du glissement d'écran, pour la capture
    await capture(page, "demande-appareil");
    await demande.getByRole("button", { name: "Accepter" }).click();
    await expect(demande).toContainText("Appareil accepté.", { timeout: 30_000 });
    // Ordinateur (D42-59) : la passkey est créée sur le téléphone (QR), jamais sur l'ordinateur.
    await expect(titre(p2, info.project.use.isMobile ? "Créez une passkey sur cet appareil" : "Créez une passkey sur votre téléphone")).toBeVisible({ timeout: 30_000 });
    await bouton(p2, "Créer la passkey").click();
    await expect(p2.getByText(info.project.use.isMobile ? "Passkey ajoutée." : "Téléphone ajouté.").first()).toBeVisible({ timeout: 30_000 });
    await expect(p2.locator("[data-recupere]")).toContainText("Votre clé de récupération a servi.");
    await parametres(p2);
    await section(p2, "sec-passkeys"); // la clé vient de servir : la page s'ouvre sur sa section
    const pks = p2.getByRole("region", { name: "Appareils et passkeys" }).locator("[data-passkeys] > li");
    await expect(pks).toHaveCount(2);
    // Retrait de la passkey du premier appareil ; session récente (clé de récupération).
    await expect(p2.getByRole("region", { name: "Appareils et passkeys" }).getByText("Premier appareil")).toBeVisible();
    await bouton(p2, "Retirer Premier appareil").click();
    await expect(p2.getByText("Retirer cette passkey ? Elle ne pourra plus ouvrir ce compte.")).toBeVisible();
    await p2.getByRole("region", { name: "Appareils et passkeys" }).getByRole("button", { name: "Retirer", exact: true }).last().click();
    await expect(p2.getByRole("region", { name: "Appareils et passkeys" }).locator("p.ok")).toContainText("Passkey retirée", { timeout: 30_000 });
    await expect(pks).toHaveCount(1);
    await expect(p2.locator("[data-passkey-seule]")).toHaveText("Ajoutez d'abord une autre passkey\u202f: la seule passkey du compte ne peut pas être retirée.");
    await expect(p2.locator("[data-retirer-seule]")).toBeDisabled();
    // Nouvelle clé de récupération (proposée après usage, Q10).
    await section(p2, "sec-recovery");
    await bouton(p2, "Créer une nouvelle clé").click();
    const nouvelle = (await p2.locator("[data-cle] .g").allTextContents()).join("-");
    await bouton(p2, "Copier").click(); // « Je l\'ai notée » attend la clé copiée ou téléchargée
    await bouton(p2, "Je l\'ai notée").click();
    const label = (await p2.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
    await p2.getByLabel(label.trim(), { exact: true }).fill(nouvelle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
    await bouton(p2, "Enregistrer la nouvelle clé").click();
    await expect(p2.getByText("Nouvelle clé enregistrée. L'ancienne ne sert plus.").first()).toBeVisible({ timeout: 30_000 });
    // L'ancienne clé ne sert plus ; la passkey retirée ne connecte plus le premier appareil.
    await deconnecter(p2);
    await p2.getByRole("link", { name: "J'ai ma clé de récupération" }).click();
    await champ(p2, "Clé de récupération").fill(cle);
    await bouton(p2, "Ouvrir").click();
    await expect(p2.getByText("Cette clé de récupération n'ouvre aucun compte.")).toBeVisible({ timeout: 30_000 });
  } finally {
    await ctx.close();
  }
  await page.goto(shh.origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  await expect(page.getByText("Cette passkey n'est liée à aucun compte.")).toBeVisible({ timeout: 30_000 });
});

test("réparation des enveloppes : même passkey, autre sortie PRF → clé demandée une fois, enveloppe ajoutée → connexion suivante sans la clé", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  await authentificateur(page, true);
  const cle = await inscrire(page, shh.origin, `Ana${randomBytes(3).toString("hex")}`);
  await deconnecter(page);
  // La passkey rend désormais une autre sortie PRF (crochet : masque).
  await page.evaluate(() => sessionStorage.setItem("test-masque", "1"));
  expect(await connecter(page, shh.origin)).toBe("cle");
  await expect(page.locator("[data-repli]")).toHaveText("Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois : cet appareil s'en souviendra.");
  await champ(page, "Clé de récupération").fill(cle);
  await bouton(page, "Ouvrir").click();
  await expect(connecte(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-cle-locale]")).toHaveCount(0); // réparée : aucune clé gardée ici
  const poses = requetes.filter((r) => r.url.endsWith("/api/account/passkeys/envelope"));
  expect(poses).toHaveLength(1);
  // Connexion suivante (rien de gardé : déconnexion) : l'enveloppe ajoutée ouvre les données.
  await deconnecter(page);
  expect(await connecter(page, shh.origin)).toBe("ouvert");
  expect(requetes.filter((r) => r.url.endsWith("/api/account/passkeys/envelope"))).toHaveLength(1);
  // Un seul appareil par compte (13 décembre) : la clé est vérifiée sur l'appareil contre Env_r, lue
  // par la session de la passkey ; aucune recup, qui fermerait cette session avant la pose.
  expect(requetes.filter((r) => r.url.endsWith("/api/account/recovery"))).toHaveLength(0);
  expect(requetes.filter((r) => r.url.endsWith("/api/account/recovery/envelope"))).toHaveLength(1);
});

test("passkey sans PRF : clé locale gardée (dit à l'écran), connexion sans clé ; « Se déconnecter » l'efface, la clé est redemandée", async ({ page, shh }) => {
  await crochetPrf(page.context());
  await authentificateur(page, false);
  const cle = await inscrire(page, shh.origin, `Max${randomBytes(3).toString("hex")}`);
  // Téléphone : « vos données s'ouvrent grâce à une clé gardée ici » ; ordinateur (passkey du téléphone, D42-59) : « elles s'ouvrent grâce à une clé gardée ici ».
  await expect(page.locator("[data-cle-locale]")).toContainText(/s'ouvrent grâce à une clé gardée ici/);
  // Session gardée (D42-65) : rouverte au rechargement, la clé locale ouvre les données, sans clé de récupération.
  await page.reload();
  await page.goto(shh.origin + "/account/sign-in");
  // Déjà connecté (4 décembre) : « Se connecter » mène tout de suite ailleurs (rien avant : les
  // Discussions, décision du propriétaire du 17 décembre).
  await expect(page).toHaveURL(shh.origin + "/rooms", { timeout: 30_000 });
  await parametres(page);
  await deverrouiller(page);
  await ouvrirDeconnexion(page);
  await expect(page.getByRole("dialog")).toContainText("ou votre clé de récupération si la passkey n'y ouvre pas vos données");
  await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter", exact: true }).click(); // confirmé (COMPTE-15)
  expect(await connecter(page, shh.origin)).toBe("cle");
  await champ(page, "Clé de récupération").fill(cle);
  await bouton(page, "Ouvrir").click();
  await expect(connecte(page)).toBeVisible({ timeout: 30_000 });
});

test("suppression du compte par un geste de passkey ; ensuite la passkey ne connecte plus ; le serveur ne voit rien", async ({ page, shh, requetes }) => {
  await crochetPrf(page.context());
  await authentificateur(page, true);
  const pseudo = `Ines${randomBytes(3).toString("hex")}`;
  const cle = await inscrire(page, shh.origin, pseudo);
  await page.reload(); // session toujours gardée (D42-65)
  await parametres(page);
  await deverrouiller(page);
  const reperes = [...(await sortiesPrf(page)), ...formesCle(cle), needle("pseudo affiché", pseudo)];
  expect(reperes.length).toBeGreaterThan(5);
  const dir = shh.server.dataDir;
  expect(scanDir(dir, reperes)).toEqual([]);
  await versSuppression(page);
  await expect(page.getByText("Une confirmation par passkey vous sera demandée.")).toBeVisible();
  await bouton(page, "Confirmer la suppression de mon compte").click(); // deux étapes (D42-65)
  await expect(titre(page, "Compte supprimé.")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-passkey-gestionnaire]")).toContainText(`Supprimez aussi la passkey « ${pseudo} »`);
  await page.goto(shh.origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  // signalUnknownCredential a pu faire oublier la passkey à l'authentificateur : soit aucune passkey,
  // soit « liée à aucun compte » ; dans les deux cas, rien ne s'ouvre.
  await expect(page.getByText("Cette passkey n'est liée à aucun compte.").or(bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")))).toBeVisible({ timeout: 30_000 });
  await expect(connecte(page)).toHaveCount(0);
  for (const r of requetes) expect(r.body, r.url).not.toMatch(/"results"|hmacGetSecret/);
  expect(scanDir(dir, reperes)).toEqual([]);
  await shh.server.stop();
  expect(scanDir(dir, reperes)).toEqual([]);
  expect(findIn(shh.server.stdout(), reperes)).toEqual([]);
  expect(findIn(shh.server.stderr(), reperes)).toEqual([]);
});

// D42-167 : compte bloqué (ligne posée en base, comme le fait Bannir) : la passkey et la clé de
// récupération disent le motif, le numéro, la date et l'adresse ; levé, le compte s'ouvre de nouveau.
test("compte banni : motif, numéro et adresse pour contester, puis compte rendu", async ({ page, shh }) => {
  await authentificateur(page, true);
  const cle = await inscrire(page, shh.origin, `Ban${randomBytes(3).toString("hex")}`);
  await deconnecter(page);
  const { DatabaseSync } = await import("node:sqlite");
  const sql = (q: string) => {
    const db = new DatabaseSync(join(shh.server.dataDir, "comptes.db"));
    db.exec(q);
    db.close();
  };
  const jour = Math.floor(Date.now() / 86_400_000) * 86_400;
  sql(`INSERT INTO bannis(id, debut_jour, motif, salons_fermes, h) SELECT zeroblob(8), ${jour}, 8, 0, h FROM comptes`);
  const efface = new Intl.DateTimeFormat("fr", { day: "numeric", month: "long", timeZone: "UTC" }).format((jour + 8 * 86_400) * 1000);
  const message = page.getByText(/^Ce compte a été banni[^]*motif\s: Arnaque[^]*contact@shhgone\.com avec le numéro B-0000-0000-00000/u);
  await page.goto(shh.origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  await expect(message).toContainText(`effacé le ${efface}`, { timeout: 30_000 });
  await capture(page, "compte-banni");
  await page.goto(shh.origin + "/account/recovery");
  await champ(page, "Clé de récupération").fill(cle);
  await bouton(page, "Ouvrir").click();
  await expect(message).toBeVisible({ timeout: 30_000 });
  await expect(connecte(page)).toHaveCount(0);
  sql("DELETE FROM bannis");
  expect(await connecter(page, shh.origin)).toBe("ouvert");
});

/** Preuve ALTCHA d'un corps de requête : temps de calcul rapporté par le Worker (ms), niveau du défi. */
function preuveDe(body: string): { took: number; niveau: number } {
  const j = JSON.parse(body) as { altcha?: string };
  expect(typeof j.altcha).toBe("string");
  const p = JSON.parse(Buffer.from(j.altcha!, "base64").toString()) as { took: number; salt: string };
  return { took: p.took, niveau: Number(/\.(\d)\?expires=/.exec(p.salt)![1]) };
}

// Décision du 26 novembre : anti-robot ALTCHA sur la création de compte (inscription/debut, avant le
// geste), la connexion (connexion/fin, après le geste) et la récupération (recup) ; temps de calcul
// mesurés tels quels, puis avec le processeur ralenti 4 fois (téléphone moyen). Sur ordinateur, la
// passkey est créée sur le téléphone (D42-59) : la connexion propose ensuite le téléphone d'abord
// (QR expliqué), « cet ordinateur » en second.
for (const ralenti of [1, 4]) {
  test(`anti-robot du compte : preuve jointe aux trois demandes, au niveau attendu (processeur ×${ralenti})`, async ({ page, shh, requetes, isMobile }) => {
    await crochetPrf(page.context());
    const { cdp } = await authentificateur(page, true);
    if (ralenti > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: ralenti });
    const cle = await inscrire(page, shh.origin, `Ana${randomBytes(3).toString("hex")}`);
    // Session gardée (D42-65) : « Se déconnecter » d'abord. Ordinateur : le téléphone seulement (D42-59).
    await deconnecter(page);
    if (!isMobile) {
      await expect(bouton(page, "Se connecter avec mon téléphone")).toHaveAttribute("type", "submit");
      await expect(bouton(page, "Utiliser une passkey de cet ordinateur")).toHaveCount(0);
      await expect(page.locator("[data-indice-qr]")).toBeVisible();
    }
    expect(await connecter(page, shh.origin)).toBe("ouvert");
    await deconnecter(page);
    await page.goto(shh.origin + "/account/recovery");
    await champ(page, "Clé de récupération").fill(cle);
    await bouton(page, "Ouvrir").click();
    await expect(titre(page, isMobile ? "Créez une passkey sur cet appareil" : "Créez une passkey sur votre téléphone")).toBeVisible({ timeout: 30_000 });
    const de = (fin: string) => requetes.filter((r) => new URL(r.url).pathname === "/api/account/" + fin).map((r) => preuveDe(r.body));
    const [ins, cx, rc] = [de("signup/begin"), de("signin/finish"), de("recovery")];
    expect(ins.length).toBeGreaterThanOrEqual(1);
    expect(cx).toHaveLength(1);
    expect(rc).toHaveLength(1);
    // connexion/debut (chargée avant le geste) ne porte aucune preuve.
    for (const r of requetes.filter((x) => new URL(x.url).pathname === "/api/account/signin/begin")) expect(r.body).not.toContain("altcha");
    for (const p of [ins[0]!, cx[0]!, rc[0]!]) expect(p.niveau).toBe(0);
    const m = { ralenti, inscription: ins[0], connexion: cx[0], recup: rc[0] };
    console.log(`[mesure anti-robot] ${test.info().project.name} ${JSON.stringify(m)}`);
  });
}
