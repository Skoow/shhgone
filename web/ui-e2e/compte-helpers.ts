// « Mon compte » de secours contre le vrai serveur. Le site n'inscrit plus : le compte est créé par
// HTTP, comme l'app le fait (e2e/inscription.ts), puis ouvert dans le navigateur par la clé de
// récupération, et une passkey créée ici.
// Passkeys : authentificateur virtuel de Chromium (CDP) ; WebKit n'en a pas.
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { test as base, expect, type Shh } from "./fixtures";
import type { CDPSession, Page } from "@playwright/test";
import { appareil, cleTelephone, inscrire, json, preuve, type Compte } from "../e2e/inscription";
import { sansSortiePrf } from "../src/account/webauthn";
import { loadEngine, type Wasm } from "../src/engine/load";
import { unb64u } from "../src/engine/pure";

export const test = base.extend({
  shhServer: async ({}, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) } }),
});

/** Compte créé par l'app ; `cle` : la clé de récupération, telle que l'app l'affiche. */
export type CompteApp = Compte & { cle: string };
const net = (shh: Shh) => ({ origin: shh.server.origin, fetch: globalThis.fetch.bind(globalThis) });

export async function compteDeLApp(shh: Shh, pseudo: string, photo: Uint8Array | null = null): Promise<CompteApp> {
  const W: Wasm = (await loadEngine()).wasm;
  const c = await inscrire(net(shh), W, shh.origin, pseudo, { photo, passkey: "App", telephone: { marque: "Google", modele: "Pixel 9", systeme: "Android 16", app: "1.2.0", vu: new Date().toISOString().slice(0, 16) + "Z" } });
  return { ...c, cle: W.cleRecupAffichage(c.r) };
}

/** Autre téléphone, avec la passkey du compte : le serveur demande le code du site ; rend sa suite. */
export async function autreTelephone(shh: Shh, c: CompteApp): Promise<(code: string) => Promise<{ status: number; corps: Record<string, any> }>> {
  const n = net(shh);
  const d = await json(n, "POST", "/api/account/signin/begin", {});
  const g = c.auth.obtenir(d.corps.options, shh.origin, c.pk);
  const f = await json(n, "POST", "/api/account/signin/finish", { etape: d.corps.etape, credential: sansSortiePrf(g.credential), persistante: true, ...(await preuve(n)), appareil: await appareil(await cleTelephone(), unb64u(d.corps.etape)) });
  expect([f.status, f.corps.code_demande]).toEqual([202, true]);
  return (code) => json(n, "POST", "/api/account/signin/code", { jeton: f.corps.jeton, code });
}

/** Écrit dans la base du serveur en marche. */
export async function ecrireBase(shh: Shh, sql: string): Promise<void> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(shh.server.dataDir, "comptes.db"));
  try {
    // Le serveur écrit dans la même base : attendre son tour.
    db.exec(`PRAGMA busy_timeout = 5000; ${sql}`);
  } finally {
    db.close();
  }
}

/** Le téléphone répond à la demande qu'il affiche, par sa passkey. */
export async function repondre(shh: Shh, c: CompteApp, accepter: boolean): Promise<void> {
  const n = net(shh);
  const { demande } = (await json(n, "GET", "/api/account", undefined, c.session)).corps;
  const d = await json(n, "POST", "/api/account/reauth/begin", { but: "compte" }, c.session);
  const g = c.auth.obtenir(d.corps.options, shh.origin, c.pk);
  expect((await json(n, "POST", "/api/account/reauth/finish", { but: "compte", etape: d.corps.etape, credential: sansSortiePrf(g.credential) }, c.session)).status).toBe(200);
  expect((await json(n, "POST", "/api/account/request/answer", { geste: demande.geste, fin: demande.fin, passkey: demande.passkey, accepter }, c.session)).status).toBe(200);
}

/** La clé vient d'ouvrir le site : la passkey en plus, et la demande n'attend plus. */
export async function deuxPreuves(page: Page): Promise<void> {
  await page.locator("[data-demande-vite]").click();
  const prete = page.locator('[data-demande="prete"]');
  const passkey = page.locator("[data-preuve-passkey]");
  // Passkey de cet appareil : le geste suit le même clic, sans fenêtre.
  await expect(prete.or(passkey).first()).toBeVisible({ timeout: 30_000 });
  if (await passkey.isVisible()) await passkey.click();
  await expect(prete).toBeVisible({ timeout: 30_000 });
}

/** Session de l'app encore ouverte. */
export const appOuverte = async (shh: Shh, session: string): Promise<boolean> => (await json(net(shh), "GET", "/api/account", undefined, session)).status === 200;

export const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
export const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
/** Téléphone : « avec une passkey » ; ordinateur : par le téléphone (D42-59). */
export const seConnecter = (page: Page) => bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone"));

