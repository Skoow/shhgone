// Paiement (conception du paiement ; D42-44 : paiement unique en cryptomonnaie seulement) contre
// le vrai serveur avec SHH_PAIEMENT=1 (bac à sable NOWPayments, clés d'essai écrites par
// e2e/server.ts) : bouton actif seulement quand le moyen est proposé et la case
// cochée (aucun pays demandé, D42-45) ; pass dans X-Shh-Pass, jamais dans l'adresse ; redirection seulement vers la page
// hébergée ; page de retour (reçu, en attente, non abouti ; rien à arrêter). La commande elle-même
// est interceptée dans le navigateur (aucun appel réel au prestataire depuis les tests ; le
// serveur est couvert par server/internal/paiement et server/internal/api) ; l'état d'un pass
// inconnu est lu au vrai serveur.
import { fileURLToPath } from "node:url";
import { axe, expect, test } from "./fixtures";

test.use({ locale: "fr-FR", timezoneId: "Europe/Berlin", shhServer: { paiement: { ipnNOWPayments: "ipn-e2e" } } });
const SHOTS = fileURLToPath(new URL("../test-results/captures/paiement/", import.meta.url));
const w = (isMobile: boolean) => (isMobile ? 390 : 1440);
const PASS = /^[A-Za-z0-9_-]{43}$/;

