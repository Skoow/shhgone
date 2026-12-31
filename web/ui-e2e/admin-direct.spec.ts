// Tableau de bord d'administration en direct (vrai serveur) : deux onglets, coupure et reprise, jeton
// oublié quand la session se ferme. Les nombres eux-mêmes : server/cmd/shhdrop/stats_test.go.
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { startServer, type TestServer } from "../e2e/server";

const JETON = randomBytes(32).toString("base64url");
let srv: TestServer;

test.beforeAll(async () => {
  srv = await startServer({ comptes: { cle: randomBytes(32), admin: JETON } });
});
test.afterAll(() => srv.dispose());
test.describe.configure({ mode: "serial" });

async function ouvrir(page: Page): Promise<void> {
  await page.goto(srv.adminOrigin! + "/#actions");
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#tableau")).toBeVisible();
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
}

// L'état relu en boucle peut être en route quand l'essai finit.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test("deux onglets : un gel se voit dans l'autre en moins d'une seconde, sans changer une confirmation en cours", async ({ context }) => {
  const [a, b] = [await context.newPage(), await context.newPage()];
  await ouvrir(a);
  await ouvrir(b);
  const [ga, gb] = [a.locator("#gel-comptes"), b.locator("#gel-comptes")];
  await gb.click();
  await expect(gb).toHaveText("Confirmer : geler");
  await ga.dblclick(); // un double-clic arme, il ne confirme pas
  await expect(ga).toHaveText("Confirmer : geler");
  await a.waitForTimeout(500);
  const t = Date.now();
  await ga.click();
  await expect(ga).toHaveText("Rétablir");
  await expect(b.locator("#gel-comptes-etat")).not.toHaveText("Ouverts.", { timeout: 1000 });
  expect(Date.now() - t).toBeLessThan(1500);
  await gb.click(); // l'action armée reste « geler » : jamais l'inverse de ce qui est écrit
  await expect(b.locator("#gel-comptes-resultat")).toHaveText("Nouveaux comptes gelés.");
  await expect(gb).toHaveText("Rétablir");
  await expect(gb).toBeFocused();
  await b.goto("about:blank");
  await ga.click();
  await a.waitForTimeout(500);
  await ga.click();
  await expect(a.locator("#gel-comptes-etat")).toHaveText("Ouverts.");
});

test("coupure : chiffres dits figés, puis reprise seule ; le jeton ne part pas pendant la coupure", async ({ page }) => {
  await ouvrir(page);
  let jetons = 0;
  await page.route("**/*", (r) => {
    if (r.request().headers()["authorization"]) jetons++;
    return r.abort();
  });
  await expect(page.locator("#perdu")).toBeVisible();
  await expect(page.locator("#fraicheur")).toHaveText(/^Figé depuis/);
  await expect(page.locator(".serveur:not([aria-disabled=true])")).toHaveCount(0);
  await page.locator("#gel-comptes").click({ force: true });
  await expect(page.locator("#gel-comptes")).toHaveText("Geler");
  expect(jetons).toBeLessThanOrEqual(3); // les lectures déjà lancées
  const avant = jetons;
  await page.waitForTimeout(2500);
  expect(jetons).toBe(avant);
  await page.unroute("**/*");
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
  await expect(page.locator("#perdu")).toBeHidden();
  await expect(page.locator("#gel-comptes")).toHaveAttribute("aria-disabled", "false");
});

test("une coupure se voit à la première lecture ratée ; « Confirmer » n'envoie plus rien", async ({ page }) => {
  await ouvrir(page);
  await page.click("#gel-comptes");
  let actions = 0;
  await page.route("**/api/**", (r) => {
    if (r.request().url().includes("freeze")) actions++;
    return r.abort();
  });
  await expect(page.locator("#perdu")).toBeVisible({ timeout: 1000 });
  await expect(page.locator("#gel-comptes")).toHaveText("Geler");
  await page.locator("#gel-comptes").dispatchEvent("click");
  await page.waitForTimeout(500);
  await page.locator("#gel-comptes").dispatchEvent("click");
  expect(actions).toBe(0);
});

