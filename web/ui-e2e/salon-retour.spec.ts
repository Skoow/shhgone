// Retour dans un salon sur le même appareil (décision du propriétaire du 6 décembre, campagne
// d'essais, n° 5 ; constats CONV-2, CONV-3, SM-7, SALON-ACCES-4, -5, -10) : trois membres, vrais
// navigateurs. C arrive après un premier message : une ligne lui dit que les messages d'avant ne
// lui sont pas lisibles, et il voit les pseudonymes des autres (profils relayés). B recharge la
// page, rouvre l'invitation et redonne le mot de passe : il retrouve le message d'avant, les
// pseudonymes, aucun « 0 place libre », et la conversation continue.
import { randomBytes } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { creerSalonInvitez, inscrire, quitterCompteCree } from "./inscription-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
test.setTimeout(300_000);
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "salon-retour.spec.ts : une seule fois, sur Chromium ordinateur");

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const saisie = (page: Page) => page.getByLabel("Message", { exact: true });
const zone = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const texte = (page: Page, x: string) => fil(page).locator("p.texte").getByText(x, { exact: true });

async function envoyer(page: Page, x: string): Promise<void> {
  await saisie(page).fill(x);
  await zone(page).getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(texte(page, x)).toBeVisible();
}

async function invite(browser: Browser, lien: string, mdp: string, pseudo: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const p = await ctx.newPage();
  await p.goto(lien);
  await champ(p, "Mot de passe de la discussion").fill(mdp);
  await bouton(p, "Continuer").or(bouton(p, "Plus tard")).click();
  await expect(titre(p, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(p, "Pseudonyme pour cette discussion").fill(pseudo);
  await bouton(p, "Entrer dans la discussion").click();
  await expect(fil(p)).toBeVisible();
  return p;
}

test("rechargement puis retour à trois : historique encore en vie relu, pseudonymes, places", async ({ page, shh, browser }) => {
  const r = randomBytes(3).toString("hex");
  const pseudoA = `Alice${r.slice(0, 2)}`;
  const pseudoB = `Bruno${r.slice(2, 4)}`;
  const pseudoC = `Chloe${r.slice(4, 6)}`;
  await inscrire(page, shh.origin, pseudoA);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);

  const pageB = await invite(browser as Browser, lien, mdp, pseudoB);
  await envoyer(page, "bonjour avant");
  await expect(texte(pageB, "bonjour avant")).toBeVisible({ timeout: 30_000 });

  // C arrive après le premier message : ligne honnête, pseudonymes des autres connus (CONV-3, SALON-ACCES-5).
  const pageC = await invite(browser as Browser, lien, mdp, pseudoC);
  await expect(fil(pageC).getByText("Les messages envoyés avant votre arrivée ne peuvent pas être lus sur cet appareil", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(texte(pageC, "bonjour avant")).toHaveCount(0);
  await envoyer(pageC, "C est là");
  await expect(texte(page, "C est là")).toBeVisible({ timeout: 30_000 });
  await expect(texte(pageB, "C est là")).toBeVisible({ timeout: 30_000 });

  // B recharge tout de suite, sans attente : l'état est gardé (premier changement écrit sans
  // attendre, puis au plus une fois par seconde, et à la page cachée ; défaut du 6 décembre).
  await pageB.reload();
  await pageB.goto(lien);
  await champ(pageB, "Mot de passe de la discussion").fill(mdp);
  await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
  await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
  // Historique encore en vie relu (CONV-2, SALON-ACCES-10, SM-7), sans ligne « illisible ».
  await expect(texte(pageB, "bonjour avant")).toBeVisible({ timeout: 30_000 });
  await expect(texte(pageB, "C est là")).toBeVisible();
  await expect(fil(pageB).getByText("Vous êtes revenu", { exact: false })).toHaveCount(0);
  // Pseudonymes, jamais « Participant 1 » ; pas de « 0 place libre » (SALON-ACCES-4).
  await expect(fil(pageB).getByText("Participant 1", { exact: false })).toHaveCount(0);
  await expect(pageB.getByText(/^0\s*place libre$/u)).toHaveCount(0);
  // La conversation continue dans les deux sens (après le renouvellement de l'état relu).
  await envoyer(pageB, "B est revenu");
  await expect(texte(page, "B est revenu")).toBeVisible({ timeout: 30_000 });
  await expect(texte(pageC, "B est revenu")).toBeVisible({ timeout: 30_000 });
  await envoyer(page, "bon retour");
  await expect(texte(pageB, "bon retour")).toBeVisible({ timeout: 30_000 });
  // Aucun faux « après le départ d'un participant » (SALON-ACCES-11).
  await expect(pageB.getByText("après le départ d'un participant", { exact: false })).toHaveCount(0);

  await pageB.context().close();
  await pageC.context().close();
});

// À deux, seuls : deux messages écrits hors ligne arrivent au retour du réseau, une seule fois, que
// l'autre ait écrit ou non pendant la coupure (défaut trouvé le 29 décembre 2026 : trame renvoyée).
test("à deux, deux messages écrits hors ligne : reçus une seule fois au retour du réseau", async ({ page, shh, browser }) => {
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await quitterCompteCree(page);
  const { lien, mdp } = await creerSalonInvitez(page);
  const pageB = await invite(browser as Browser, lien, mdp, "Bruno");
  await envoyer(page, "un");
  await expect(texte(pageB, "un")).toBeVisible({ timeout: 30_000 });
  await envoyer(pageB, "deux");
  await expect(texte(page, "deux")).toBeVisible({ timeout: 30_000 });
  for (const pendant of [false, true]) {
    const messages = [1, 2].map((i) => `hors ligne ${pendant ? "croisé " : ""}${i}`);
    await pageB.context().setOffline(true);
    for (const m of messages) {
      await saisie(pageB).fill(m);
      await saisie(pageB).press("Enter");
    }
    if (pendant) await envoyer(page, "pendant");
    await pageB.waitForTimeout(3_000);
    await pageB.context().setOffline(false);
    for (const m of messages) await expect(texte(page, m)).toBeVisible({ timeout: 60_000 });
    if (pendant) await expect(texte(pageB, "pendant")).toBeVisible({ timeout: 30_000 });
    await envoyer(page, `reçus ${pendant}`);
    await expect(texte(pageB, `reçus ${pendant}`)).toBeVisible({ timeout: 30_000 });
    for (const p of [page, pageB]) for (const m of messages) await expect(texte(p, m)).toHaveCount(1);
  }
  await pageB.context().close();
});

test("invitation illisible (panne du serveur, réseau coupé) : « Réessayer » la rouvre sans retoucher le lien", async ({ page, shh, browser }) => {
  await inscrire(page, shh.origin, `Alice${randomBytes(2).toString("hex")}`);
  await quitterCompteCree(page);
  const { lien } = await creerSalonInvitez(page);
  for (const statut of [503, 0]) {
    const ctx = await browser.newContext({ locale: "fr-FR", timezoneId: "Europe/Paris" });
    const p = await ctx.newPage();
    await p.route("**/api/rooms/meta*", (r) => (statut ? r.fulfill({ status: statut, contentType: "application/json", body: '{"error":"x"}' }) : r.abort("connectionreset")));
    await p.goto(lien);
    await expect(bouton(p, "Réessayer")).toBeVisible({ timeout: 60_000 });
    await p.unroute("**/api/rooms/meta*");
    await bouton(p, "Réessayer").click();
    await expect(champ(p, "Mot de passe de la discussion")).toBeVisible({ timeout: 30_000 });
    await ctx.close();
  }
});

// Retour après une absence (décision n° 5, précisée par le propriétaire) : le fil s'ouvre sur le
// plus ancien message non lu, sous « Nouveaux messages » ; un message n'est « lu » (son compte à
// rebours part) qu'une fois affiché à l'écran, pas à l'entrée.
test("retour après une absence : le fil s'ouvre sur le plus ancien non lu, sous « 40 messages non lus »", async ({ page, shh, browser }) => {
  const r = randomBytes(2).toString("hex");
  await inscrire(page, shh.origin, `Alice${r.slice(0, 2)}`);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();
  await expect(titre(page, "Une discussion qui s'efface")).toHaveCount(0);

  const pageB = await invite(browser as Browser, lien, mdp, `Bruno${r.slice(2, 4)}`);
  await envoyer(page, "lu avant de partir");
  await expect(texte(pageB, "lu avant de partir")).toBeVisible({ timeout: 30_000 });
  await pageB.waitForTimeout(2_500);

  // B s'absente (même navigateur, état gardé) ; A écrit beaucoup.
  await pageB.goto(new URL(lien).origin + "/send");
  for (let i = 1; i <= 40; i++) await envoyer(page, `pendant l'absence ${i}`);

  await pageB.goto(lien);
  await champ(pageB, "Mot de passe de la discussion").fill(mdp);
  await bouton(pageB, "Continuer").or(bouton(pageB, "Plus tard")).click();
  await expect(fil(pageB)).toBeVisible({ timeout: 30_000 });
  await expect(texte(pageB, "pendant l'absence 40")).toHaveCount(1, { timeout: 30_000 });
  const separateur = fil(pageB).locator("[data-nouveaux]");
  // Comme une messagerie : le séparateur dit combien de messages non lus suivent (6 décembre).
  await expect(separateur).toHaveText("40 messages non lus");
  // Le séparateur est juste avant le premier message de l'absence (le message déjà lu reste au-dessus).
  await expect(separateur.locator("xpath=following-sibling::li[1]")).toContainText("pendant l'absence 1");
  await expect(separateur.locator("xpath=preceding-sibling::li").filter({ hasText: "lu avant de partir" })).toHaveCount(1);
  await expect(texte(pageB, "pendant l'absence 1")).toBeInViewport();
  await expect(texte(pageB, "pendant l'absence 40")).not.toBeInViewport();
  // Rien ne descend tout seul : quelques secondes plus tard, toujours au même endroit.
  await pageB.waitForTimeout(3_000);
  await expect(texte(pageB, "pendant l'absence 1")).toBeInViewport();
  await expect(texte(pageB, "pendant l'absence 40")).not.toBeInViewport();
  // Reçu mais jamais affiché : pas « Vu » chez qui l'a envoyé, son compte à rebours ne part pas.
  const coche = (x: string) => fil(page).locator("li").filter({ has: page.locator("p.texte").getByText(x, { exact: true }) }).locator(".coche");
  await expect(coche("pendant l'absence 1")).toHaveText("Vu");
  await expect(coche("pendant l'absence 40")).not.toHaveText("Vu");
  // En descendant, la personne lit le reste.
  await texte(pageB, "pendant l'absence 40").scrollIntoViewIfNeeded();
  await expect(texte(pageB, "pendant l'absence 40")).toBeInViewport();
  await expect(coche("pendant l'absence 40")).toHaveText("Vu", { timeout: 30_000 });
  // Descendue sans molette ni doigt (lecteur d'écran, clavier) : le fil ne la ramène pas en haut.
  await pageB.waitForTimeout(2_000);
  await expect(texte(pageB, "pendant l'absence 40")).toBeInViewport();

  await pageB.context().close();
});