test("Offres avec paiement : conditions du bouton, pass dans l'en-tête, erreur du prestataire, redirection vers la page hébergée ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/pricing");
  const co = page.locator("[data-checkout]");
  // Appels des salons : Plus et Pro « Inclus », réservés à ces offres, sans
  // « bientôt » ; Gratuit « Non inclus ».
  for (const x of ["plus", "pro"]) await expect(co.locator(`td[data-calls="${x}"]`)).toHaveText("Inclus");
  await expect(co.locator('td[data-calls="free"]')).toHaveText("Non inclus");
  await expect(co.locator("td[data-calls]").first().locator("xpath=..").locator("th")).toHaveText("Appels audio et vidéo");
  await co.locator('[data-tier="pro"] .big').click();
  await co.locator("[data-billing]").getByText("Un an").click();
  const sum = co.locator("[data-summary]");
  const go = sum.locator("[data-pay]");
  const pourquoi = sum.locator("[data-wait]");
  // Un seul moyen, sans choix à faire : la cryptomonnaie, en paiement unique. Ni carte, ni
  // PayPal, ni choix de renouvellement (D42-44).
  await expect(co.locator("[data-means]")).toHaveCount(1);
  await expect(co.locator('[data-means="crypto"]')).toHaveText(/Cryptomonnaie\s*Paiement unique pour la durée choisie/);
  await expect(co.locator("[data-means] input, [data-renew]")).toHaveCount(0);
  await expect(sum.locator("[data-once]")).toHaveText("Paiement unique en cryptomonnaie pour la durée choisie. Aucune reconduction\u202f: rien n'est prélevé ensuite. À la fin, l'offre s'arrête\u202f; vous pouvez en racheter une.");
  expect(await co.innerText()).not.toMatch(/abonnement|renouvel|carte bancaire|PayPal|Stripe/i);
  // D42-45 : aucun pays demandé ni deviné (ni sélecteur, ni phrase) ; deux étapes numérotées
  // 1 (moyen de paiement) et 2 (accès immédiat) ; les phrases retirées ne sont plus là.
  await expect(co.locator("[data-pays], select")).toHaveCount(0);
  await expect(sum.locator("h3")).toHaveText(["1Moyen de paiement", "2Accès immédiat"]);
  expect(await co.innerText()).not.toMatch(/pays|fuseau horaire|Union européenne|pas encore ouvert|page sécurisée du prestataire, jamais sur Shhgone/i);
  await expect(page.locator("[data-pay-closed]")).toHaveCount(0);
  // Lien « Conditions de vente » : soulignement plein, continu.
  const cgv = sum.getByRole("link", { name: "Conditions de vente" });
  expect(await cgv.evaluate((a) => { const c = getComputedStyle(a); return [c.textDecorationLine, c.textDecorationStyle]; })).toEqual(["underline", "solid"]);
  // Contour des trois colonnes fermé jusqu'en bas du comparatif (Gratuit et Pro en gris, Plus en bleu).
  for (const x of ["free", "plus", "pro"]) {
    const bas = co.locator(`.cmp tbody:last-of-type tr:last-child td.${x}`);
    expect(await bas.evaluate((td) => getComputedStyle(td).boxShadow.split("inset").length - 1), x).toBe(3);
    expect(await co.locator(`[data-tier="${x}"]`).evaluate((c) => getComputedStyle(c).boxShadow.split("inset").length - 1), x).toBeGreaterThanOrEqual(1);
  }
  // Case de renonciation jamais précochée.
  await expect(sum.locator("[data-waiver]")).not.toBeChecked();
  await expect(pourquoi).toHaveText("Cochez la case de l'accès immédiat pour continuer.");
  await sum.locator("[data-waiver]").check();
  await expect(go).toBeEnabled();
  await expect(go).toHaveText("Payer sur la page sécurisée de NOWPayments");
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}offres-paiement-${w(isMobile)}.png`, fullPage: true });

  // 1) Prestataire injoignable : erreur dite, rien de prélevé, pass oublié.
  const vus: { url: string; headers: Record<string, string>; body: string | null }[] = [];
  await page.route("**/api/payment/order", async (route) => {
    const r = route.request();
    vus.push({ url: r.url(), headers: r.headers(), body: r.postData() });
    await route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"prestataire"}' });
  });
  await go.click();
  await expect(sum.locator("[data-pay-error]")).toHaveText("Le prestataire de paiement ne répond pas. Rien n'a été prélevé ; réessayez plus tard.");
  expect(vus).toHaveLength(1);
  expect(vus[0]!.headers["x-shh-pass"]).toMatch(PASS);
  // Preuve anti-robot calculée par la page (défi du vrai serveur).
  expect(JSON.parse(vus[0]!.body!)).toEqual({ offre: "pro", jours: 365, moyen: "crypto", renonciation: true, altcha: expect.stringMatching(/^[A-Za-z0-9+/]+=*$/), hp: "", shown_at: expect.any(String) });
  expect(vus[0]!.url).toBe(shh.origin + "/api/payment/order");
  expect(vus[0]!.url + vus[0]!.body).not.toContain(vus[0]!.headers["x-shh-pass"]!);
  const garde = () => page.evaluate(() => new Promise<number>((ok) => {
    const r = indexedDB.open("shhdrop-pass");
    r.onsuccess = () => {
      const db = r.result;
      const noms = [...db.objectStoreNames];
      if (noms.length === 0) return ok(0);
      const tx = db.transaction(noms, "readonly");
      let n = 0;
      for (const s of noms) tx.objectStore(s).count().onsuccess = (e) => (n += (e.target as IDBRequest<number>).result);
      tx.oncomplete = () => ok(n);
    };
  }));
  // Le pass est retiré après l'échec (seule la clé de la base reste).
  const apres = await garde();

  // 2) Réussite : la page hébergée s'ouvre (seule requête vers une autre origine).
  await page.unroute("**/api/payment/order");
  await page.route("**/api/payment/order", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"url":"https://sandbox.nowpayments.io/payment/?iid=4242"}' }),
  );
  // La page hébergée est demandée, puis rien n'est affiché (204 : le navigateur reste sur la
  // page) : sous WebKit, après une page d'une autre origine servie par route.fulfill, l'onglet
  // ne navigue plus (« Assertion error » de Playwright, run, reproduit en local) ;
  // un abort mène Chromium à une page d'erreur qui coupe la navigation suivante. La requête
  // suffit à la preuve.
  await page.route("https://sandbox.nowpayments.io/**", (route) => route.fulfill({ status: 204 }));
  const hosted = page.waitForRequest("https://sandbox.nowpayments.io/**");
  await go.click();
  expect((await hosted).url()).toBe("https://sandbox.nowpayments.io/payment/?iid=4242");
  expect(shh.foreignRequests.every((u) => u.startsWith("https://sandbox.nowpayments.io/"))).toBe(true);
  shh.foreignRequests.splice(0); // la redirection voulue vers la page hébergée
  // Retour : le pass en attente est lu sur l'appareil, son état demandé au vrai serveur
  // (commande jamais arrivée au serveur ici : « non abouti »).
  await page.goto(shh.origin + "/pricing/return");
  await expect(page.getByRole("heading", { level: 1, name: "Votre paiement" })).toBeVisible();
  await expect(page.locator('[data-return="non_aboutie"]')).toContainText("Paiement non abouti");
  expect(await garde()).toBe(apres + 1);
  await page.locator("[data-forget]").click();
  await expect(page.locator('[data-return="aucune"]')).toContainText("Aucune commande sur cet appareil");
  expect(await garde()).toBe(apres);
});

test("Retour : en attente, puis reçu (paiement unique, rien à arrêter), note de vente ; sans commande ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/pricing/return");
  await expect(page.locator('[data-return="aucune"]')).toContainText("Cette page affiche le résultat d'un paiement commencé sur cet appareil.");
  // Une commande Plus pour un mois (paiement unique) passée sur cet appareil.
  await page.goto(shh.origin + "/pricing");
  const co = page.locator("[data-checkout]");
  await co.locator('[data-tier="plus"] .big').click();
  await co.locator("[data-waiver]").check();
  await page.route("**/api/payment/order", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"url":"https://sandbox.nowpayments.io/payment/?iid=2"}' }),
  );
  // Page hébergée demandée, rien affiché (204, voir le test précédent).
  await page.route("https://sandbox.nowpayments.io/**", (route) => route.fulfill({ status: 204 }));
  const hosted = page.waitForRequest(/^https:\/\/sandbox\.nowpayments\.io\//);
  await co.locator("[data-pay]").click();
  await hosted;
  shh.foreignRequests.splice(0);
  // En attente d'abord, puis reçu (webhook arrivé).
  let n = 0;
  const etats: string[] = [];
  await page.route("**/api/payment/status", (route) => {
    etats.push(route.request().headers()["x-shh-pass"] ?? "");
    const e = n++ === 0 ? { v: 1, etat: "attente", offre: "plus", fin: null, droits: [] } : { v: 1, etat: "payee", offre: "plus", fin: "2026-12-20", droits: ["partage_plus"] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(e) });
  });
  await page.goto(shh.origin + "/pricing/return");
  await expect(page.locator('[data-return="attente"]')).toContainText("Paiement en attente");
  await expect(page.locator('[data-return="payee"]')).toContainText("Plus est enregistré sur cet appareil jusqu'au 19 décembre 2026.", { timeout: 15_000 });
  await expect(page.locator('[data-return="payee"]')).toContainText("Pour vous en servir, choisissez Plus dans les options d'un nouvel envoi");
  expect(etats.every((x) => PASS.test(x))).toBe(true);
  expect(new Set(etats).size).toBe(1);
  // Note de vente, faite sur l'appareil (S4) : seul GET /api/payment (régime de TVA du vrai
  // serveur, france) est lu ; aucune requête n'emporte de montant ni d'identité ; la note ne dit aucun pays.
  const lus: string[] = [];
  page.on("request", (r) => lus.push(`${r.method()} ${new URL(r.url()).pathname}`));
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("[data-note]").click()]);
  expect(dl.suggestedFilename()).toMatch(/^note-de-vente-shhgone-\d{4}-\d{2}-\d{2}\.html$/);
  const { readFile } = await import("node:fs/promises");
  const note = await readFile((await dl.path())!, "utf8");
  for (const x of ["Note de vente", "Shhgone Plus, 1 mois, paiement unique", "cryptomonnaie (NOWPayments)", "TVA (20 %)", "5,83 €", "1,17 €", "7,00 €", "[À COMPLÉTER : SIREN]", "TVA française.", "Paiement unique : aucune reconduction"])
    expect(note).toContain(x);
  expect(note).not.toMatch(/<script|src=|href=/i);
  expect(note).not.toMatch(/Pays|OSS/);
  expect(lus.filter((x) => x.includes("/api/"))).toEqual(["GET /api/payment"]);
  // Paiement unique : dit sur la page ; aucun bouton d'arrêt, aucune requête d'arrêt.
  await expect(page.locator('[data-return="payee"] [data-once]')).toHaveText("Paiement unique\u202f: rien n'est prélevé ensuite. L'offre s'arrête seule à cette date\u202f; vous pouvez en racheter une.");
  await expect(page.locator("[data-stop], [data-stopped], [data-stop-account]")).toHaveCount(0);
  await expect(page.locator("[data-return]")).not.toContainText(/abonnement|renouvel/i);
  expect(lus.some((x) => x.includes("/api/payment/cancel"))).toBe(false);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}retour-recu-${w(isMobile)}.png`, fullPage: true });
});