test("« Tout va bien » seulement quand tout est lu et bon", async ({ page }) => {
  const bon = (nom: string) => ({ etat: nom, niveau: "ok" });
  let etat: (e: any) => void = () => {};
  let entretien = 200;
  const sain = (e: any) => {
    e.stockage = { ...e.stockage, disque_libre: 50, disque_total: 100, messages: 10, messages_max: 100 };
    e.alertes.disque_bas = false;
    e.machine = {
      processeur: { utilise: 800, total: 8000, service: 400, service_max: 7000 },
      memoire: { utilise: 100, total: 1000, service: 10, service_max: 100 },
    };
  };
  // Une vraie réponse entière, retouchée : la page n'annonce rien (suite vide).
  await page.route("**/api/state", async (r) => {
    const rep = await r.fetch({ postData: "" });
    const e = await rep.json();
    sain(e);
    etat(e);
    return r.fulfill({ json: e });
  });
  await page.route("**/api/entretien", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    e.fichier = "lu";
    for (const [k, v] of Object.entries({ sauvegarde: "reussie", deploiement: "reussi", systeme: "a_jour", redemarrage: "non", horloge: "oui", service: "a_jour", dependances: "aucune" })) {
      Object.assign(e[k], bon(v));
    }
    return entretien === 200 ? r.fulfill({ json: e }) : r.fulfill({ status: entretien, json: {} });
  });
  await ouvrir(page);
  await page.goto(srv.adminOrigin! + "/#ensemble");
  const verdict = page.locator("#pouls-verdict");
  await expect(verdict).toHaveText("Tout va bien");
  const cas: [string, (e: any) => void, string, string][] = [
    ["comptes illisibles", (e) => (e.comptes = null), "Un point à traiter", "Base illisible"],
    ["historique illisible", (e) => (e.historique = null), "Un point à vérifier", "Historique illisible"],
    ["messages pleins", (e) => (e.stockage.messages = 95), "Un point à traiter", "Messages en attente : 95 %"],
    ["disque illisible", (e) => (e.stockage.disque_total = 0), "Un point à vérifier", "Disque : illisible"],
    ["processeur plein", (e) => (e.machine.processeur.utilise = 7600), "Un point à traiter", "Processeur : 95 %"],
    ["mémoire de Shhgone", (e) => (e.machine.memoire.service = 85), "Un point à surveiller", "Mémoire de Shhgone : 85 %"],
    ["mémoire illisible", (e) => (e.machine.memoire.total = 0), "Un point à vérifier", "Mémoire : illisible"],
  ];
  for (const [nom, f, texte, detail] of cas) {
    etat = f;
    await expect(verdict, nom).toHaveText(texte);
    await expect(page.locator("#feux"), nom).toContainText(detail.replace(" %", "\u00a0%"));
    etat = () => {};
    await expect(verdict, nom).toHaveText("Tout va bien");
  }
  entretien = 500;
  await expect(verdict).toHaveText("Un point à vérifier");
  await expect(page.locator("#feux")).toContainText("Lecture impossible, nouvel essai en cours");
});

test("vue d'ensemble : la machine entière mesurée, les comptes utilisés ou non, aucune place", async ({ page }) => {
  await page.route("**/api/state", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    Object.assign(e.comptes, { comptes: 120, actifs: 90 });
    return r.fulfill({ json: e });
  });
  await ouvrir(page);
  await page.goto(srv.adminOrigin! + "/#ensemble");
  for (const nom of ["Processeur", "Mémoire", "Disque"]) {
    await expect(page.getByRole("meter", { name: nom })).toHaveAttribute("aria-valuetext", /^[\d,]+ sur [\d,]+\u00a0(cœurs?|Go|To)$/, { timeout: 8000 });
  }
  await expect(page.locator(".kpi", { hasText: "Comptes en tout" })).toContainText("120");
  await expect(page.locator(".kpi", { hasText: "Utilisés ce mois" }).first()).toContainText("90");
  await expect(page.locator(".kpi", { hasText: "Pas utilisés ce mois" })).toContainText("30");
  await expect(page.locator("#s-ensemble").getByText(/places/)).toHaveCount(0);
});

test("téléphone : un menu à la place des onglets, fermé par un choix, dehors ou Échap", async ({ page, isMobile }) => {
  await page.route("**/api/entretien", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    e.fichier = "lu";
    e.systeme.niveau = "attention";
    return r.fulfill({ json: e });
  });
  await ouvrir(page);
  const menu = page.locator("#menu"), nav = page.locator("#nav");
  if (!isMobile) {
    await expect(menu).toBeHidden();
    await expect(nav).toBeVisible();
    return;
  }
  await expect(nav).toBeHidden();
  await expect(menu).toContainText("Actions");
  await expect(menu.locator(".compte")).toHaveText("1"); // Entretien à regarder
  const contenu = await page.locator(".contenu").boundingBox();
  await menu.click();
  await expect(nav.getByRole("link")).toHaveCount(8);
  await expect(nav.getByRole("link", { name: "Actions" })).toBeFocused();
  expect(await page.locator(".contenu").boundingBox()).toEqual(contenu);
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  const gel = (await page.locator("#gel-comptes").boundingBox())!;
  const bas = (await nav.boundingBox())!;
  await page.mouse.click(gel.x + 5, bas.y + bas.height + 40);
  await expect(nav).toBeHidden();
  await menu.click();
  await nav.getByRole("link", { name: "Versions" }).click();
  await expect(nav).toBeHidden();
  await expect(menu).toContainText("Versions");
  await expect(page.locator("#t-versions-v")).toBeFocused();
});

