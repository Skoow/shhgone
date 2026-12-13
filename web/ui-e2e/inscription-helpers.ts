// Création d'un compte par passkey (authentificateur virtuel de Chromium, CDP) pour les tests
// contre le vrai serveur avec le site à compte (comptes-site.ts) : pseudo, passkey, clé de
// récupération notée et vérifiée, « Compte créé. ». Ordinateur : authentificateur externe
// (D42-59 : passkey créée sur le téléphone, cross-platform) ; téléphone : interne.
import { randomBytes } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "./fixtures";

/**
 * Heure du serveur vue par le site, décalée de `decalage()` ms (décision du propriétaire du
 * 6 décembre, « Garder 60 min » : la clé de la liste gardée se juge sur l'en-tête `Date` des
 * réponses du compte). Seul l'en-tête `Date` des réponses /api/account/ du contexte est réécrit :
 * le serveur lui-même ne change pas d'heure (sessions et cérémonies restent valides).
 * Serveur injoignable (arrêté par la fixture `shh` à la fin du test, avant la fermeture du
 * contexte, alors qu'une page envoie encore une requête du compte, par exemple POST
 * /api/account/pass après un rechargement) : la requête échoue dans la page comme sans
 * interception (connexion refusée), au lieu d'une exception du gestionnaire qui ferait échouer
 * un test déjà fini.
 */
export async function decalerHeureServeur(ctx: BrowserContext, decalage: () => number): Promise<void> {
  await ctx.route("**/api/account/**", async (route) => {
    let r: Awaited<ReturnType<typeof route.fetch>>;
    try {
      r = await route.fetch();
    } catch {
      await route.abort("connectionrefused").catch(() => undefined);
      return;
    }
    const headers = { ...r.headers() };
    const d = Date.parse(headers["date"] ?? "");
    if (Number.isFinite(d)) headers["date"] = new Date(d + decalage()).toUTCString();
    await route.fulfill({ response: r, headers });
  });
}

const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

export async function inscrireVite(page: Page, origin: string, mobile: boolean): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: mobile ? "internal" : "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up");
  await page.getByLabel("Pseudo", { exact: true }).and(page.locator("input")).fill(`Cap${randomBytes(3).toString("hex")}`);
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

/**
 * Quitte « Compte créé » : la carte part seule après 2 s (demande du propriétaire, 8 décembre),
 * sauf si elle attend un geste (« Plus tard » sur ordinateur) ou montre une note. Clique
 * « Continuer » ou « Plus tard » s'ils sont encore là, puis attend que la carte soit partie.
 */
export async function quitterCompteCree(page: Page): Promise<void> {
  const carte = page.locator("[data-fin-inscription]");
  const b = carte.getByRole("button", { name: /^(Continuer|Plus tard)$/ });
  await b.click({ timeout: 1500 }).catch(() => undefined);
  await expect(carte).toHaveCount(0, { timeout: 15_000 });
}

/** Navigation dans l'application, sans recharger (la session du compte n'est qu'en mémoire). */
export async function allerSansRecharger(page: Page, chemin: string): Promise<void> {
  await page.evaluate((p) => {
    history.pushState(null, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);
}

/**
 * Liste de « Salons » fermée (nouvelle page, nouvel onglet, une heure sans activité ; décision du
 * propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons) : la
 * carte « Confirmez que c'est vous », puis un seul geste avec la passkey du compte
 * (authentificateur virtuel de la page) ; la liste s'affiche. Rien si la liste est déjà ouverte.
 */
export async function confirmerSalons(page: Page): Promise<void> {
  const carte = page.locator("[data-rooms-confirm]");
  await expect(carte.or(page.locator("[data-shares-page=salon] [data-share-card], [data-shares-page=salon] [data-shares-empty]")).first()).toBeVisible({ timeout: 30_000 });
  if ((await carte.count()) === 0) return;
  const go = page.locator("button[data-rooms-confirm-go]");
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(carte).toHaveCount(0, { timeout: 30_000 });
}

/**
 * « Se déconnecter » (point D du 9 décembre : plus sur la page Compte) : barre du bas sur
 * téléphone, menu du pseudo sur ordinateur ; ouvre la confirmation, sans la valider.
 */
export async function ouvrirDeconnexion(page: Page): Promise<void> {
  const visible = page.locator("[data-tab-logout]:visible, [data-nav-account]:visible").first();
  await expect(visible).toBeVisible({ timeout: 30_000 });
  if ((await visible.getAttribute("data-tab-logout")) !== null) return visible.click();
  await visible.click();
  await page.locator("[data-nav-logout]").click();
}

/** « Supprimer le compte » : seulement dans la section « Vos données » de la page Compte (point D). */
export async function versSuppression(page: Page): Promise<void> {
  await page.locator('[data-onglet="sec-data"]').click();
  await page.locator("[data-supprimer-compte]").click();
}

/**
 * Création d'un salon avec un compte (conception de la messagerie du 9 décembre, §1) : plus de
 * page « Salon prêt » ni d'étape « Entrer dans le salon » ; le créateur est aussitôt dans la
 * conversation, la carte « Invitez » en tête du fil porte le lien, le mot de passe et le QR
 * replié. Rend le lien et le mot de passe lus dans la carte.
 */
export async function creerSalonInvitez(page: Page): Promise<{ lien: string; mdp: string }> {
  await page.getByRole("button", { name: "Créer la discussion", exact: true }).click();
  const invitez = page.locator("[data-invitez=carte]");
  await expect(invitez).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Discussion prête", exact: true })).toHaveCount(0);
  await expect(page.getByRole("log")).toBeVisible();
  const lien = (await invitez.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await invitez.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  expect(lien).toMatch(/\/room#c[A-Za-z0-9_-]{43}$/);
  expect(mdp.length).toBeGreaterThan(0);
  // QR replié, à scanner à l'écran seulement.
  await expect(invitez.locator("details.qr")).not.toHaveAttribute("open");
  return { lien, mdp };
}
