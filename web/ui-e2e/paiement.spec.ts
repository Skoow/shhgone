// Paiement (conception du paiement ; D42-44 : paiement unique en cryptomonnaie seulement ; D42-54 :
// OxaPay, branché seulement quand sa clé marchand est posée) contre le vrai serveur avec
// SHH_PAIEMENT=1 (base d'essai, aucun secret donc aucun prestataire, e2e/server.ts) : les offres payantes
// disent « Bientôt », le bouton de paiement reste inactif même la case cochée, aucune commande ni
// défi anti-robot n'est demandé, aucune autre origine n'est jointe ; page de retour sans commande ;
// accès offert rangé par son lien ; le vrai serveur ne vend rien (aucun moyen, aucune route de
// webhook).
import { fileURLToPath } from "node:url";
import { axe, captureOf, expect, test } from "./fixtures";
import { passOffert } from "./pass-helpers";

test.use({ locale: "fr-FR", timezoneId: "Europe/Berlin", shhServer: { paiement: true } });
const SHOTS = fileURLToPath(new URL("../test-results/captures/paiement/", import.meta.url));
const w = (isMobile: boolean) => (isMobile ? 390 : 1440);

test("Offres, paiement activé sans prestataire : « Bientôt » partout, bouton inactif, aucune commande ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  const api: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) api.push(`${r.method()} ${u.pathname}`);
  });
  await page.goto(shh.origin + "/pricing");
  const co = page.locator("[data-checkout]");
  // Appels des salons : Plus et Pro « Inclus », réservés à ces offres, sans
  // « bientôt » ; Gratuit « Non inclus ».
  // Appels gratuits limités à 2 min par salon (D42-66, APPELS-6) ; Plus et Pro : 5 ou 20 salons par jour (n° 30).
  await expect(co.locator('td[data-calls="plus"]')).toHaveText("Sans limite de durée, dans 5\u202fsalons par jour");
  await expect(co.locator('td[data-calls="pro"]')).toHaveText("Sans limite de durée, dans 20\u202fsalons par jour");
  await expect(co.locator('td[data-calls="free"]')).toHaveText("2\u202fmin par salon"); // D42-104
  await expect(co.locator("td[data-calls]").first().locator("xpath=..").locator("th")).toHaveText("Appels");
  // D42-52 : Plus et Pro portent « Bientôt » (pas Gratuit).
  await expect(co.locator('[data-tier="plus"] [data-soon], [data-tier="pro"] [data-soon]')).toHaveText(["Bientôt", "Bientôt"]);
  await expect(co.locator('[data-tier="free"] [data-soon]')).toHaveCount(0);
  await co.locator('[data-tier="pro"] .big').click();
  await co.locator("[data-billing]").getByText("Un an").click();
  const sum = co.locator("[data-summary]");
  const go = sum.locator("[data-pay]");
  // Un seul moyen, sans choix à faire : la cryptomonnaie, en paiement unique (D42-44).
  await expect(co.locator("[data-means]")).toHaveCount(1);
  await expect(co.locator('[data-means="crypto"]')).toHaveText(/Cryptomonnaie\s*Paiement unique pour la durée choisie/);
  await expect(co.locator("[data-means] input, [data-renew]")).toHaveCount(0);
  await expect(sum.locator("[data-once]")).toHaveText("Paiement unique en cryptomonnaie pour la durée choisie. Aucune reconduction : rien n'est prélevé ensuite. À la fin, l'offre s'arrête ; vous pouvez en racheter une.");
  expect(await co.innerText()).not.toMatch(/abonnement|renouvel|carte bancaire/i);
  // D42-45 : aucun pays demandé ni deviné ; deux étapes numérotées.
  await expect(co.locator("[data-pays], select")).toHaveCount(0);
  await expect(sum.locator("h3")).toHaveText(["1Moyen de paiement", "2Accès immédiat"]);
  expect(await co.innerText()).not.toMatch(/pays|fuseau horaire|Union européenne|pas encore ouvert|page sécurisée du prestataire, jamais sur Shhgone/i);
  // Lien « Conditions de vente » : soulignement plein, continu.
  const cgv = sum.getByRole("link", { name: "Conditions de vente" });
  expect(await cgv.evaluate((a) => { const c = getComputedStyle(a); return [c.textDecorationLine, c.textDecorationStyle]; })).toEqual(["underline", "solid"]);
  // Contour des trois colonnes fermé jusqu'en bas du comparatif (Gratuit et Pro en gris, Plus en bleu).
  for (const x of ["free", "plus", "pro"]) {
    const bas = co.locator(`.cmp tbody:last-of-type tr:last-child td.${x}`);
    expect(await bas.evaluate((td) => getComputedStyle(td).boxShadow.split("inset").length - 1), x).toBe(3);
    expect(await co.locator(`[data-tier="${x}"]`).evaluate((c) => getComputedStyle(c).boxShadow.split("inset").length - 1), x).toBeGreaterThanOrEqual(1);
  }
  // Case d'exécution immédiate (D42-55) jamais précochée ; même cochée, aucun paiement possible.
  await expect(sum.locator("[data-waiver]")).not.toBeChecked();
  // OFFRES-18 (campagne d'essais du 6 décembre) : vente fermée, case inactive, dit en tête.
  await expect(sum.locator("[data-waiver]")).toBeDisabled();
  await expect(sum.locator("[data-closed]")).toHaveText("Les offres ne sont pas encore en vente.");
  await expect(go).toHaveText("Bientôt");
  await expect(go).toBeDisabled();
  await expect(sum.locator("[data-wait]")).toHaveText("");
  await go.click({ force: true });
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}offres-bientot-${w(isMobile)}.png`, fullPage: true });
  // Seule l'offre du serveur a été lue : ni commande, ni défi anti-robot ; aucune autre origine.
  expect(api.filter((x) => x.startsWith("POST /api/payment") || x.includes("/api/captcha"))).toEqual([]);
  expect(api).toContain("GET /api/payment");
  expect(shh.foreignRequests).toEqual([]);
});

test("D42-81 : cartes en Go par mois (Plus 150 Go, Pro 300 Go, 20 Go par partage), « 1 mois » et « 1 an » ; captures à 402 px", async ({ page, shh, isMobile }) => {
  test.skip(!isMobile, "captures téléphone");
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto(shh.origin + "/pricing");
  const co = page.locator("[data-checkout]");
  const cle = (x: string) => co.locator(`[data-tier="${x}"] .key`);
  // D42-90 : ouvertures les mêmes pour toutes (10), dites au comparatif, plus sur les cartes.
  // D42-103 (5 décembre) : 150 Go par mois pour Plus.
  await expect(cle("plus")).toHaveText(/^150\sGo par mois\s·\s10\sGo par partage\s·\s3\sjours$/u);
  await expect(cle("pro")).toHaveText(/^300\sGo par mois\s·\s20\sGo par partage\s·\s7\sjours$/u);
  await expect(cle("free")).toHaveText(/^2\sGo par partage\s·\s24\sh$/u);
  for (const [duree, nom] of [["Un mois", "mois"], ["Un an", "an"]] as const) {
    await co.locator("[data-billing]").getByText(duree, { exact: true }).click();
    // Cartes en défilement horizontal au téléphone : une capture par carte.
    for (const x of ["free", "plus", "pro"]) await captureOf(co.locator(`[data-tier="${x}"]`), { path: `${SHOTS}offres-go-${nom}-${x}-402.png` });
  }
  await co.locator('[data-tier="pro"] .big').click();
  // Campagne d'essais (textes, 5 décembre) : « rechargés chaque mois à la date d'achat » (de date à date).
  await expect(co.locator("[data-reserve]")).toHaveText(/^300\sGo inclus par mois, rechargés chaque mois à la date d'achat/u);
  await expect(co.locator(".cmp")).toContainText(/300\sGo par mois/u);
  expect(await axe(page)).toEqual([]);
});

test("Retour sans commande ; accès offert rangé par son lien ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/pricing/return");
  await expect(page.locator('[data-return="aucune"]')).toContainText("Cette page affiche le résultat d'un paiement commencé sur cet appareil.");
  // Accès offert (seul pass possible, D42-52) : lien lu, état demandé au vrai serveur, rangé.
  await passOffert(page, shh);
  await expect(page).toHaveURL(shh.origin + "/pricing/gift"); // le pass a quitté l'adresse
  await expect(page.locator('[data-gift="ok"]')).toContainText(/Accès Pro offert, jusqu'au \d{1,2} \S+ \d{4}/);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}acces-offert-${w(isMobile)}.png`, fullPage: true });
});

