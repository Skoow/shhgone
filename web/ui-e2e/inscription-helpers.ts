// Création d'un compte par passkey (authentificateur virtuel de Chromium, CDP) pour les tests
// contre le vrai serveur avec le site à compte (comptes-site.ts) : pseudo, passkey, clé de
// récupération notée et vérifiée, « Compte créé. ». Ordinateur : authentificateur externe
// (D42-59 : passkey créée sur le téléphone, cross-platform) ; téléphone : interne.
import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/**
 * Compte créé, écran « Compte créé. » ; rend la clé de récupération. `next` : suite de
 * l'inscription (« room » : créer une discussion ; null : aucune). `saisir` : autre saisie du pseudo.
 */
export async function inscrire(page: Page, origin: string, pseudo: string, o: { mobile?: boolean; next?: "room" | null; saisir?: () => Promise<void> } = {}): Promise<string> {
  const { mobile = test.info().project.use.isMobile === true, next = "room" } = o;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: mobile ? "internal" : "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up" + (next ? `?next=${next}` : ""));
  if (o.saisir) await o.saisir();
  else await page.getByLabel("Pseudo", { exact: true }).and(page.locator("input")).fill(pseudo);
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
  return cle;
}

/** Compte au pseudo quelconque, sans suite. */
export const inscrireVite = (page: Page, origin: string, mobile: boolean) => inscrire(page, origin, `Cap${randomBytes(3).toString("hex")}`, { mobile, next: null });

/** Connexion par la passkey, puis par la clé de récupération si la passkey n'ouvre pas les données. */
export async function connecter(page: Page, origin: string, cle: string): Promise<void> {
  const repli = page.locator("[data-repli]");
  const ouvert = page.locator("[data-connecte]");
  await page.goto(origin + "/account/sign-in");
  await bouton(page, "Se connecter avec une passkey").or(bouton(page, "Se connecter avec mon téléphone")).click();
  await expect(ouvert.or(repli).first()).toBeVisible({ timeout: 30_000 });
  if (await repli.isVisible()) {
    await page.getByLabel("Clé de récupération", { exact: true }).and(page.locator("input")).fill(cle);
    await bouton(page, "Ouvrir").click();
  }
  await expect(ouvert).toBeVisible({ timeout: 30_000 });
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

/** Navigation dans l'application, sans recharger. */
export async function allerSansRecharger(page: Page, chemin: string): Promise<void> {
  await page.evaluate((p) => {
    history.pushState(null, "", p);
    dispatchEvent(new PopStateEvent("popstate"));
  }, chemin);
}

/**
 * Écran verrouillé (verrou d'ouverture, décision du propriétaire du 16 décembre) : « Déverrouiller »,
 * un geste avec la passkey du compte (authentificateur virtuel de la page). Rien s'il n'est pas là.
 */
export async function deverrouiller(page: Page): Promise<void> {
  const ecran = page.locator("[data-verrou]");
  if ((await ecran.count()) === 0) return;
  const go = page.locator("button[data-verrou-go]");
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(ecran).toHaveCount(0, { timeout: 30_000 });
}

/**
 * Page « Salons » chargée avec une session : l'écran verrouillé d'abord (deverrouiller) ; puis, sans
 * clé de la liste gardée sur l'appareil (autre appareil, première fois), la carte « Confirmez que
 * c'est vous » et un geste avec la passkey du compte. La liste s'affiche. Rien si elle est déjà ouverte.
 */
export async function confirmerSalons(page: Page): Promise<void> {
  const carte = page.locator("[data-rooms-confirm]");
  const liste = page.locator("[data-shares-page=salon] [data-share-card], [data-shares-page=salon] [data-shares-empty]");
  await expect(page.locator("[data-verrou]").or(carte).or(liste).first()).toBeVisible({ timeout: 30_000 });
  await deverrouiller(page);
  await expect(carte.or(liste).first()).toBeVisible({ timeout: 30_000 });
  // La carte peut passer avant que la clé gardée soit lue : attendre le bouton prêt ou la liste.
  const go = page.locator("button[data-rooms-confirm-go]:enabled");
  await expect(go.or(liste).first()).toBeVisible({ timeout: 30_000 });
  if (!(await go.isVisible())) return;
  await go.click();
  await expect(carte).toHaveCount(0, { timeout: 30_000 });
}

/**
 * « Se déconnecter » : menu du pseudo sur ordinateur ; sur téléphone, sous la liste des sections de
 * la page Compte (audit visuel B13 : plus dans la barre du bas). Ouvre la confirmation, sans la valider.
 * Page rechargée avant (verrou d'ouverture, 16 décembre) : déverrouillée d'abord.
 */
export async function ouvrirDeconnexion(page: Page): Promise<void> {
  await deverrouiller(page);
  if (page.viewportSize()!.width >= 768) {
    await page.locator("[data-nav-account]").click();
    return page.locator("[data-nav-logout]").click();
  }
  const sortie = page.locator("[data-compte-sortie]");
  const retour = page.locator("[data-compte-retour]");
  await allerSansRecharger(page, "/account");
  await expect(sortie.or(retour).first()).toBeVisible({ timeout: 30_000 });
  if (await retour.isVisible()) await retour.click();
  await sortie.click();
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

/**
 * Appareil sans clé de la liste de « Salons » gardée (autre appareil, base effacée) : l'enregistrement
 * « liste » de la base du compte est retiré (le reste de la session reste).
 */
export async function oublierCleListe(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((ok, ko) => {
        const r = indexedDB.open("shhdrop-compte", 1);
        r.onerror = () => ko(r.error);
        r.onsuccess = () => {
          const tx = r.result.transaction("entries", "readwrite");
          tx.objectStore("entries").delete("liste");
          tx.oncomplete = () => (r.result.close(), ok());
          tx.onerror = () => ko(tx.error);
        };
      }),
  );
}