test("bannir demande un motif ; un numéro se cherche ; fichiers fermés : la page n'en parle pas", async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator("#carte-gel-fichiers")).toBeHidden();
  await page.goto(srv.adminOrigin! + "/#activite");
  await expect(page.locator("#resume")).toContainText("Comptes créés");
  await expect(page.locator("#s-activite").getByText(/fichier/i)).toHaveCount(0);
  await page.goto(srv.adminOrigin! + "/#moderation");
  await page.fill("#bannir-cible", "personne");
  await page.click("#bannir-bouton");
  await expect(page.locator("#bannir-resultat")).toHaveText("Choisis un motif.");
  await expect(page.locator("#bannir-bouton")).toHaveText("Bannir");
  await page.fill("#ban-id", "B-12");
  await page.press("#ban-id", "Enter");
  await expect(page.locator("#bannis-total")).toContainText("Numéro incomplet");
  await page.click("#ban-tous");
  await expect(page.locator("#bannis-total")).toHaveText("Personne");
});

test("appareil en avance d'une heure : les durées et l'attente entre deux demandes suivent l'heure du serveur", async ({ page }) => {
  await page.addInitScript(() => {
    const vrai = Date.now.bind(Date);
    Date.now = () => vrai() + 3_600_000;
  });
  await page.route("**/api/entretien", async (r) => {
    const rep = await r.fetch({ postData: "" });
    const e = await rep.json();
    e.fichier = "lu";
    e.actions.possibles = true;
    Object.assign(e.actions.sauvegarde, { etat: "reussie", debut: Math.floor(Date.now() / 1000) - 130, en_attente: false });
    return r.fulfill({ response: rep, json: e });
  });
  await ouvrir(page);
  await expect(page.locator("#act-sauvegarde")).toContainText("il y a 2\u00a0min");
  await expect(page.locator("#act-sauvegarde")).toContainText("dans 13\u00a0min");
  await expect(page.locator("#btn-sauvegarde")).toHaveAttribute("aria-disabled", "true");
});

test("version en service : relue après un échec et après une coupure ; inconnue, rien n'est affirmé", async ({ page }) => {
  let lectures = 0;
  let bonne = false;
  await page.route("**/api/versions", async (r) => {
    lectures++;
    if (!bonne) return r.fulfill({ status: 500, json: {} });
    return r.fulfill({ json: { go: "go1.26", revision: "abcdef0123456789", date_commit: 0, modifie: false } });
  });
  await page.route("**/api/entretien", async (r) => {
    const rep = await r.fetch({ postData: "" });
    const e = await rep.json();
    e.fichier = "lu";
    Object.assign(e.deploiement, { etat: "reussi", niveau: "ok", date: 1_790_000_000, version: "1.0.1", commit: "fedcba9876543210" });
    return r.fulfill({ response: rep, json: e });
  });
  await ouvrir(page);
  await expect(page.locator("#ent-deploiement")).toContainText("1.0.1");
  await expect.poll(() => lectures).toBeGreaterThan(1);
  await expect(page.locator("#ent-deploiement")).not.toContainText("pas celle du code en service");
  bonne = true;
  await expect(page.locator("#versions-faits")).toContainText("abcdef0123456789");
  await expect(page.locator("#ent-deploiement")).toContainText("pas celle du code en service");
  const avant = lectures;
  await page.route("**/api/state", (r) => r.abort());
  await expect(page.locator("#perdu")).toBeVisible();
  await page.unroute("**/api/state");
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
  await expect.poll(() => lectures).toBe(avant + 1);
});

test("après une coupure, un autre programme sur ce port n'a jamais le jeton", async ({ page }) => {
  await ouvrir(page);
  await page.route("**/*", (r) => r.abort());
  await expect(page.locator("#perdu")).toBeVisible();
  await page.unroute("**/*");
  let jeton = false;
  await page.route("**/*", (r) => {
    jeton ||= !!r.request().headers()["authorization"];
    return r.fulfill({ body: "autre" });
  });
  await expect(page.locator("#entree-erreur")).toContainText("recharge la page");
  expect(jeton).toBe(false);
});

test("jeton refusé en cours de session, ou « Fermer » : plus aucun chiffre ni aucune demande", async ({ page }) => {
  await ouvrir(page);
  await page.route("**/api/state", (r) => r.fulfill({ status: 404, body: "" }));
  await expect(page.locator("#entree-erreur")).toContainText("Le jeton a été oublié");
  await page.unroute("**/api/state");
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await page.click("#quitter");
  await expect(page.locator("#entree")).toBeVisible();
  expect(await page.locator("#kpis, #resume, #comptes-chiffres, #evolution").allTextContents()).toEqual(["", "", "", ""]);
  let demandes = 0;
  page.on("request", () => demandes++);
  await page.waitForTimeout(1500);
  expect(demandes).toBe(0);
});

test("jeton faux : refusé, dit autrement qu'un serveur injoignable", async ({ page }) => {
  await page.goto(srv.adminOrigin!);
  await page.fill("#jeton", "x".repeat(43));
  await page.click("#entree button");
  await expect(page.locator("#entree-erreur")).toHaveText("Jeton refusé.");
  await page.route("**/*", (r) => r.abort());
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#entree-erreur")).toHaveText(/injoignable/);
});