test("Le vrai serveur : GET /api/payment (aucun moyen, « bientot »), commande refusée, état d'un pass inconnu, ni route d'arrêt ni webhook", async ({ shh, request }) => {
  const o = await (await request.get(shh.origin + "/api/payment")).json();
  // D42-53 : plus de régime de TVA dans l'offre (franchise en base, aucun réglage).
  expect(o).toEqual({ v: 1, moyens: [], vente: "bientot", bientot: [] });
  // Aucune commande possible : sans session du compte, 401 compte_requis (D42-65) ; une commande
  // qui porte encore un pays est refusée (400) avant.
  const pass = Buffer.alloc(32, 5).toString("base64url");
  const ordre = (data: object) => request.post(shh.origin + "/api/payment/order", { headers: { "X-Shh-Pass": pass, "Content-Type": "application/json" }, data });
  const sans = await ordre({ offre: "plus", jours: 30, moyen: "crypto", renonciation: true, altcha: "", hp: "", shown_at: "" });
  expect(sans.status()).toBe(401);
  expect(await sans.json()).toEqual({ error: "compte_requis" });
  expect((await ordre({ offre: "plus", jours: 30, moyen: "crypto", pays: "FR", renonciation: true, altcha: "", hp: "", shown_at: "" })).status()).toBe(400);
  const e = await request.post(shh.origin + "/api/payment/status", { headers: { "X-Shh-Pass": pass } });
  expect(await e.json()).toEqual({ v: 1, etat: "inconnue", offre: null, fin: null, droits: [] });
  // Route d'arrêt supprimée (D42-44) ; sans clé OxaPay, aucun webhook n'est lu, le sien compris (D42-54).
  expect((await request.post(shh.origin + "/api/payment/cancel", { headers: { "X-Shh-Pass": pass } })).status()).toBe(404);
  for (const nom of ["oxapay", "btcpay", "nowpayments", "essai", "x"]) expect((await request.post(shh.origin + `/api/payment/webhook/${nom}`, { data: "{}" })).status(), nom).toBe(404);
});
