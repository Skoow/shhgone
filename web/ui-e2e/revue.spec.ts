// Captures de revue de l'interface (règle « Interface » de docs/regles-projet.md : chaque écran
// vérifié sur téléphone et sur ordinateur avant d'être annoncé fait). Outil de travail, pas un test :
// ne tourne que si SHH_REVUE=1, sur Chromium (ordinateur et téléphone), jamais dans la CI.
//   SHH_REVUE=1 PW_LOCAL_CHROMIUM=1 npx playwright test -c pw-rapide.config.ts revue.spec.ts
// Captures pleine page : web/test-results/revue/<projet>/NN-nom.png. Une étape qui ne trouve pas
// son écran est notée dans manques.txt au lieu d'arrêter le parcours.
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { creerSalonInvitez, inscrireVite, quitterCompteCree } from "./inscription-helpers";
import { addText, readyHeading, sendButton } from "./send-helpers";

const test = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 15_000 });
test.setTimeout(600_000);
test.skip(({ browserName }) => process.env.SHH_REVUE !== "1" || browserName !== "chromium", "outil de revue : SHH_REVUE=1, Chromium");

const ROOT = fileURLToPath(new URL("../test-results/revue/", import.meta.url));

test("revue de l'interface", async ({ page, shh, browser, isMobile }, info) => {
  const dir = `${ROOT}${info.project.name}/`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let n = 0;
  const shot = async (p: Page, nom: string, full = true) => {
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${dir}${String(++n).padStart(2, "0")}-${nom}.png`, fullPage: full, animations: "disabled" });
  };
  const etape = async (nom: string, f: () => Promise<void>) => {
    try {
      await f();
    } catch (e) {
      appendFileSync(`${dir}manques.txt`, `${nom} : ${(e as Error).message.split("\n")[0]}\n`);
    }
  };
  const o = shh.origin;

  await etape("accueil", async () => {
    await page.goto(o + "/");
    await shot(page, "accueil");
  });
  await etape("offres", async () => {
    await page.goto(o + "/pricing");
    await shot(page, "offres");
  });
  await etape("partage", async () => {
    await page.goto(o + "/send");
    await page.keyboard.press("Escape");
    await shot(page, "partage-vide", false);
    await addText(page, "Bonjour, voici le code de la porte : 4821.");
    await shot(page, "partage-texte");
    await sendButton(page).click();
    await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
    await shot(page, "lien-pret");
  });
  await etape("menu-mobile", async () => {
    if (!isMobile) return;
    await page.goto(o + "/");
    await page.locator(".mm-b").first().click();
    await shot(page, "menu-mobile", false);
  });

  await etape("inscription", async () => {
    await inscrireVite(page, o, isMobile);
    await quitterCompteCree(page);
  });
  await etape("entete-compte", async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForTimeout(1500);
    await shot(page, "entete-compte", false);
    await page.evaluate(() => scrollTo(0, 1800));
    await shot(page, "barre-defilement", false);
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator("[data-theme-toggle]").click();
    await shot(page, "accueil-nuit");
    await page.locator("[data-theme-toggle]").click();
  });
  await etape("compte", async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/account");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForTimeout(1500);
    await shot(page, "compte");
    if (isMobile) {
      await page.locator('[data-onglet="sec-capacites"]').click();
      await shot(page, "compte-capacites");
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await shot(page, "compte-capacites-bas", false);
      await page.locator("[data-compte-retour]").click();
      await page.locator('[data-onglet="sec-recovery"]').click();
      await shot(page, "compte-recuperation");
    } else {
      await page.locator('[data-onglet="sec-recovery"]').click();
      await shot(page, "compte-recuperation");
    }
  });
  // Liste vide (13 décembre) : dessin, phrase, « Nouveau salon » au milieu seulement.
  await etape("salons-vide", async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/rooms");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.getByRole("button", { name: "Confirmer avec ma passkey" }).click();
    await page.locator('[data-shares-empty="salon"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await shot(page, "salons-vide", false);
  });
  let lien = "";
  let mdp = "";
  await etape("salon", async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/room/new");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await shot(page, "salon-nouveau");
    ({ lien, mdp } = await creerSalonInvitez(page));
    await shot(page, "salon-invitez", false);
  });
  let g: Page | null = null;
  await etape("invite", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
    await ctx.setExtraHTTPHeaders({ "X-Shh-Client-IP": "198.51.100.7" });
    g = await ctx.newPage();
    await g.goto(lien);
    await g.getByLabel("Mot de passe de la discussion", { exact: true }).and(g.locator("input")).fill(mdp);
    await g.getByRole("button", { name: /^(Continuer|Plus tard)$/ }).click();
    await g.getByLabel("Pseudonyme pour cette discussion", { exact: true }).and(g.locator("input")).fill("Camille");
    await g.getByRole("button", { name: "Entrer dans la discussion", exact: true }).click();
    // Attendre le champ des messages : l'entrée (preuve anti-robot, groupe) prend quelques secondes.
    const saisie = g.getByPlaceholder("Écrire un message");
    await saisie.waitFor({ timeout: 60_000 });
    await saisie.fill("Salut ! Je suis là.");
    await g.keyboard.press("Enter");
    await page.waitForTimeout(3000);
    await shot(page, "salon-conversation", false);
  });
  const menu = async () => {
    await page.locator("[data-salon-options]").click();
  };
  await etape("salon-message", async () => {
    await page.getByRole("textbox").last().fill("Bienvenue Camille !");
    // Téléphone : Entrée va à la ligne ; on envoie par le bouton.
    if (isMobile) await page.getByRole("button", { name: "Envoyer", exact: true }).click();
    else await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
  });
  await etape("salon-ecrit", async () => {
    if (!g) return;
    // Indicateur d'activité (12 décembre) : l'invitée écrit sans envoyer.
    await g.getByRole("textbox").last().pressSequentially("Je réponds", { delay: 60 });
    await page.waitForTimeout(1500);
    await shot(page, "salon-ecrit", false);
    // Vocal en cours (13 décembre) : SIMULÉ (pas de micro dans le navigateur de test) ; on donne à la
    // bulle d'activité le rendu « vocal » de Conversation.svelte, classes de portée comprises.
    await page.evaluate(() => {
      const b = document.querySelector(".bulle-points")!;
      const h = [...b.classList].find((c) => c.startsWith("svelte-"))!;
      b.classList.add("vocal");
      const el = (tag: string, cls: string) => Object.assign(document.createElement(tag), { className: `${cls} ${h}`.trim() });
      const onde = el("span", "onde");
      for (const [i, hauteur] of [0.35, 0.7, 1, 0.55, 0.85, 0.45, 0.3].entries()) {
        const x = el("i", "");
        x.style.setProperty("--i", String(i));
        x.style.setProperty("--h", String(hauteur));
        onde.append(x);
      }
      b.replaceChildren(el("span", "rec"), onde);
    });
    await page.waitForTimeout(300);
    await shot(page, "salon-vocal", false);
    await g.getByRole("textbox").last().fill("");
  });
  // Réponse (13 décembre) : le message cité en entier au-dessus de la saisie.
  await etape("salon-reponse", async () => {
    if (!g) return;
    const long = "On se retrouve samedi à 20 h devant la gare, puis on marche jusqu'au restaurant. Pensez à prendre un pull, il fera frais le soir au bord de l'eau.";
    await g.getByRole("textbox").last().fill(long);
    await g.getByRole("button", { name: "Envoyer", exact: true }).click();
    const m = page.locator("li.msg", { hasText: "devant la gare" }).last();
    await m.waitFor({ timeout: 20_000 });
    await m.hover();
    await m.locator("[data-plus]").click();
    await page.locator('[data-action="repondre"]').click();
    await page.waitForTimeout(400);
    await shot(page, "salon-reponse", false);
    await page.locator("[data-reponse] button").click();
  });
  await etape("salon-chiffrement", async () => {
    await menu();
    await page.locator("[data-opt-chiffre]").click();
    await shot(page, "salon-chiffrement", false);
    await page.keyboard.press("Escape");
  });
  await etape("salon-menu", async () => {
    await menu();
    await shot(page, "salon-menu", false);
    await page.locator("[data-opt-params]").click();
    await page.waitForTimeout(500);
    await shot(page, "salon-parametres", false);
    await page.keyboard.press("Escape");
  });
  await etape("salon-inviter", async () => {
    await menu();
    await page.locator("[data-opt-inviter]").click();
    await page.locator('[data-invitez="feuille"] summary').click();
    await shot(page, "salon-inviter", false);
    await page.keyboard.press("Escape");
  });
  await etape("invite-menu", async () => {
    if (!g) return;
    await g.locator("[data-salon-options]").click();
    await shot(g, "invite-menu", false);
    await g.locator("[data-opt-params]").click();
    await g.waitForTimeout(500);
    await shot(g, "invite-membres", false);
    await g.keyboard.press("Escape");
  });
  await etape("salon-fil", async () => {
    if (isMobile || !g) return;
    // Fil de temps (12 décembre) : règle « Dès lu » (30 s), vert, orange, rouge, puis effacement.
    await menu();
    await page.locator("[data-opt-params]").click();
    await page.locator("label").filter({ has: page.getByRole("radio", { name: "Dès lu" }) }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("textbox").last().fill("Ce message s'efface 30 s après sa lecture par tous.");
    await page.getByRole("button", { name: "Envoyer", exact: true }).click();
    for (const [ms, nom] of [[8000, "vert"], [15000, "orange"], [6000, "rouge"], [20000, "efface"]] as const) {
      await page.waitForTimeout(ms);
      await shot(page, `salon-fil-${nom}`, false);
    }
  });
  // Son coupé et brouillon (13 décembre) : cloche barrée et « Brouillon : … » sur la ligne.
  await etape("salon-sourdine", async () => {
    await menu();
    await page.locator('[data-opt-notif="couper"]').click();
    await page.locator("[data-choix-silence]").getByRole("button").nth(1).click();
    await page.getByRole("textbox").last().fill("Je regarde les horaires et je");
  });
  await etape("salons-liste", async () => {
    if (isMobile) await page.locator("[data-salon-retour]").click();
    await page.waitForTimeout(1000);
    await shot(page, "salons-liste", false);
  });
  // Non lus (13 décembre) : rendu seulement. Les non-lus ne se comptent que salon ouvert
  // (Conversation → noterApercu) ; la ligne est donc SIMULÉE ici (classe et pastille posées à la main).
  await etape("salons-liste-nonlus", async () => {
    await page.locator("[data-share-card]").first().evaluate((li) => {
      const h = [...li.classList].find((c) => c.startsWith("svelte-")) ?? "";
      li.classList.add("neuf");
      li.classList.remove("courant");
      const n = document.createElement("span");
      n.className = `nonlus num ${h}`;
      n.textContent = "2";
      li.querySelector(".bas")?.append(n);
      li.querySelector(".quand")?.classList.add("neuf");
    });
    await shot(page, "salons-liste-nonlus", false);
  });
  await etape("partages", async () => {
    await page.goto(o + "/shares");
    await shot(page, "partages");
  });
});
