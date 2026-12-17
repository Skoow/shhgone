// Salon à entrée libre (D42-113, conception docs/conception/specs/2026-12-08-salon-entree-libre-design.md),
// vrais navigateurs, vrai serveur : (1) un invité entre alors que personne n'est en ligne ; (2) un
// membre qui ferme la page revient (invité sans compte avec le lien et le mot de passe, créatrice
// avec compte depuis « Salons »), sans prendre une seconde place et sans qu'un autre membre soit en
// ligne ; (3) exclusion : l'exclu est refusé avec l'ancien lien et l'ancien mot de passe, le membre
// restant continue sans rien faire, la créatrice voit le nouveau lien et le nouveau mot de passe
// (masqué) dans « Salons ».
import { randomBytes } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { confirmerSalons, creerSalonInvitez, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salon-entree-libre.spec.ts : une seule fois, sur Chromium ordinateur");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const saisie = (page: Page) => page.getByLabel("Message", { exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const texte = (page: Page, x: string) => fil(page).locator("p.texte").getByText(x, { exact: true });
const cartes = (page: Page) => page.locator("[data-share-card]");
const option = async (page: Page, name: string) => {
  await page.locator("[data-salon-options]").click();
  await page.locator("#salon-options").getByRole("button", { name, exact: true }).click();
};

/**
 * Nombre des autres sièges occupés, lu dans « Membres » (« Paramètres de la discussion » pour la
 * créatrice ; messagerie du 9 décembre : l'en-tête ne montre plus les places libres) ; la feuille
 * est refermée.
 */
async function sieges(page: Page): Promise<number> {
  await page.locator("[data-salon-options]").click();
  await page.locator("[data-opt-params]").click();
  const l = page.locator("[data-membres] > li");
  await expect(l.first()).toBeVisible({ timeout: 30_000 });
  const n = await l.count();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-membres]")).toHaveCount(0);
  return n;
}

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  await champ(page, "Pseudo").fill(pseudo);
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
}

async function envoyer(page: Page, x: string): Promise<void> {
  await saisie(page).fill(x);
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(texte(page, x)).toBeVisible();
}

/** Nouvelle personne (navigateur à part, adresse à part pour le serveur). */
async function personne(browser: Browser, ip: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await ctx.setExtraHTTPHeaders({ "X-Shh-Client-IP": ip });
  return ctx.newPage();
}

