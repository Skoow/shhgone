// Conversation du salon, passe d'interface (cadre de la vitrine, panneau « Paramètres du salon »,
// coches dans la bulle, décompte d'effacement, fin de la conversation) : vrai binaire Go avec
// SHH_SALONS=1 et SHH_COMPTES=1, site avec compte (comptes-site.ts), comme salon.spec.ts.
// La créatrice sur ordinateur (1440 × 900), l'invité sur téléphone (390 × 844). Captures
// test-results/captures/salon2-*.png. Chromium seulement (passkey : authentificateur virtuel).
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { quitterCompteCree } from "./inscription-helpers";

const CAPTURES = fileURLToPath(new URL("../test-results/captures", import.meta.url));
const FICHIERS = fileURLToPath(new URL("./files", import.meta.url));

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salon2.spec.ts : une seule fois, sur Chromium ordinateur (l'invité y ouvre son propre contexte de téléphone)");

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
const bulle = (page: Page, texte: string) => fil(page).locator("li").filter({ has: page.locator("p.texte", { hasText: texte }) });

/** Fin des animations finies (entrée du panneau, de la feuille) avant de mesurer ou de photographier. */
const fini = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

async function photo(page: Page, nom: string): Promise<void> {
  mkdirSync(CAPTURES, { recursive: true });
  await fini(page);
  await page.screenshot({ path: `${CAPTURES}/${nom}.png` });
}

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: base.info().project.use.isMobile ? "internal" : "usb" /* ordinateur : authentificateur externe (D42-59, passkey créée sur le téléphone, cross-platform) */, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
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

test("conversation : cadre, paramètres, coches, effacement, fin", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const pseudoA = `Camille${r.slice(0, 2)}`;
  const pseudoB = `Noe${r.slice(2, 4)}`;
  // Vitrine (sans session), réduite sur ordinateur : marge en haut et en bas.
  await page.goto(shh.origin + "/room/new");
  const ecranVitrine = page.locator("[data-vitrine] .ecran");
  await expect(ecranVitrine).toBeVisible();
  const bv = (await ecranVitrine.boundingBox())!;
  expect(bv.y).toBeGreaterThanOrEqual(64 + 48);
  expect(bv.y + bv.height).toBeLessThanOrEqual(900 - 48);
  // Photos de profil (images du site, même origine, jamais d'initiales), présence (Inès hors ligne,
  // pastille rouge, « vu il y a 12 min »), appels sans badge d'offre (D42-66), échéance dite une fois.
  const photosVitrine = ecranVitrine.locator(".membres .pastille img");
  await expect(photosVitrine).toHaveCount(4);
  for (const src of await photosVitrine.evaluateAll((l) => l.map((i) => (i as HTMLImageElement).src))) expect(new URL(src).origin).toBe(shh.origin);
  expect(await photosVitrine.evaluateAll((l) => l.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect(ecranVitrine.locator(".membres li").filter({ hasText: "Inès" }).locator(".point.hors")).toHaveCount(1);
  await expect(ecranVitrine.locator(".membres li").filter({ hasText: "Inès" })).toContainText("vu il y a 12\u202fmin");
  await expect(ecranVitrine.locator("[data-appels] .badge")).toHaveCount(0); // appels gratuits pour tous (D42-66)
  await expect(ecranVitrine.getByText(/se ferme dans/)).toHaveCount(0);
  // Heure puis coches, dans mes bulles.
  expect(await ecranVitrine.locator(".msg.moi .meta > *").evaluateAll((l) => l.map((e) => e.tagName.toLowerCase()))).toEqual(["time", "span"]);
  // Photo : nom et taille sur une ligne sous la vignette.
  const legende = ecranVitrine.locator(".photo .legende");
  expect((await legende.boundingBox())!.height).toBeLessThan(20);
  await expect(page.locator("[data-rejoindre]")).toContainText("Rejoindre sans compte");
  await photo(page, "salon3-vitrine-pc");
  await page.locator("[data-rejoindre]").screenshot({ path: `${CAPTURES}/salon3-rejoindre-pc.png` });
  await ecranVitrine.locator(".tete").screenshot({ path: `${CAPTURES}/salon3-vitrine-appels-pc.png` });
  {
    const ctxV = await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
    const pv = await ctxV.newPage();
    await pv.goto(shh.origin + "/room/new");
    await expect(pv.locator("[data-vitrine] .membres .pastille img")).toHaveCount(4);
    expect(await pv.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await photo(pv, "salon3-vitrine-tel");
    await pv.locator("[data-rejoindre]").scrollIntoViewIfNeeded();
    await photo(pv, "salon3-rejoindre-tel");
    await ctxV.close();
  }

  await inscrire(page, shh.origin, pseudoA);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);
  // Seul dans le salon, le créateur s'y voit dans « Paramètres du salon » : « (vous) » et la couronne
  // (9 décembre, K : plus de colonne des participants ; une ligne par membre, sans doublon).
  await option(page, "Paramètres de la discussion");
  const moiA = page.locator("#salon-params [data-salon-moi]");
  await expect(moiA).toContainText("(vous)");
  await expect(moiA.locator("[data-couronne]")).toHaveCount(1);
  await expect(page.locator("#salon-params [data-membres] li")).toHaveCount(0);
  await expect(page.locator("#salon-params").getByText("Pseudo de votre compte", { exact: false })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("#salon-params")).toBeHidden();
  // Écran de messagerie (9 décembre, §1), ordinateur : la liste des salons à gauche, avec le logo
  // (retour au site) en bas de la colonne ; ni « Retour au site » ni ‹ dans l'en-tête du salon.
  await expect(page.locator("[data-salons-liste]")).toBeVisible();
  await expect(page.locator("[data-salons-site]")).toHaveAttribute("href", "/");
  await expect(page.locator("[data-salon-accueil]")).toHaveCount(0);
  await expect(page.locator("[data-salon-retour]")).toBeHidden();

  const ctxB = await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const pageB = await ctxB.newPage();
  try {
    await pageB.goto(lien);
    await champ(pageB, "Mot de passe de la discussion").fill(mdp);
    await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
    await expect(titre(pageB, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
    await champ(pageB, "Pseudonyme pour cette discussion").fill(pseudoB);
    // Photo pour ce salon (v3 §7.2) : ré-encodée sur l'appareil, envoyée chiffrée.
    await pageB.locator('input[type="file"][accept="image/*"]').setInputFiles(join(FICHIERS, "foret-brume.jpg"));
    await expect(pageB.locator('img[src^="blob:"]').first()).toBeVisible({ timeout: 30_000 });
    await bouton(pageB, "Entrer dans la discussion").click();
    await expect(fil(pageB)).toBeVisible();

    // Mes messages à droite, ceux des autres à gauche, chez chacun.
    const t1 = `On se retrouve à 21 h devant le cinéma ${r}`;
    await envoyer(page, t1);
    await expect(fil(pageB).locator("p.texte").getByText(t1, { exact: true })).toBeVisible({ timeout: 30_000 });
    const t2 = `Parfait, je prends les billets ${r}`;
    await envoyer(pageB, t2);
    await expect(bulle(page, t2)).toBeVisible({ timeout: 30_000 });
    const droite = async (p: Page, texte: string) => {
      const li = (await bulle(p, texte).locator(".bulle").boundingBox())!; // la bulle (la rangée prend toute la largeur)
      const fl = (await fil(p).boundingBox())!;
      return li.x + li.width / 2 > fl.x + fl.width / 2;
    };
    expect(await droite(page, t1)).toBe(true);
    expect(await droite(page, t2)).toBe(false);
    expect(await droite(pageB, t2)).toBe(true);
    expect(await droite(pageB, t1)).toBe(false);
    // Coches dans la bulle, après l'heure, sur mes messages seulement : « Vu » quand B l'a vu.
    await expect(bulle(page, t1).locator(".coche")).toHaveText("Vu", { timeout: 30_000 });
    await expect(bulle(page, t1).locator(".coche.vu svg path")).toHaveCount(2);
    await expect(bulle(page, t2).locator(".coche")).toHaveCount(0);
    const ordre = await bulle(page, t1).locator(".meta > :not(.minuteur, .sep-m)").evaluateAll((els) => els.map((e) => (e.tagName === "TIME" ? "time" : e.className.split(" ")[0])));
    expect(ordre).toEqual(["time", "coche"]);
    // Lu : deux coches bleues (envoyé : une grise, reçu : deux grises).
    // Bleu « lu » du thème en cours (--lu : #6CB6FF en sombre, #1D63B8 en clair ; thème de
    // l'appareil par défaut depuis le 4 décembre).
    const bleu = await bulle(page, t1).locator(".coche.vu").evaluate((e) => {
      const sonde = document.createElement("span");
      sonde.style.color = "var(--lu)";
      e.append(sonde);
      const attendu = getComputedStyle(sonde).color;
      sonde.remove();
      return { vu: getComputedStyle(e).color, attendu };
    });
    expect(["rgb(108, 182, 255)", "rgb(29, 99, 184)"]).toContain(bleu.vu);
    expect(bleu.vu).toBe(bleu.attendu);
    // Présence (Paramètres du salon, 9 décembre) : la photo de B (déchiffrée, adresse blob:) et sa
    // pastille verte, chez A ; « en ligne » en texte ; sous le nom du salon, peu de monde en ligne :
    // les pseudos (« B en ligne ») ; plus de 3 autres : le nombre.
    await expect(page.locator("[data-salon-etat] [data-en-ligne-texte]")).toHaveText(`${pseudoB} en ligne`);
    await expect(pageB.locator("[data-salon-accueil]")).toBeVisible(); // téléphone aussi (8 décembre)
    await expect(pageB.locator("[data-salon-accueil]")).toContainText("Retour");
    await option(pageB, "Membres");
    await expect(pageB.locator("#salon-params [data-membres] li").filter({ hasText: pseudoA }).locator("[data-couronne]")).toHaveCount(1); // couronne du créateur
    await pageB.keyboard.press("Escape");
    await option(page, "Paramètres de la discussion");
    const presB = page.locator("#salon-params [data-membres] li").filter({ hasText: pseudoB });
    await expect(presB.locator("img")).toHaveAttribute("src", /^blob:/, { timeout: 30_000 });
    await expect(presB.locator(".point.en")).toHaveCount(1);
    await expect(presB).toContainText("en ligne");
    await page.keyboard.press("Escape");
    // Modifié : mention avant l'heure.
    await bulle(pageB, t2).getByRole("button", { name: "Actions du message" }).click();
    await bulle(pageB, t2).getByRole("menuitem", { name: "Modifier" }).click();
    const t2b = `Parfait, je prends les billets pour nous deux ${r}`;
    await saisie(pageB).fill(t2b);
    await zone(pageB).getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(bulle(page, t2b).locator(".modifie")).toHaveText("modifié", { timeout: 30_000 });
    expect(await bulle(page, t2b).locator(".meta > :not(.minuteur, .sep-m)").evaluateAll((els) => els.map((e) => (e.tagName === "TIME" ? "time" : e.className.split(" ")[0])))).toEqual(["modifie", "time"]);
    // Décompte de l'effacement (règle par défaut : 5 min après lecture) : un fil au pied de la bulle
    // (12 décembre), le temps en texte pour les lecteurs d'écran.
    await expect(bulle(page, t2b).locator(".bulle > [data-decompte]")).toBeVisible({ timeout: 30_000 });
    await expect(bulle(page, t2b).locator("[data-decompte] + .sr-only")).toContainText(/\d\s(min|s)/u);
    const t3 = `Je garde une place près de l'allée ${r}`;
    await envoyer(page, t3);
    await expect(bulle(pageB, t3)).toBeVisible({ timeout: 30_000 });
    await expect(bulle(page, t3).locator(".coche")).toHaveText("Vu", { timeout: 30_000 });
    await photo(page, "salon2-conversation-pc");
    await photo(pageB, "salon2-conversation-tel");
    await bulle(page, t2b).scrollIntoViewIfNeeded();
    await bulle(page, t2b).screenshot({ path: `${CAPTURES}/salon2-ephemere-accuses-pc.png` });
    expect(await axe(page)).toEqual([]);

    // Message image : la vignette, puis une ligne discrète « nom coupé · taille » et « Enregistrer ».
    const nomImage = `photo-du-lac-gele-au-petit-matin-${r}.jpg`;
    await zone(page).locator('input[type="file"]').first().setInputFiles([{ name: nomImage, mimeType: "image/jpeg", buffer: readFileSync(join(FICHIERS, "lac-gele.jpg")) }]);
    for (const p of [page, pageB]) {
      const li = fil(p).locator("li.msg").filter({ has: p.locator("img.img") }).last();
      await expect(li.locator("img.img")).toBeVisible({ timeout: 60_000 });
      const lg = li.locator(".legende");
      await expect(lg).toContainText(/\d(,\d)?\s?(Ko|Mo)/);
      await expect(lg.getByRole("button", { name: "Enregistrer" })).toBeVisible();
      const [bi, bl] = [(await li.locator("img.img").boundingBox())!, (await lg.boundingBox())!];
      expect(bl.height).toBeLessThan(50);
      expect(bl.width).toBeLessThanOrEqual(bi.width + 1);
      expect(await lg.locator(".nom").evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true); // nom long coupé
      await expect(lg.locator(".nom")).toHaveAttribute("title", nomImage);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(p.viewportSize()!.width);
    }
    await photo(page, "salon3-image-pc");
    await photo(pageB, "salon3-image-tel");


    // Message retiré : « Message retiré » tient sur une ligne (la bulle ne se resserre plus).
    const t5 = `Je retire ceci ${r}`;
    await envoyer(page, t5);
    await expect(bulle(pageB, t5)).toBeVisible({ timeout: 30_000 });
    await bulle(page, t5).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, t5).getByRole("menuitem", { name: "Retirer pour tous" }).click();
    await page.getByRole("dialog", { name: "Retirer pour tous" }).getByRole("button", { name: "Retirer pour tous" }).click();
    for (const p of [page, pageB]) {
      const retire = fil(p).locator("p.retire").last();
      await expect(retire).toHaveText("Message retiré", { timeout: 30_000 });
      expect((await retire.boundingBox())!.height).toBeLessThan(30);
    }

    // Paramètres : panneau latéral (ordinateur), feuille du bas (téléphone) ; Échap le ferme.
    // Menu « ⋮ » des options (5 décembre) : « Paramètres du salon » y est ; le focus revient au « ⋮ ».
    const params = page.locator("[data-salon-options]");
    await expect(params).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("complementary")).toHaveCount(0); // plus de colonne à droite
    await option(page, "Paramètres de la discussion");
    const panneau = page.getByRole("dialog", { name: "Paramètres de la discussion" });
    await expect(panneau).toBeVisible();
    await fini(page);
    await expect(panneau.getByText(pseudoB, { exact: true })).toBeVisible();
    const bp = (await panneau.boundingBox())!;
    expect(bp.x + bp.width).toBeGreaterThan(1430);
    expect(bp.height).toBeGreaterThan(850);
    await photo(page, "salon2-parametres-pc");
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(panneau).toHaveCount(0);
    await expect(params).toBeFocused();
    // Participant : « Membres » (règle d'effacement comprise, ouverte à tous).
    await option(pageB, "Membres");
    const feuille = pageB.getByRole("dialog", { name: "Membres" });
    await expect(feuille).toBeVisible();
    await fini(pageB);
    const bf = (await feuille.boundingBox())!;
    expect(Math.round(bf.y + bf.height)).toBe(844);
    await photo(pageB, "salon2-parametres-tel");
    // Règle d'effacement « Dès lu » (depuis la feuille ; plus de « 1 min » depuis le 12 décembre),
    // puis un message qui s'efface pour de bon.
    await feuille.locator("label").filter({ has: pageB.getByRole("radio", { name: "Dès lu" }) }).click();
    await pageB.keyboard.press("Escape");
    await expect(fil(page).getByText(`${pseudoB} a réglé l'effacement après lecture\u202f: Dès lu`)).toBeVisible({ timeout: 30_000 });
    const t4 = `Ce message part dès qu'il est lu ${r}`;
    await envoyer(pageB, t4);
    await expect(bulle(page, t4)).toBeVisible({ timeout: 30_000 });
    // Lu chez A (« vu » après 1 s à l'écran) : la photo au-dessus a pu grandir après le défilement.
    await bulle(page, t4).scrollIntoViewIfNeeded();
    await expect(bulle(page, t4).locator("[data-decompte]")).toBeVisible({ timeout: 30_000 });
    await photo(pageB, "salon2-ephemere-tel");
    await expect(bulle(page, t4)).toHaveCount(0, { timeout: 120_000 });
    await expect(bulle(pageB, t4)).toHaveCount(0, { timeout: 120_000 });

    // Hors ligne : C entre puis ferme son onglet ; chez A et B, pastille rouge et dernière connexion.
    {
      const ctxC = await (browser as Browser).newContext({ locale: "fr-FR", timezoneId: "Europe/Paris" });
      const pageC = await ctxC.newPage();
      const pseudoC = `Ines${r.slice(0, 2)}`;
      await pageC.goto(lien);
      await champ(pageC, "Mot de passe de la discussion").fill(mdp);
      await bouton(pageC, "Continuer").or(bouton(pageC, "Plus tard")).click();
      await expect(titre(pageC, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
      await champ(pageC, "Pseudonyme pour cette discussion").fill(pseudoC);
      await bouton(pageC, "Entrer dans la discussion").click();
      await expect(fil(pageC)).toBeVisible();
      await option(page, "Paramètres de la discussion");
      await option(pageB, "Membres");
      const presC = page.locator("#salon-params [data-membres] li").filter({ hasText: pseudoC });
      await expect(presC.locator(".point.en")).toHaveCount(1, { timeout: 30_000 });
      await ctxC.close();
      for (const p of [page, pageB]) {
        const pc = p.locator("#salon-params [data-membres] li").filter({ hasText: pseudoC });
        await expect(pc.locator(".point.hors")).toHaveCount(1, { timeout: 60_000 });
        await expect(pc).toContainText(/vu à l'instant|vu il y a 1\u202fmin/);
        // Sans photo annoncée : l'initiale sur sa couleur (avatar par défaut, v3 §7.2).
        await expect(pc.locator(".ini")).toHaveText("I");
      }
      // En ligne d'abord : B avant C chez A.
      await expect(page.locator("#salon-params [data-membres] li").first()).toContainText(pseudoB);
      for (const p of [page, pageB]) await p.evaluate(() => window.scrollTo(0, 0));
      await photo(page, "salon3-presence-pc");
      await photo(pageB, "salon3-presence-tel");
      expect(await axe(page)).toEqual([]);
      for (const p of [page, pageB]) {
        await p.keyboard.press("Escape");
        await expect(p.locator("#salon-params")).toBeHidden();
      }
    }

    // Fin : la créatrice détruit le salon ; chez l'invité, « Conversation terminée » et l'heure.
    // Premier essai refusé par le serveur (429) : l'erreur est dite avec « Réessayer », rien n'est
    // dit « détruit » et l'invité reste dans le salon ; le second essai passe.
    let refus = 0;
    await page.route("**/api/rooms/destroy", async (route) => {
      if (refus++ === 0) return route.fulfill({ status: 429, contentType: "application/json", headers: { "Retry-After": "1" }, body: JSON.stringify({ error: "limit" }) });
      return route.continue();
    });
    await option(page, "Paramètres de la discussion");
    await panneau.getByRole("button", { name: "Détruire la discussion" }).first().click();
    await panneau.getByRole("button", { name: "Détruire la discussion" }).last().click();
    await expect(panneau.locator("[data-detruire-echec]")).toHaveText("La destruction n'a pas abouti. Réessayez.");
    await expect(page.getByText("Cette discussion a été détruite.", { exact: false })).toHaveCount(0);
    await expect(titre(pageB, "Conversation terminée")).toHaveCount(0);
    await panneau.getByRole("button", { name: "Réessayer", exact: true }).click();
    await expect(titre(pageB, "Conversation terminée")).toBeVisible({ timeout: 30_000 });
    await expect(pageB.getByText(/^Terminée le \d{1,2}\s\S+\sà\s\d{1,2}\u202fh\u202f\d{2}$/)).toBeVisible();
    await expect(pageB.getByRole("link", { name: "Créer une discussion" })).toBeVisible();
    await photo(pageB, "salon2-termine-tel");
    expect(await axe(pageB)).toEqual([]);
    await expect(titre(page, "Conversation terminée")).toBeVisible({ timeout: 30_000 });
    await photo(page, "salon2-termine-pc");
    // Adresse d'un salon fini ouverte plus tard : jamais « Page introuvable », ni date.
    await pageB.goto(lien);
    await expect(titre(pageB, "Discussion introuvable")).toBeVisible({ timeout: 30_000 });
    await expect(pageB.getByText("Page introuvable")).toHaveCount(0);
    await expect(pageB.getByText(/^Terminée le/)).toHaveCount(0);
    await photo(pageB, "salon2-termine-lien-tel");
    await page.goto(lien);
    await expect(titre(page, "Discussion introuvable")).toBeVisible({ timeout: 30_000 });
    await photo(page, "salon2-termine-lien-pc");
    expect(await axe(page)).toEqual([]);
  } finally {
    await ctxB.close();
  }
});
