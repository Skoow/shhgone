// Pages d'information et en-tête : Sécurité (limites honnêtes),
// Confidentialité, Conditions et Mentions légales (squelettes « En cours de rédaction », aucune
// identité inventée), Signaler un abus, Offres (« par partage »). Captures fr-FR 390 et 1440.
import { fileURLToPath } from "node:url";
import { axe, captureOf, expect, test } from "./fixtures";

test.use({ locale: "fr-FR" });
const SHOTS = fileURLToPath(new URL("../test-results/captures/UI5/", import.meta.url));
const w = (isMobile: boolean) => (isMobile ? 390 : 1440);
/** Captures de la page Contact, de la section « Vérifier cette version » et du pied de page. */
const CAPTURES = fileURLToPath(new URL("../test-results/captures/", import.meta.url));

test("Sécurité : chiffrement, ce que voit le serveur, limites ; minimum légal sans détail technique (9 décembre) ; jamais « 100 % » ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/security");
  await expect(page.getByRole("heading", { level: 1, name: "Sécurité" })).toBeVisible();
  for (const h of ["Chiffré de bout en bout", "Le lien et le mot de passe", "Ce que voit notre serveur", "Ce que Shhgone ne peut pas faire", "QR code et partage en un geste", "Caméra et micro"])
    await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
  const main = page.locator("main");
  for (const x of ["historique", "capture d'écran", "adresse IP", "à la fin de sa durée", "Jamais la clé ni le mot de passe"]) await expect(main).toContainText(x);
  const text = await main.innerText();
  expect(text).not.toMatch(/100\s?%|sécurisé à|audit|Suisse|Islande/i);
  // Retours UI6 : corps sans jargon ni noms d'algorithmes ; détails repliés en bas, liens publics.
  expect(text).not.toMatch(/AES|Argon|HKDF|WebCrypto|libsodium|Permissions-Policy|SHA-/);
  const tech = page.locator("[data-tech]");
  await expect(tech).not.toHaveAttribute("open");
  await tech.locator("summary").click();
  await expect(tech).toContainText("cosign");
  expect(await tech.innerText()).not.toMatch(/AES|Argon|HKDF|Permissions-Policy/);
  await expect(tech.getByRole("link", { name: /Code source public/ })).toHaveAttribute("href", "https://github.com/Skoow/shhgone");
  await expect(tech.getByRole("link", { name: /Spécification publique/ })).toHaveAttribute("href", /docs\/conception\/specs\/2026-11-03-shhdrop-design\.md$/);
  await tech.locator("summary").click();
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}securite-${w(isMobile)}.png`, fullPage: true });
});

test("Confidentialité, Signaler, Conditions, Mentions : contenus, aucun bandeau « En cours de rédaction », aucun e-mail ni identité inventée", async ({ page, shh }) => {
  await page.goto(shh.origin + "/privacy");
  await expect(page.locator("main")).toContainText("Aucun cookie");
  await expect(page.locator("main")).toContainText("Votre adresse IP n'est pas enregistrée");
  // Aucun repli Google reCAPTCHA (retiré) : la page n'en parle pas.
  await expect(page.locator("#pas")).toContainText("sans service extérieur");
  await expect(page.locator("main")).not.toContainText("Google");
  await page.goto(shh.origin + "/report");
  await expect(page.getByRole("heading", { level: 1, name: "Signaler un abus" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Signaler");
  // Signalement complet par écrit (DSA art. 16) : lien, explication, nom et e-mail, bonne foi.
  await expect(page.locator("main")).toContainText("de bonne foi");
  // Mentions légales : éditeur entrepreneur individuel (EI) (LCEN art. 1-1, I), sans emplacement à
  // compléter (décision du propriétaire, 2 décembre 2026), point de contact unique du DSA (art. 11
  // et 12), hébergeur OVH.
  await page.goto(shh.origin + "/legal");
  await expect(page.getByRole("heading", { level: 1, name: "Mentions légales" })).toBeVisible();
  await expect(page.locator("[data-draft]")).toHaveCount(0); // bandeau retiré (2 décembre)
  await expect(page.locator("main")).not.toContainText("compléter par le propriétaire");
  await expect(page.locator("main")).toContainText("contact@shhgone.com");
  await expect(page.locator("main")).toContainText("OVH SAS");
  await expect(page.locator("main")).toContainText("entrepreneur individuel");
  await expect(page.locator("main")).not.toContainText("TVA"); // aucune mention de TVA sur les pages (2 décembre)
  await expect(page.locator("main")).toContainText("Shhgone est édité par un entrepreneur individuel (EI).");
  await expect(page.locator("main")).toContainText("Directeur de la publication : l'éditeur.");
  await expect(page.locator("main")).not.toContainText("article 1-1, II");
  await expect(page.locator("main")).not.toContainText("micro-entreprise");
  expect(await axe(page)).toEqual([]);
  // Conditions : modération décrite (DSA art. 14), aucune coordonnée ni hébergeur ; pas de section de rétractation, une phrase de renonciation ; pas de micro-entreprise (D42-56).
  await page.goto(shh.origin + "/terms");
  await expect(page.locator("main")).toContainText("aucun outil automatique de modération");
  expect(await page.locator("main").innerText()).not.toMatch(/@|SAS|SARL|OVH|Hetzner|Scaleway/);
  // Seule la phrase de renonciation (case d'achat, L221-28) parle de rétractation.
  const conditions = (await page.locator("main").innerText()).replace(/Avant de payer, la page Offres[^.]*\./u, "");
  expect(conditions).not.toMatch(/rétract|R221-1|micro-entreprise/iu);
  await expect(page.locator("main")).toContainText("renoncez expressément à votre droit de rétractation");
  expect(await axe(page)).toEqual([]);
  await page.goto(shh.origin + "/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Conditions d'utilisation et de vente" })).toBeVisible();
  await expect(page.locator("main")).toContainText("la moitié de ses ouvertures permises");
  await expect(page.locator("main")).not.toContainText("compléter par le propriétaire");
  // Aucune adresse e-mail hors des pages Contact et Mentions légales (la commande de vérification
  // de Sécurité cite « release.yml@refs/… », qui n'en est pas une).
  for (const p of ["/security", "/privacy", "/report", "/terms"]) {
    await page.goto(shh.origin + p);
    await expect(page.locator("[data-draft]")).toHaveCount(0);
    expect(await page.locator("main").innerText()).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    await expect(page.locator('main a[href^="mailto:"]')).toHaveCount(0);
  }
  // Les pages qui renvoyaient au « contact des mentions légales » mènent à la page Contact.
  for (const p of ["/privacy", "/report", "/legal"]) {
    await page.goto(shh.origin + p);
    await expect(page.locator('main a[href="/contact"]').first()).toBeVisible();
    await expect(page.locator("main")).not.toContainText("contact des mentions légales");
  }
});

// Emplacements à compléter retirés de toutes les pages (décision du propriétaire, 2 décembre 2026) :
// aucune forme entre crochets, en français comme en anglais.
test("pages d'information (FR et EN) : aucun emplacement « [À COMPLÉTER » ni semblable", async ({ page, shh }) => {
  const EMPLACEMENT = /\[\s*(?:[àa]\s+(?:compl[ée]ter|d[ée]signer|v[ée]rifier)|to\s+be\s+(?:completed|appointed|checked))/iu;
  for (const p of ["/security", "/privacy", "/terms", "/legal", "/report", "/contact"])
    for (const pre of ["", "/en"]) {
      await page.goto(shh.origin + pre + p);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.locator("main").innerText(), pre + p).not.toMatch(EMPLACEMENT);
    }
});

test("Contact : adresse en lien mailto, « Copier l'adresse », pour quoi écrire, ce qu'il ne faut jamais envoyer ; sans adresse postale ni délai ; pied de page ; captures", async ({ page, shh, isMobile, context, browserName }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  if (browserName === "chromium") await context.grantPermissions(["clipboard-write"], { origin: shh.origin });
  await page.goto(shh.origin + "/contact");
  await expect(page.getByRole("heading", { level: 1, name: "Contact" })).toBeVisible();
  await expect(page).toHaveTitle(/^Contact · Shhgone$/);
  const main = page.locator("main");
  for (const h of ["Notre adresse", "Pour quoi nous écrire", "Ce qu'il ne faut jamais nous envoyer", "Ce que devient votre message"])
    await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
  const mail = page.locator("[data-mail]");
  const addr = mail.getByRole("link", { name: "contact@shhgone.com" });
  await expect(addr).toHaveAttribute("href", "mailto:contact@shhgone.com");
  // Un lien mailto n'ouvre pas de nouvel onglet et ne charge rien.
  await expect(addr).not.toHaveAttribute("target");
  await expect(main).toContainText("En français ou en anglais");
  await expect(main).toContainText("Le lien complet d'un partage, avec son mot de passe s'il en a un");
  await expect(main.getByRole("link", { name: "Signaler un abus" })).toHaveAttribute("href", "/report");
  const text = await main.innerText();
  expect(text).not.toMatch(/\b\d{5}\b|rue |cedex|délai|sous \d|\d+\s?(h|heures?|jours?)\b/i);
  // Une seule adresse, celle de contact.
  expect(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g)).toEqual(["contact@shhgone.com"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${CAPTURES}contact-${w(isMobile)}.png`, fullPage: true });
  // « Copier l'adresse » : copiée (le bouton le dit), ou, sans presse-papiers, l'adresse est
  // sélectionnée pour une copie à la main.
  const copy = mail.getByRole("button", { name: "Copier l'adresse" });
  await copy.click();
  if (browserName === "chromium") {
    await expect(mail.getByRole("button", { name: "Adresse copiée" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText().catch(() => "refusé"))).toMatch(/^(contact@shhgone\.com|refusé)$/);
  } else {
    await expect
      .poll(async () => (await mail.getByRole("button", { name: "Adresse copiée" }).count()) > 0 || (await page.evaluate(() => getSelection()?.toString())) === "contact@shhgone.com")
      .toBe(true);
  }
  // Pied de page : « Contact » dans la colonne « Aide » (1er décembre).
  const foot = page.locator("footer[data-foot]");
  const aide = foot.getByRole("list", { name: "Aide" });
  await expect(aide.getByRole("link", { name: "Contact", exact: true })).toHaveAttribute("href", "/contact");
  await expect(aide.getByRole("link", { name: "Contact", exact: true })).toHaveAttribute("aria-current", "page");
  // Version anglaise.
  await page.goto(shh.origin + "/en/contact");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1, name: "Contact" })).toBeVisible();
  await expect(page.locator("[data-mail]").getByRole("button", { name: "Copy the address" })).toBeVisible();
  await expect(page.locator("main")).toContainText("In French or English");
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${CAPTURES}contact-en-${w(isMobile)}.png`, fullPage: true });
});

test("pied de page : trois colonnes titrées (ordinateur et téléphone, 390 et 360) ; captures", async ({ page, shh, isMobile }) => {
  for (const width of isMobile ? [390, 360] : [1440]) {
    await page.setViewportSize({ width, height: isMobile ? 844 : 900 });
    await page.goto(shh.origin + "/contact");
    const foot = page.locator("footer[data-foot]");
    await foot.scrollIntoViewIfNeeded();
    const lists = foot.getByRole("list");
    // Trois colonnes (1er décembre), liens par ordre alphabétique : Confiance (Confidentialité,
    // Open source, Sécurité) ; Légal (Conditions, Mentions) ; Aide (Contact, État du service, Signaler).
    // Libellé entier (lu par les lecteurs d'écran) ; sur téléphone, un libellé court est affiché à la place.
    const libelles = (nom: string) => foot.getByRole("list", { name: nom }).getByRole("listitem").evaluateAll((lis) => lis.map((li) => (li.querySelector(".lg") ?? li).textContent ?? ""));
    const confiance = (await libelles("Confiance")).map((x) => x.trim());
    expect(confiance).toHaveLength(3);
    expect(confiance[0]).toBe("Confidentialité");
    expect(confiance[1]).toContain("Open source sur GitHub");
    expect(confiance[2]).toBe("Sécurité");
    expect((await libelles("Légal")).map((x) => x.trim())).toEqual(["Conditions d'utilisation et de vente", "Mentions légales"]);
    expect((await libelles("Aide")).map((x) => x.trim())).toEqual(["Contact", "État du service", "Signaler un abus"]);
    // Colonnes par ordre alphabétique, titres en vrais titres (h2), jamais des liens (9 décembre).
    expect(await foot.getByRole("heading", { level: 2 }).allTextContents()).toEqual(["Aide", "Confiance", "Légal"]);
    expect(await foot.locator("h2.ch a").count()).toBe(0);
    // Interrupteur du thème : au même endroit (sous la phrase de la marque) sur ordinateur et téléphone ;
    // Espace le bascule, aria-checked suit.
    const sw = foot.getByRole("switch", { name: "Thème sombre" });
    const avant = await sw.getAttribute("aria-checked");
    await sw.focus();
    await page.keyboard.press("Space");
    await expect(sw).toHaveAttribute("aria-checked", avant === "true" ? "false" : "true");
    await expect(page.locator("html")).toHaveAttribute("data-theme", avant === "true" ? "light" : "dark");
    await page.keyboard.press("Space");
    await expect(sw).toHaveAttribute("aria-checked", avant!);
    const swb = (await sw.boundingBox())!;
    if (isMobile) {
      // Téléphone (12 décembre) : le logo et « Thème » sur une ligne ; plus de phrase de la marque.
      await expect(foot.locator(".tag")).toBeHidden();
      const logo = (await foot.locator(".foot-logo").boundingBox())!;
      expect(Math.abs(swb.y + swb.height / 2 - (logo.y + logo.height / 2))).toBeLessThan(4);
      expect(swb.x).toBeGreaterThan(logo.x + logo.width);
    } else {
      const tag = (await foot.locator(".tag").boundingBox())!;
      expect(swb.y).toBeGreaterThan(tag.y);
      expect(Math.abs(swb.x - tag.x)).toBeLessThan(2);
    }
    const rows = await lists.evaluateAll((uls) =>
      uls.flatMap((ul) => [...ul.querySelectorAll("li")].map((li) => {
        const r = li.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
      })),
    );
    // Trois colonnes titrées, alignées en haut, côte à côte, sur ordinateur comme sur téléphone
    // (retour du propriétaire du 12 décembre : libellés courts sur téléphone pour tenir).
    {
      const cols = await foot.locator(".col").evaluateAll((c) => c.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), left: Math.round(r.left) })));
      expect(cols).toHaveLength(3);
      expect(new Set(cols.map((c) => c.top)).size).toBe(1);
      expect(cols[0]!.left < cols[1]!.left && cols[1]!.left < cols[2]!.left).toBe(true);
    }
    if (isMobile) {
      // Cibles tactiles de 44 px au moins ; rien ne dépasse de l'écran.
      expect(rows).toHaveLength(8);
      for (const r of rows) expect(r.bottom - r.top, `${width} : hauteur d'un lien`).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // Libellés courts affichés (le libellé entier reste lu par les lecteurs d'écran).
      const courts = foot.getByRole("list", { name: "Légal" }).locator(".ct");
      await expect(courts).toHaveText(["CGV", "Mentions"]);
      for (const c of await courts.all()) await expect(c).toBeVisible();
    }
    await captureOf(foot, { path: `${CAPTURES}contact-pied-${width}.png` });
  }
});