async function entrer(p: Page, lien: string, mdp: string, pseudo: string): Promise<void> {
  await p.goto(lien);
  await champ(p, "Mot de passe de la discussion").fill(mdp);
  await bouton(p, "Continuer").or(bouton(p, "Plus tard")).click();
  await expect(titre(p, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(p, "Pseudonyme pour cette discussion").fill(pseudo);
  await bouton(p, "Entrer dans la discussion").click();
  await expect(fil(p)).toBeVisible();
}

/** Revient avec le lien et le mot de passe (preuve de membre gardée sur l'appareil) : aucune explication ni pseudonyme. */
async function revenir(p: Page, lien: string, mdp: string): Promise<void> {
  await p.goto(lien);
  await champ(p, "Mot de passe de la discussion").fill(mdp);
  await bouton(p, "Continuer").or(bouton(p, "Plus tard")).click();
  await expect(fil(p)).toBeVisible({ timeout: 60_000 });
  await expect(titre(p, "Une discussion qui s'efface")).toHaveCount(0);
}

async function creer(page: Page, origin: string, pseudo: string): Promise<{ lien: string; mdp: string }> {
  await inscrire(page, origin, pseudo);
  await quitterCompteCree(page);
  // Messagerie du 9 décembre : la créatrice est aussitôt dans le salon, « Invitez » en tête.
  const { lien, mdp } = await creerSalonInvitez(page);
  // Plus d'encart « Entrez maintenant » : l'entrée ne dépend plus d'un membre en ligne.
  await expect(page.getByText("Entrez maintenant", { exact: false })).toHaveCount(0);
  return { lien, mdp };
}

test("personne en ligne : un invité entre seul ; fermer la page puis revenir rend la même place, sans autre membre en ligne", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const pseudoB = `Bruno${r.slice(0, 2)}`;
  const pseudoC = `Chloe${r.slice(2, 4)}`;
  const pseudoA = `Alice${r.slice(4, 6)}`;
  // La créatrice entre (aussitôt à la création) puis s'en va : plus personne en ligne. Son
  // pseudonyme, donné à l'entrée, part dans la description redéposée (même époque) à l'écho de
  // son profil signé.
  const redepot = page.waitForResponse((x) => x.url().endsWith("/api/rooms/description") && x.request().method() === "PUT" && x.ok(), { timeout: 120_000 });
  const { lien, mdp } = await creer(page, shh.origin, pseudoA);
  await expect(fil(page)).toBeVisible();
  await redepot;
  await page.goto("about:blank");

  // (1) B entre alors que personne n'est en ligne ; C arrive ensuite ; ils se parlent.
  const pageB = await personne(browser as Browser, "198.51.100.61");
  await entrer(pageB, lien, mdp, pseudoB);
  await envoyer(pageB, `B seul ${r}`);
  const pageC = await personne(browser as Browser, "198.51.100.62");
  await entrer(pageC, lien, mdp, pseudoC);
  // Pseudonymes connus par la description, jamais « Participant 1 » pour la créatrice absente.
  // Membres (messagerie du 9 décembre, H2 : plus de colonne des participants) : « Membres » dans le ⋮
  // d'un invité, « Paramètres de la discussion » pour la créatrice.
  await option(pageC, "Membres");
  const participants = pageC.locator("[data-membres]");
  await expect(participants.locator(".nom").getByText(pseudoB, { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(participants.locator(".nom").getByText(pseudoA, { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(participants.getByText("Participant 1", { exact: false })).toHaveCount(0);
  await pageC.keyboard.press("Escape");
  await envoyer(pageC, `C répond ${r}`);
  await expect(texte(pageB, `C répond ${r}`)).toBeVisible({ timeout: 60_000 });
  await envoyer(pageB, `B encore ${r}`);
  await expect(texte(pageC, `B encore ${r}`)).toBeVisible({ timeout: 60_000 });
  const siegesAvant = await sieges(pageB);
  expect(siegesAvant).toBe(2); // les deux autres sièges (ma ligne est à part, en tête)

  // (2a) Tout le monde ferme la page ; B revient seul avec le lien et le mot de passe.
  await pageC.close();
  await pageB.close();
  const pageB2 = await pageB.context().newPage();
  await revenir(pageB2, lien, mdp);
  await expect(fil(pageB2).getByText(`${pseudoB} a rejoint la discussion`)).toHaveCount(0); // même place, pas de seconde arrivée
  expect(await sieges(pageB2)).toBe(siegesAvant);
  await envoyer(pageB2, `B revenu seul ${r}`);
  await pageB2.close();

  // (2b) La créatrice revient depuis « Salons », personne d'autre en ligne, sans mot de passe.
  await page.goto(shh.origin + "/rooms");
  await confirmerSalons(page);
  await expect(cartes(page)).toHaveCount(1, { timeout: 30_000 });
  await cartes(page).locator("button[data-room-open]").click();
  await expect(fil(page)).toBeVisible({ timeout: 60_000 });
  await expect(champ(page, "Mot de passe de la discussion")).toHaveCount(0);
  expect(await sieges(page)).toBe(siegesAvant);
  await expect(page.getByText("Participant 4", { exact: false })).toHaveCount(0);
  await envoyer(page, `A revenue ${r}`);

  // C revient à son tour : il lit le message de la créatrice, envoyé pendant son absence.
  const pageC2 = await pageC.context().newPage();
  await revenir(pageC2, lien, mdp);
  await expect(texte(pageC2, `A revenue ${r}`)).toBeVisible({ timeout: 60_000 });
  expect(await sieges(pageC2)).toBe(siegesAvant);

  await pageB.context().close();
  await pageC.context().close();
});

test("exclusion : l'exclu est refusé avec l'ancien lien et l'ancien mot de passe ; le membre restant continue sans rien faire ; nouveau mot de passe masqué dans « Discussions »", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const pseudoB = `Bruno${r.slice(0, 2)}`;
  const pseudoC = `Chloe${r.slice(2, 4)}`;
  const { lien, mdp } = await creer(page, shh.origin, `Alice${r.slice(4, 6)}`);
  await expect(fil(page)).toBeVisible();
  const pageB = await personne(browser as Browser, "198.51.100.63");
  await entrer(pageB, lien, mdp, pseudoB);
  const pageC = await personne(browser as Browser, "198.51.100.64");
  await entrer(pageC, lien, mdp, pseudoC);
  await expect(fil(page).getByText(`${pseudoC} a rejoint la discussion`)).toBeVisible({ timeout: 60_000 });
  await envoyer(page, `avant ${r}`);
  await expect(texte(pageB, `avant ${r}`)).toBeVisible({ timeout: 60_000 });
  await expect(texte(pageC, `avant ${r}`)).toBeVisible({ timeout: 60_000 });

  // B est hors ligne pendant l'exclusion.
  await pageB.context().setOffline(true);
  const exclureC = page.getByRole("button", { name: `Exclure ${pseudoC}`, exact: true });
  if (!(await exclureC.isVisible())) await option(page, "Paramètres de la discussion");
  await exclureC.click();
  await page.getByRole("button", { name: "Exclure", exact: true }).last().click(); // confirmation
  await expect(titre(pageC, "Exclu de la discussion")).toBeVisible({ timeout: 60_000 });
  // La nouvelle invitation : dans la carte « Invitez » du fil et dans ⋮ → « Inviter » (plus de
  // section « Nouvelle invitation » dans les Paramètres) ; la confirmation le dit.
  await expect(page.getByRole("dialog", { name: "Paramètres de la discussion" }).getByRole("status")).toHaveText(`${pseudoC} ne fait plus partie de la discussion. La nouvelle invitation est dans ⋮ → « Inviter ».`, { timeout: 60_000 });
  await page.keyboard.press("Escape");
  await option(page, "Inviter");
  const invit = page.locator("[data-invitez=feuille]");
  await expect(invit.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val")).not.toHaveText(lien, { timeout: 60_000 });
  const lien2 = (await invit.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp2 = (await invit.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  expect(lien2).not.toBe(lien);
  expect(mdp2).not.toBe(mdp);
  // B avait publié sa clé de retour : aucune mention « n'a pas pu suivre seul ».
  await expect(page.locator("[data-sans-colis]")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // L'exclu, avec l'ancien lien et l'ancien mot de passe : sur son appareil, puis sur un autre.
  await pageC.goto(lien);
  await expect(titre(pageC, "Discussion introuvable")).toBeVisible({ timeout: 30_000 });
  const pageC2 = await personne(browser as Browser, "198.51.100.65");
  await pageC2.goto(lien);
  await expect(titre(pageC2, "Discussion introuvable")).toBeVisible({ timeout: 30_000 });

  // B revient en ligne : il suit le changement seul (son colis) et la conversation continue.
  await pageB.context().setOffline(false);
  await envoyer(page, `après ${r}`);
  await expect(texte(pageB, `après ${r}`)).toBeVisible({ timeout: 90_000 });
  await envoyer(pageB, `B suit ${r}`);
  await expect(texte(page, `B suit ${r}`)).toBeVisible({ timeout: 60_000 });
  await expect(pageB.getByText("L'invitation de cette discussion a changé", { exact: false })).toHaveCount(0);

  // « Salons » (messagerie du 9 décembre) : après un rechargement, ⋮ → « Inviter » montre le
  // nouveau lien et le nouveau mot de passe gardés, masqué, à afficher ; jamais l'ancien.
  await page.goto(shh.origin + "/rooms");
  await confirmerSalons(page);
  await expect(cartes(page)).toHaveCount(1, { timeout: 30_000 });
  await cartes(page).locator("button[data-room-open]").click();
  await expect(fil(page)).toBeVisible({ timeout: 60_000 });
  await option(page, "Inviter");
  const feuille = page.locator("[data-invitez=feuille]");
  await expect(feuille.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val")).toHaveText(lien2);
  const champMdp = feuille.locator("[data-room-password] .cf");
  await expect(champMdp.locator(".val")).toHaveText("•".repeat(mdp2.length));
  await expect(feuille.getByText(mdp, { exact: true })).toHaveCount(0);
  await champMdp.locator("[data-reveal]").click();
  await expect(champMdp.locator(".val")).toHaveText(mdp2);
  await champMdp.locator("[data-reveal]").click();
  await expect(champMdp.locator(".val")).toHaveText("•".repeat(mdp2.length));
  await expect(feuille.locator("details.qr")).not.toHaveAttribute("open");

  await pageB.context().close();
  await pageC.context().close();
  await pageC2.context().close();
});