test("Le vrai serveur : GET /api/payment (crypto seulement), état d'un pass inconnu, route d'arrêt et webhooks retirés, IPN NOWPayments mal signé refusé", async ({ shh, request }) => {
  const o = await (await request.get(shh.origin + "/api/payment")).json();
  expect(o).toEqual({ v: 1, moyens: ["crypto"], bientot: [], tva: { regime: "france", taux: 2000 } });
  // D42-45 : une commande qui porte encore un pays est refusée (champ inconnu), avant toute autre vérification utile ici.
  const refus = await request.post(shh.origin + "/api/payment/order", { headers: { "X-Shh-Pass": Buffer.alloc(32, 6).toString("base64url"), "Content-Type": "application/json" }, data: { offre: "plus", jours: 30, moyen: "crypto", pays: "FR", renonciation: true, altcha: "", hp: "", shown_at: "" } });
  expect(refus.status()).toBe(400);
  const pass = Buffer.alloc(32, 5).toString("base64url");
  const e = await request.post(shh.origin + "/api/payment/status", { headers: { "X-Shh-Pass": pass } });
  // Plus de champ `renouvelle` (D42-44).
  expect(await e.json()).toEqual({ v: 1, etat: "inconnue", offre: null, fin: null, droits: [] });
  // Route d'arrêt supprimée ; webhooks de Stripe et PayPal retirés.
  expect((await request.post(shh.origin + "/api/payment/cancel", { headers: { "X-Shh-Pass": pass } })).status()).toBe(404);
  for (const nom of ["stripe", "paypal"]) expect((await request.post(shh.origin + `/api/payment/webhook/${nom}`, { data: "{}" })).status(), nom).toBe(404);
  const wh = await request.post(shh.origin + "/api/payment/webhook/nowpayments", { headers: { "X-Nowpayments-Sig": "00".repeat(64), "Content-Type": "application/json" }, data: '{"payment_status":"waiting"}' });
  expect(wh.status()).toBe(400);
  // IPN bien signé (secret d'essai de ce serveur) d'un événement non traité (sans commande) : 200.
  const { createHmac } = await import("node:crypto");
  const corps = '{"payment_status":"waiting"}';
  const sig = createHmac("sha512", "ipn-e2e").update(corps).digest("hex");
  const ok = await request.post(shh.origin + "/api/payment/webhook/nowpayments", { headers: { "X-Nowpayments-Sig": sig, "Content-Type": "application/json" }, data: corps });
  expect(ok.status()).toBe(200);
});