test("Offres : durée, cartes et comparatif, choix de l'offre, récapitulatif ; rien n'est demandé ni prélevé ; capture", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  const lectures: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/payment")) lectures.push(r.url());
  });
  await page.goto(shh.origin + "/pricing");
  const co = page.locator("[data-checkout]");
  const norm = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
  // Paiement pas ouvert sur ce serveur : les cartes et le bouton portent « Bientôt » (bouton
  // inactif) ; plus de bandeau ni de phrase d'attente (D42-45) ; une seule lecture de /api/payment.
  await expect(co.locator("[data-pay]")).toHaveText("Bientôt");
  await expect(co.locator("[data-pay]")).toBeDisabled();
  await expect(co.locator("[data-pay-closed]")).toHaveCount(0);
  await expect(co.locator("[data-wait]")).toHaveText("");
  await expect(co.locator("[data-pays], select")).toHaveCount(0);
  expect(norm(await co.innerText())).not.toMatch(/pas encore ouvert sur ce serveur|Rien n'est demandé ni prélevé|page sécurisée du prestataire, jamais sur Shhgone|Pays de résidence|fuseau horaire|Union européenne/i);
  for (const x of ["plus", "pro"]) await expect(co.locator(`[data-tier="${x}"] [data-soon]`)).toHaveText("Bient\u00f4t");
  // Appels : inclus dans Plus et Pro, réservés à ces offres ; plus de « bientôt ».
  // Appels gratuits limités à 2 min par salon (D42-66, APPELS-6) ; Plus et Pro : « Illimité » sur la page des offres (D42-109).
  await expect(co.locator('td[data-calls="plus"]')).toHaveText("Illimité");
  await expect(co.locator('td[data-calls="pro"]')).toHaveText("Illimité");
  await expect(co.locator('td[data-calls="free"]')).toHaveText("2\u202fmin"); // D42-104, D42-109
  await expect(co.locator("td[data-calls]").first().locator("xpath=..").locator("th")).toHaveText("Appels");
  expect(lectures).toEqual([shh.origin + "/api/payment"]);
  // Trois offres, une carte chacune ; le détail est dans le comparatif aligné, pas dans les cartes.
  await expect(co.locator("[data-tier]")).toHaveCount(3);
  await expect(page.locator("[data-offers], [data-prices]")).toHaveCount(0);
  for (const [x, size] of [["free", "2 Go"], ["plus", "10 Go"], ["pro", "20 Go"]] as const) expect(norm(await co.locator(`[data-tier="${x}"]`).innerText())).toContain(size);
  // Un mois par défaut ; un an au choix. Prix « 10 € pour 1 mois » (D42-103 : Plus à 10 € par mois,
  // 100 € par an ; Pro 25 €, 250 €), sans mention de TVA.
  expect(norm(await co.locator('[data-tier="plus"] [data-price]').innerText())).toMatch(/10 €\s*pour 1\s*mois/);
  await expect(co.locator("[data-mois-offerts]")).toHaveCount(0);
  await co.locator("[data-billing]").getByText("Un an").click();
  expect(norm(await co.locator('[data-tier="plus"] [data-price]').innerText())).toMatch(/100 €\s*pour 1\s*an/);
  // D42-80 : sous le prix d'un an, l'équivalent mensuel et l'économie ; mois offerts exacts par carte.
  await expect(co.locator('[data-tier="plus"] [data-alt]')).toHaveText("soit 8,33 € par mois, 20 € d'économie");
  await expect(co.locator('[data-tier="pro"] [data-alt]')).toHaveText("soit 20,83 € par mois, 50 € d'économie");
  await expect(co.locator('[data-tier="plus"] [data-mois-offerts]')).toHaveText("2 mois offerts");
  await expect(co.locator('[data-tier="pro"] [data-mois-offerts]')).toHaveText("2 mois offerts");
  await expect(co.locator("[data-billing] [data-mois-offerts], [data-billing] .gift")).toHaveCount(0);
  await co.locator("[data-billing]").getByText("Un mois").click();
  expect(norm(await co.locator('[data-tier="plus"] [data-price]').innerText())).toMatch(/10 €\s*pour 1\s*mois/);
  expect(norm(await co.locator('[data-tier="pro"] [data-price]').innerText())).toMatch(/25 €\s*pour 1\s*mois/);
  // Gratuit : l'offre en cours, rien à choisir.
  await expect(co.locator('[data-tier="free"] input')).toHaveCount(0);
  await expect(co.locator("[data-summary]")).toHaveCount(0);
  await co.locator('[data-tier="pro"] .big').click();
  const sum = co.locator("[data-summary]");
  expect(norm(await sum.innerText())).toMatch(/Pro · Un mois · 25 €/);
  // Un seul moyen, dit sans choix à faire : paiement unique en cryptomonnaie (D42-44).
  await expect(co.locator("[data-means]")).toHaveCount(1);
  await expect(co.locator('[data-means="crypto"]')).toContainText("Cryptomonnaie");
  await expect(sum.locator("[data-once]")).toContainText("Paiement unique en cryptomonnaie");
  expect(norm(await co.innerText())).not.toMatch(/abonnement|renouvel|carte bancaire/i);
  // OFFRES-3 (campagne d'essais du 6 décembre) : ce qu'on achète est ce qui marche, plus de ligne « Bientôt ».
  await expect(co.locator(".adds li").filter({ hasText: "première ouverture" })).toHaveCount(0);
  await expect(co.locator(".adds li")).toHaveCount(2);
  // Paiement pas ouvert sur ce serveur (sans SHH_PAIEMENT) : le bouton le dit, aucun prélèvement.
  const go = sum.getByRole("button", { name: "Bientôt" });
  await expect(go).toBeDisabled();
  // D42-45 : plus de phrase d'attente sous le bouton (« Bientôt » suffit).
  await expect(go).toHaveAccessibleDescription("");
  await expect(page.locator("main form, main input[type=email], main input[type=password], main img")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}offres-${w(isMobile)}.png`, fullPage: true });
});

test("Offres à 320 et 402 px, un mois puis un an (D42-76, D42-80) : prix et équivalent mensuel sans débordement ; captures FR et EN", async ({ page, shh, isMobile }) => {
  test.skip(!isMobile, "largeurs de téléphone");
  for (const [lang, path, an, alt] of [
    ["fr", "/pricing", "Un an", /soit\s8,33\s€\spar mois, 20\s€\sd'économie/],
    ["en", "/en/pricing", "One year", /just\s€8\.33\sa month, save\s€20/],
  ] as const) {
    for (const width of [320, 402]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(shh.origin + path);
      const co = page.locator("[data-checkout]");
      await expect(co.locator('[data-tier="plus"] [data-price]')).toBeVisible();
      await page.screenshot({ path: `${CAPTURES}offres-mois-${lang}-${width}.png` });
      await co.locator("[data-billing]").getByText(an).click();
      const plus = co.locator('[data-tier="plus"] [data-alt]');
      await expect(plus).toHaveText(alt);
      // Une ligne discrète qui tient dans sa carte (au plus deux lignes, rien qui dépasse).
      const r = await plus.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).fontSize) }));
      expect(r.sw, `${lang} ${width}`).toBeLessThanOrEqual(r.cw + 1);
      expect(r.h, `${lang} ${width}`).toBeLessThan(3.2 * r.lh);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `${CAPTURES}offres-an-${lang}-${width}.png` });
      // Cartes Plus et Pro en entier (carrousel horizontal sur téléphone).
      for (const tier of ["plus", "pro"]) await captureOf(co.locator(`[data-tier="${tier}"]`), { path: `${CAPTURES}offres-an-${lang}-${width}-${tier}.png` });
    }
  }
});

test("en-tête : air au-dessus du logo, sans roue des Réglages ; pied de page ; captures", async ({ page, shh, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shh.origin + "/security");
  // Le premier élément de la barre (logo, ou « Retour » sur téléphone) n'est plus collé en haut.
  const first = await page.locator(isMobile ? "header.top .bar" : "header.top a.logo").boundingBox();
  expect(first!.y).toBeGreaterThanOrEqual(8);
  // Plus de roue des Réglages : son contenu est dans le pied de page.
  await expect(page.getByRole("banner").getByRole("button", { name: "Réglages" })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}entete-${w(isMobile)}.png` });
  const foot = page.locator("footer[data-foot]");
  await foot.scrollIntoViewIfNeeded();
  await expect(foot).toBeVisible();
  await captureOf(foot, { path: `${SHOTS}pied-${w(isMobile)}.png` });
});

test("pied de page en anglais : colonnes et liens par ordre alphabétique (9 décembre)", async ({ browser, shh }) => {
  const ctx = await browser.newContext({ locale: "en-US" });
  const page = await ctx.newPage();
  await page.goto(shh.origin + "/en/contact");
  const foot = page.locator("footer[data-foot]");
  await foot.scrollIntoViewIfNeeded();
  expect(await foot.getByRole("heading", { level: 2 }).allTextContents()).toEqual(["Help", "Legal", "Trust"]);
  for (const nom of ["Help", "Legal", "Trust"]) {
    const l = (await foot.getByRole("list", { name: nom }).getByRole("listitem").allTextContents()).map((x) => x.trim());
    expect([...l].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })), nom).toEqual(l);
  }
  await expect(foot.getByRole("switch", { name: "Dark theme" })).toHaveCount(1);
  await ctx.close();
});
