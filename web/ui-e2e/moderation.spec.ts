// D42-77 : lien supprimé par l'administration (tableau de bord, « Détruire »). Partage : vrai
// binaire Go avec le tableau de bord (SHH_ADMIN_LISTEN), partage envoyé par l'interface, détruit
// par POST /api/destroy (lien dans le corps), puis ouvert dans un contexte neuf : page d'état
// « moderated » avec le motif. Un lien jamais modéré (même forme) garde la page « introuvable »
// ordinaire, sans le motif (pas d'oracle). Salon : site avec compte et vrai serveur ; la réponse
// « moderated » de /api/rooms/meta est simulée (créer un salon exige un compte par passkey,
// éprouvé par salon.spec.ts ; la destruction réelle et la raison 8 aux membres connectés sont
// éprouvées par les tests Go et vitest) ; un salon inconnu garde l'écran ordinaire.
import { randomBytes } from "node:crypto";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { freshPage, sendShare } from "./open-helpers";

const ADMIN = randomBytes(24).toString("hex");
const FR = "Ce lien a été supprimé par Shhgone pour une utilisation non conforme aux conditions d'utilisation.";
const EN = "This link was removed by Shhgone for use that does not comply with the terms of use.";

base.describe("partage", () => {
  // Envoi par l'interface en français (sendShare) ; les lecteurs ont chacun leur langue.
  base.use({ locale: "fr-FR", shhServer: { comptes: { cle: new Uint8Array(randomBytes(32)), admin: ADMIN } } });

  base("détruit depuis le tableau de bord : le lien affiche le motif ; un lien inconnu ne l'affiche pas", async ({ page, shh, browser }) => {
    const sent = await sendShare(page, shh.origin + "/send", { text: "message à modérer", protect: false });
    const r = await fetch(`${shh.server.adminOrigin}/api/destroy`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "text/plain" },
      body: sent.link,
    });
    expect(r.status).toBe(200);
    expect(await r.text()).not.toContain(sent.link.split("#")[1]);

    for (const [locale, motif] of [["fr-FR", FR], ["en-US", EN]] as const) {
      const { ctx, page: lecteur } = await freshPage(browser, { locale });
      await lecteur.goto(sent.link);
      const etat = lecteur.locator("[data-invalid=moderated]");
      await expect(etat).toBeVisible({ timeout: 30_000 });
      await expect(etat).toContainText(motif);
      await ctx.close();
    }

    // Lien de même forme, jamais créé : page ordinaire, aucun motif.
    const { ctx, page: autre } = await freshPage(browser);
    const inconnu = sent.link.replace(/#l.+$/u, "#l" + randomBytes(32).toString("base64url"));
    await autre.goto(inconnu);
    await expect(autre.locator("[data-invalid]")).toBeVisible({ timeout: 30_000 });
    await expect(autre.locator("[data-invalid=moderated]")).toHaveCount(0);
    await expect(autre.locator("body")).not.toContainText(FR);
    await ctx.close();
  });
});

const testSalon = base.extend<object, { site: string }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhServer: async ({ site }, use) => use({ comptes: { cle: new Uint8Array(randomBytes(32)) }, env: { SHH_STATIC_DIR: site } }),
});

testSalon.describe("salon", () => {
  testSalon.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });
  testSalon.skip(({ browserName }) => browserName !== "chromium", "site avec compte : Chromium seulement, comme salon.spec.ts");

  testSalon("entrée refusée « moderated » : écran de fin avec le motif ; salon inconnu : écran ordinaire", async ({ page, shh }) => {
    const lien = `${shh.origin}/room#c${randomBytes(32).toString("base64url")}`;
    // Inconnu (vrai serveur) : aucun motif.
    await page.goto(lien);
    // Texte de la campagne d'essais du 6 décembre (SALON-ACCES-1, CONV-19) : « Salon introuvable ».
    await expect(page.getByRole("heading", { level: 1, name: "Discussion introuvable", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("discussion terminée, ou invitation changée.")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(FR);

    await page.route("**/api/rooms/meta", (route) =>
      route.fulfill({ status: 404, contentType: "application/json", body: '{"error":"moderated"}' }),
    );
    await page.goto("about:blank");
    await page.goto(lien);
    await expect(page.getByText(FR)).toBeVisible({ timeout: 30_000 });
  });
});
