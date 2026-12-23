// Salon façon application de messagerie (passe d'interface du 25 novembre) : vrai binaire Go avec
// SHH_SALONS=1 et SHH_COMPTES=1, site avec compte (comptes-site.ts), comme salon2.spec.ts.
// La créatrice sur ordinateur (1440 × 900), un invité sur téléphone (390 × 844), une troisième
// personne sur ordinateur. Vérifie la mise en page d'application : en-tête et saisie fixes, seul
// le fil défile, aucun défilement de la page ; séries de bulles (nom et photo sur le premier
// message d'une série), séparateur du jour, messages système centrés ; boutons d'appel dans leur
// cadre des appels, ouverts à tous ; saisie collée en bas, clavier virtuel compris. Captures
// test-results/captures/salon4-*.png (ou SALON4_CAPTURES). Chromium seulement (passkey).
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { axe, expect, test as base } from "./fixtures";
import { quitterCompteCree } from "./inscription-helpers";

const CAPTURES = process.env.SALON4_CAPTURES ?? fileURLToPath(new URL("../test-results/captures", import.meta.url));
const PREFIXE = process.env.SALON4_PREFIXE ?? "salon4";
const FICHIERS = fileURLToPath(new URL("./files", import.meta.url));

// Appels proposés (relais déclaré, paiement activé) : les boutons d'appel s'affichent ; aucun appel
// n'est passé ici, le relais n'a pas besoin de répondre.
const SECRET = join(mkdtempSync(join(tmpdir(), "shh-salon4-")), "turn.secret");
writeFileSync(SECRET, randomBytes(24).toString("hex") + "\n");
chmodSync(SECRET, 0o600);

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => {
    await use(await siteComptes());
    rmSync(dirname(SECRET), { recursive: true, force: true });
  }, { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) =>
    use({
      comptes: { cle: new Uint8Array(randomBytes(32)) },
      paiement: true,
      env: { SHH_STATIC_DIR: site, SHH_TURN_URLS: "turn:127.0.0.1:3478?transport=udp", SHH_TURN_SECRET_FILE: SECRET },
    }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(420_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salon4.spec.ts : une seule fois, sur Chromium ordinateur (l'invité ouvre son propre contexte de téléphone)");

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
const fini = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

async function photo(page: Page, nom: string): Promise<void> {
  mkdirSync(CAPTURES, { recursive: true });
  await fini(page);
  await page.screenshot({ path: `${CAPTURES}/${PREFIXE}-${nom}.png` });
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
  await bouton(page, "Copier").click(); // « Je l'ai notée » attend la clé copiée ou téléchargée
  await bouton(page, "Je l'ai notée").click();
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
async function rejoindre(page: Page, lien: string, mdp: string, pseudo: string, image?: string): Promise<void> {
  await page.goto(lien);
  await champ(page, "Mot de passe de la discussion").fill(mdp);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await expect(titre(page, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(page, "Pseudonyme pour cette discussion").fill(pseudo);
  if (image) {
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles(join(FICHIERS, image));
    await expect(page.locator('img[src^="blob:"]').first()).toBeVisible({ timeout: 30_000 });
  }
  await bouton(page, "Entrer dans la discussion").click();
  await expect(fil(page)).toBeVisible();
}

test("salon façon application : en-tête et saisie fixes, séries, jour, appels encadrés", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const pseudoA = `Camille${r.slice(0, 2)}`;
  const pseudoB = `Noe${r.slice(2, 4)}`;
  const pseudoC = `Ines${r.slice(4, 6)}`;

  // --- Vitrine (sans session) ---------------------------------------------------------------------
  await page.goto(shh.origin + "/room/new");
  const ecranVitrine = page.locator("[data-vitrine] .ecran");
  await expect(ecranVitrine).toBeVisible();
  await photo(page, "vitrine-pc");
  {
    const ctxV = await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
    const pv = await ctxV.newPage();
    await pv.goto(shh.origin + "/room/new");
    await expect(pv.locator("[data-vitrine] .ecran")).toBeVisible();
    expect(await pv.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await pv.locator("[data-vitrine]").scrollIntoViewIfNeeded();
    await photo(pv, "vitrine-tel");
    await ctxV.close();
  }

  // --- Créatrice, invité sur téléphone, troisième personne ---------------------------------------
  await inscrire(page, shh.origin, pseudoA);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);

  const ctxB = await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const pageB = await ctxB.newPage();
  const ctxC = await (browser as Browser).newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const pageC = await ctxC.newPage();
  try {
    await rejoindre(pageB, lien, mdp, pseudoB, "foret-brume.jpg");
    await rejoindre(pageC, lien, mdp, pseudoC);

    // --- Une conversation : séries, réponse, pièces, réaction --------------------------------------
    const m = [
      [page, `Salut ! On s'organise pour samedi ? ${r}`],
      [page, `J'ai réservé la salle de 14 h à 18 h. ${r}`],
      [pageB, `Top, je ramène les jeux ${r}`],
      [pageB, `Et des crêpes ${r}`],
      [pageC, `Je peux venir vers 15 h, ça vous va ? ${r}`],
      [page, `Parfait, on t'attend. Pense à prendre la rallonge pour le projecteur, celle de l'an dernier ne marche plus. ${r}`],
    ] as const;
    for (const [p, x] of m) {
      await envoyer(p, x);
      for (const q of [page, pageB, pageC]) await expect(bulle(q, x)).toBeVisible({ timeout: 30_000 });
    }
    // Pièces : un PDF (invité), une photo (créatrice).
    await zone(pageB).locator('input[type="file"]').first().setInputFiles(join(FICHIERS, "contrat.pdf"));
    // PDF que le nettoyage ne sait pas traiter : envoyé tel quel, après confirmation.
    const telQuel = bouton(pageB, "Envoyer tel quel");
    await expect(telQuel.or(fil(pageB).getByText("contrat.pdf", { exact: true }))).toBeVisible({ timeout: 30_000 });
    if (await telQuel.isVisible()) await telQuel.click();
    await expect(fil(page).getByText("contrat.pdf", { exact: true })).toBeVisible({ timeout: 60_000 });
    await zone(page).locator('input[type="file"]').first().setInputFiles(join(FICHIERS, "lac-gele.jpg"));
    for (const q of [page, pageB]) await expect(fil(q).locator("img.img").last()).toBeVisible({ timeout: 60_000 });
    const fin = `Super, merci pour la photo ! ${r}`;
    await envoyer(pageB, fin);
    await expect(bulle(page, fin)).toBeVisible({ timeout: 30_000 });
    await bulle(page, fin).getByRole("button", { name: "Actions du message" }).click();
    await bulle(page, fin).getByRole("button", { name: "Réagir 👍" }).click();
    await expect(bulle(pageB, fin).locator(".reactions")).toContainText("👍 1", { timeout: 30_000 });
    // Menu d'un message (9 décembre, H1) : fermé après une réaction, par un appui à côté (sur le fond
    // flouté) et par Échap ; un seul ouvert à la fois (le fond recouvre le reste) ; icônes dans la carte.
    const menus = page.locator("[data-menu-msg]");
    await expect(menus).toHaveCount(0);
    await bulle(page, fin).getByRole("button", { name: "Actions du message" }).click();
    await expect(menus).toHaveCount(1);
    await expect(menus.getByRole("menuitem").first().locator("svg")).toBeVisible();
    await photo(page, "menu-message-pc");
    await bulle(pageB, fin).getByRole("button", { name: "Actions du message" }).click();
    await photo(pageB, "menu-message-tel");
    await pageB.keyboard.press("Escape");
    await expect(pageB.locator("[data-menu-msg]")).toHaveCount(0);
    await page.mouse.click(2, 2);
    await expect(menus).toHaveCount(0);
    await bulle(page, m[1][1]).getByRole("button", { name: "Actions du message" }).click();
    await expect(menus).toHaveCount(1);
    await expect(bulle(page, m[1][1]).locator("[data-menu-msg]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(menus).toHaveCount(0);
    // Retour au dernier message (le clic sur m[1][1] a fait défiler le fil vers le haut). Le clic
    // sur son ⋮ ne fait défiler que jusqu'au bouton : le fil est ramené en bas comme le ferait la
    // personne ; le site doit ensuite l'y garder.
    await bulle(page, fin).getByRole("button", { name: "Actions du message" }).click();
    await page.keyboard.press("Escape");
    await expect(menus).toHaveCount(0);
    await fil(page).evaluate((z) => (z.scrollTop = z.scrollHeight));
    await expect(bulle(page, m[1][1]).locator(".coche")).toHaveText(/Vu/, { timeout: 30_000 });

    // Mise en page d'application : la page ne défile pas, le fil oui ; en-tête en haut, saisie
    // collée en bas de la fenêtre ; aucun défilement horizontal (ordinateur et téléphone).
    for (const [p, w, h] of [[page, 1440, 900], [pageB, 390, 844]] as const) {
      // Le fil revient en bas à l'image suivante (ResizeObserver du site) quand il grandit (coche
      // « Vu », réaction, photo décodée) : la mesure ENTIÈRE est reprise jusqu'à ce qu'elle voie
      // le fil en bas. Une mesure prise entre le changement et cette image le voit au-dessus du
      // bas (sous charge : 82 px, une ligne de plus) ; attendre le bas dans une lecture puis tout
      // mesurer dans une seconde laissait passer une croissance entre les deux.
      let mes = { page: 0, larg: 0, defile: false, bas: Infinity, saisie: 0, tete: 0 };
      await expect
        .poll(async () => {
          mes = await p.evaluate(() => {
            const z = document.querySelector<HTMLElement>("[role=log]")!;
            const s = document.querySelector<HTMLElement>(".saisie")!.getBoundingClientRect();
            const t = document.querySelector<HTMLElement>(".tete")!.getBoundingClientRect();
            return { page: document.scrollingElement!.scrollHeight, larg: document.documentElement.scrollWidth, defile: z.scrollHeight > z.clientHeight, bas: z.scrollHeight - z.scrollTop - z.clientHeight, saisie: s.bottom, tete: t.top };
          });
          return mes.bas;
        })
        .toBeLessThanOrEqual(2);
      expect(mes.page).toBeLessThanOrEqual(h);
      expect(mes.larg).toBeLessThanOrEqual(w);
      expect(mes.defile).toBe(true); // fil long : il défile, seul
      expect(mes.bas).toBeLessThanOrEqual(2); // en bas, sur le dernier message
      expect(Math.round(mes.saisie)).toBe(h);
      expect(mes.tete).toBeLessThanOrEqual(w < 900 ? 0 : 64); // téléphone : plein écran ; ordinateur : sous la barre du site
    }
    // Séries : le nom sur le premier message d'une série, la photo au pied de la série (sur son
    // dernier message) ; jour « Aujourd'hui ».
    await fil(pageC).evaluate((z) => (z.scrollTop = 0));
    for (const q of [pageB, pageC]) {
      await expect(bulle(q, m[0][1]).locator(".auteur")).toHaveText(pseudoA);
      await expect(bulle(q, m[0][1]).locator(".gout .avatar")).toHaveCount(0);
      await expect(bulle(q, m[1][1]).locator(".auteur")).toHaveCount(0);
      await expect(bulle(q, m[1][1]).locator(".gout .avatar")).toHaveCount(1);
      await expect(fil(q).locator("li.jour")).toHaveText(["Aujourd'hui"]);
    }
    const ecart = async (q: Page, a: string, b: string) => (await bulle(q, b).boundingBox())!.y - ((await bulle(q, a).boundingBox())!.y + (await bulle(q, a).boundingBox())!.height);
    expect(await ecart(pageC, m[0][1], m[1][1])).toBeLessThanOrEqual(4); // dans une série : serré
    expect(await ecart(pageC, m[1][1], m[2][1])).toBeGreaterThanOrEqual(8); // entre deux séries : de l'air
    await photo(pageC, "debut-pc-invite");
    await fil(pageC).evaluate((z) => (z.scrollTop = z.scrollHeight));
    // Appels : un groupe « Appels » encadré, ouvert à tous sans étiquette d'offre (appels gratuits, D42-66).
    const appels = page.getByRole("group", { name: "Appels", exact: true });
    await expect(appels.locator(".badge")).toHaveCount(0);
    await expect(appels.getByRole("button", { name: "Appel audio", exact: true })).toBeEnabled();
    // Bouton rond : « Envoyer » dès qu'il y a du texte, sinon « Message vocal ».
    await expect(zone(page).getByRole("button", { name: "Envoyer", exact: true })).toHaveCount(0);
    await expect(zone(page).getByRole("button", { name: "Message vocal", exact: true })).toBeVisible();

    // Barre de saisie (demande du propriétaire du 6 décembre, comme une messagerie connue) : de
    // gauche à droite « + », champ (émojis dedans), appareil photo (téléphone seulement, champ
    // vide), micro tout à droite ; « Envoyer » remplace le micro (et l'appareil photo) dès qu'il y
    // a du texte. Cibles de 44 px au téléphone.
    const ordre = (q: Page) =>
      q.locator(".saisie .ligne").evaluate((l) =>
        [...l.querySelectorAll<HTMLElement>("[data-joindre-plus], .champ, [data-joindre-camera], button.micro, button.envoi")]
          .filter((e) => e.getBoundingClientRect().width > 0)
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
          .map((e) => (e.matches(".champ") ? "champ" : e.getAttribute("aria-label"))),
      );
    expect(await ordre(page)).toEqual(["Joindre des fichiers", "champ", "Message vocal"]);
    expect(await ordre(pageB)).toEqual(["Joindre des fichiers", "champ", "Prendre une photo ou une vidéo", "Message vocal"]);
    // J1 (9 décembre) : pas de bouton émoji sur téléphone (le clavier en a) ; sur ordinateur, dans le champ.
    await expect(zone(pageB).getByRole("button", { name: "Émojis", exact: true })).toHaveCount(0);
    await expect(zone(page).locator(".champ").getByRole("button", { name: "Émojis", exact: true })).toBeVisible();
    for (const b of await zone(pageB).locator(".ligne button:visible").all()) {
      const box = (await b.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await saisie(pageB).fill("Bientôt");
    expect(await ordre(pageB)).toEqual(["Joindre des fichiers", "champ", "Envoyer"]);
    await saisie(pageB).fill("");
    // Sélecteurs : tout fichier (plusieurs), galerie (photos et vidéos, plusieurs), appareil photo
    // (téléphone : capture directe ; à l'ordinateur, pas de bouton, il ferait double emploi).
    await expect(zone(page).locator('[data-joindre="document"]')).toHaveAttribute("multiple", "");
    await expect(zone(page).locator('[data-joindre="document"]')).not.toHaveAttribute("accept");
    await expect(zone(page).locator('[data-joindre="galerie"]')).toHaveAttribute("accept", "image/*,video/*");
    await expect(zone(page).locator('[data-joindre="galerie"]')).toHaveAttribute("multiple", "");
    await expect(zone(page).locator('[data-joindre="camera"]')).toHaveCount(0);
    await expect(zone(pageB).locator('[data-joindre="camera"]')).toHaveAttribute("capture", "environment");
    await expect(zone(pageB).locator('[data-joindre="camera"]')).toHaveAttribute("accept", "image/*,video/*");
    // Ordinateur : « + » ouvre un menu au clavier (focus sur le premier choix, flèches, Échap rend
    // le focus au « + ») ; « Document » ouvre le choix de fichiers et la pièce part comme avant.
    const plus = zone(page).getByRole("button", { name: "Joindre des fichiers", exact: true });
    for (const q of [page, pageB]) await expect(zone(q).getByRole("button", { name: "Joindre des fichiers", exact: true })).toHaveCSS("opacity", "1");
    await plus.focus();
    await page.keyboard.press("Enter");
    const menuJoints = page.locator("#salon-joints");
    await expect(menuJoints).toBeVisible();
    await expect(plus).toHaveAttribute("aria-expanded", "true");
    await expect(menuJoints.getByRole("button")).toHaveText(["Document", "Photos et vidéos"]);
    await expect(menuJoints.getByRole("button", { name: "Document" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menuJoints.getByRole("button", { name: "Photos et vidéos" })).toBeFocused();
    await photo(page, "joindre-menu-pc");
    await page.keyboard.press("Escape");
    await expect(menuJoints).toBeHidden();
    await expect(plus).toBeFocused();
    await plus.click();
    const [choixDoc] = await Promise.all([page.waitForEvent("filechooser"), menuJoints.getByRole("button", { name: "Document" }).click()]);
    expect(choixDoc.isMultiple()).toBe(true);
    await expect(menuJoints).toBeHidden();
    await choixDoc.setFiles([{ name: `notes-${r}.txt`, mimeType: "text/plain", buffer: Buffer.from(`Notes ${r}`) }]);
    await expect(fil(pageB).getByText(`notes-${r}.txt`, { exact: true })).toBeVisible({ timeout: 60_000 });
    // Téléphone : « + » ouvre une feuille du bas ; « Photos et vidéos » ouvre la galerie.
    await zone(pageB).getByRole("button", { name: "Joindre des fichiers", exact: true }).click();
    const feuille = pageB.getByRole("dialog", { name: "Joindre", exact: true });
    await expect(feuille).toBeVisible();
    await expect(feuille.locator("[data-joindre-choix]")).toHaveCount(2);
    await photo(pageB, "joindre-feuille-tel");
    const [choixGal] = await Promise.all([pageB.waitForEvent("filechooser"), feuille.locator('[data-joindre-choix="galerie"]').click()]);
    expect(choixGal.isMultiple()).toBe(true);
    await expect(feuille).toBeHidden();
    await choixGal.setFiles([]);
    // En-tête (maquette du 13 décembre) : appel vocal, vidéo, Fichiers, puis « ⋮ » ; sur téléphone,
    // l'appel vocal et « ⋮ », qui porte Fichiers et l'appel vidéo.
    for (const [q, attendus] of [
      [page, ["Appel audio", "Appel vidéo", "Fichiers", "Options de la discussion"]],
      [pageB, ["Appel audio", "Options de la discussion"]],
    ] as const) {
      const noms = await q.locator(".tete .boutons").evaluate((b) => [...b.querySelectorAll<HTMLElement>("button")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute("aria-label")));
      expect(noms).toEqual(attendus);
      await expect(q.locator(".tete [data-appels] button")).toHaveCount(2);
    }
    await pageB.locator("[data-salon-options]").click();
    await expect(pageB.locator("[data-opt-fichiers]")).toBeVisible();
    await expect(pageB.locator("[data-opt-video]")).toBeVisible();
    await pageB.keyboard.press("Escape");
    await expect(pageB.locator("[data-opt-fichiers]")).toBeHidden();

    await photo(page, "conversation-pc");
    await photo(pageB, "conversation-tel");
    await photo(pageC, "conversation-pc-invite");
    expect(await axe(page)).toEqual([]);
    expect(await axe(pageB)).toEqual([]);

    // Téléphone, clavier virtuel ouvert (fenêtre réduite, comme Chrome sur Android) : saisie en bas.
    await saisie(pageB).focus();
    await saisie(pageB).fill("Je regarde les horaires");
    await pageB.setViewportSize({ width: 390, height: 500 });
    await expect.poll(async () => Math.round((await pageB.locator(".saisie").boundingBox())!.y + (await pageB.locator(".saisie").boundingBox())!.height)).toBe(500);
    await expect(saisie(pageB)).toBeInViewport();
    await expect(pageB.locator("header.tete")).toBeInViewport(); // en-tête du salon (les pièces ont aussi un span.tete)
    await photo(pageB, "clavier-tel");
    await pageB.setViewportSize({ width: 390, height: 844 });
    await saisie(pageB).fill("");

    // MOBILE-1 (campagne d'essais du 6 décembre) : à 320 px, une adresse de 200 caractères sans
    // espace ne pousse plus le bouton « Envoyer » hors de l'écran ni la page en largeur.
    await pageB.setViewportSize({ width: 320, height: 700 });
    await saisie(pageB).fill("https://exemple.test/" + "a".repeat(179));
    const envoyerB = zone(pageB).getByRole("button", { name: "Envoyer", exact: true });
    await expect(envoyerB).toBeInViewport({ ratio: 1 });
    expect(await pageB.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await saisie(pageB).fill("");
    await pageB.setViewportSize({ width: 390, height: 844 });

    // Paramètres de la discussion (créatrice, ordinateur) ; « Membres » pour les autres (téléphone).
    await option(page, "Paramètres de la discussion");
    await expect(page.getByRole("dialog", { name: "Paramètres de la discussion" })).toBeVisible();
    await photo(page, "parametres-pc");
    await page.keyboard.press("Escape");
    await option(pageB, "Membres");
    await expect(pageB.getByRole("dialog", { name: "Membres" })).toBeVisible();
    await photo(pageB, "parametres-tel");
    await pageB.keyboard.press("Escape");

    // Appels : boutons de l'en-tête (gratuits 2 min par salon, toujours par le relais, 6 décembre).
    await expect(page.locator("[data-appels]")).toBeVisible({ timeout: 30_000 });
    await page.locator("header.tete").screenshot({ path: `${CAPTURES}/${PREFIXE}-appels-pc.png` });
    await pageB.locator("header.tete").screenshot({ path: `${CAPTURES}/${PREFIXE}-appels-tel.png` });
  } finally {
    await ctxB.close();
    await ctxC.close();
  }
});