/** Authentificateur virtuel de cet onglet : interne sur téléphone, externe sur ordinateur (D42-59). */
export async function authentificateur(page: Page, prf = true): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) ? "internal" : "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: prf },
  });
  return cdp;
}

/** Clé de récupération saisie sur cet appareil . */
export async function saisirCle(page: Page, origin: string, cle: string): Promise<void> {
  await page.goto(origin + "/account/recovery");
  await champ(page, "Clé de récupération").fill(cle);
  await bouton(page, "Ouvrir").click();
}

/** Après la clé, sans passkey créée ici, puis page Compte. `offerte` : aucun téléphone à attendre, elle est proposée. */
export async function sansPasskey(page: Page, offerte = false): Promise<void> {
  if (offerte) await bouton(page, "Plus tard").click();
  await expect(titre(page, "Connecté")).toBeVisible({ timeout: 30_000 });
  await bouton(page, "Continuer").click();
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
}

/** Passkey créée sur cet appareil après la clé, puis page Compte. */
export async function creerPasskey(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: /^Crée une passkey sur (cet appareil|ton téléphone)$/u })).toBeVisible({ timeout: 30_000 });
  await bouton(page, "Créer la passkey").click();
  await expect(page.getByText(/^(Passkey ajoutée|Téléphone ajouté)\./u).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-recupere]")).toContainText("Ta clé de récupération a déjà servi.");
  await bouton(page, "Continuer").click();
  await expect(titre(page, "Mon compte")).toBeVisible({ timeout: 30_000 });
}

/**
 * Ouvre le compte par la clé et crée une passkey ici sans attendre le téléphone, puis la fait valoir celle de l'app :
 * un authentificateur virtuel ne reçoit pas les passkeys synchronisées.
 */
export async function ouvrirParCle(page: Page, shh: Shh, cle: string): Promise<void> {
  await ecrireBase(shh, "UPDATE appareils SET coupe = 1");
  await saisirCle(page, shh.origin, cle);
  await creerPasskey(page);
  await ecrireBase(shh, "UPDATE appareils SET coupe = 0; UPDATE passkeys SET seule = 0");
}

/** Compte de l'app ouvert dans ce navigateur, avec une passkey ; page Compte affichée. */
export async function ouvrirCompte(page: Page, shh: Shh, prefixe: string, prf = true): Promise<CompteApp> {
  const c = await compteDeLApp(shh, prefixe + randomBytes(3).toString("hex"));
  await authentificateur(page, prf);
  await ouvrirParCle(page, shh, c.cle);
  return c;
}

/** Connexion par la passkey ; rend ce qui suit : page Compte, ou clé de récupération demandée. */
export async function connecter(page: Page, origin: string): Promise<"ouvert" | "cle"> {
  await page.goto(origin + "/account/sign-in");
  await expect(titre(page, "Se connecter")).toBeVisible();
  await seConnecter(page).click();
  const repli = page.locator("[data-repli]");
  await expect(titre(page, "Mon compte").or(repli)).toBeVisible({ timeout: 30_000 });
  return (await repli.isVisible()) ? "cle" : "ouvert";
}

/** Retire la passkey `nom` depuis sa fiche. */
export async function retirerPasskey(page: Page, nom: string): Promise<void> {
  await page.locator("[data-passkeys]").getByRole("button", { name: nom }).click();
  await page.locator("[data-passkey-retirer]").click();
  await page.locator("[data-passkey-retirer-oui]").click();
}

/** Tape la clé dans « Confirme que c'est toi ». */
export async function prouverCle(page: Page, cle: string): Promise<void> {
  const d = page.getByRole("dialog", { name: "Confirme que c'est toi" });
  await d.getByLabel("Clé de récupération", { exact: true }).fill(cle);
  await d.getByRole("button", { name: "Confirmer avec ma clé", exact: true }).click();
  await expect(d).toHaveCount(0, { timeout: 30_000 });
}

/** Supprimer mon compte : les chiffres affichés recopiés, puis le bouton. */
export async function confirmerSuppression(page: Page): Promise<void> {
  const saisie = page.locator("[data-delete-chiffres]");
  await saisie.fill((await saisie.getAttribute("data-delete-chiffres"))!);
  await bouton(page, "Confirmer la suppression").click();
}

/** « Se déconnecter », confirmé : menu du nom de compte (ordinateur), page Compte (téléphone). */
export async function deconnecter(page: Page): Promise<void> {
  if (page.viewportSize()!.width >= 768) {
    await page.locator("[data-nav-account]").click();
    await page.locator("[data-nav-logout]").click();
  } else {
    await page.locator("[data-compte-sortie]").click();
  }
  await page.getByRole("dialog").getByRole("button", { name: "Se déconnecter", exact: true }).click();
  await expect(titre(page, "Se connecter")).toBeVisible({ timeout: 30_000 });
}
