// Tableau de bord d'administration en direct (vrai serveur) : deux onglets, coupure et reprise, navigation, jeton
// oublié quand la session se ferme. Les nombres eux-mêmes : server/cmd/shhdrop/stats_test.go.
import { createHash, randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { startServer, type TestServer } from "../e2e/server";

const JETON = randomBytes(32).toString("base64url");
let srv: TestServer;

test.beforeAll(async () => {
  srv = await startServer({ comptes: { cle: randomBytes(32), admin: JETON } });
});
test.afterAll(() => srv.dispose());
test.describe.configure({ mode: "serial" });

// Changer de page sans recharger ; la session reste ouverte.
const aller = (page: Page, ancre: string) => page.goto(`${srv.adminOrigin}/#${ancre}`);
const etatPause = (page: Page) => page.locator("#p-commandes-comptes .tete .sous");

async function ouvrir(page: Page): Promise<void> {
  await page.goto(srv.adminOrigin! + "/#commandes/comptes");
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#tableau")).toBeVisible();
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
}

// L'état relu en boucle peut être en route quand l'essai finit.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test("deux onglets : une pause se voit dans l'autre en moins d'une seconde, sans changer une confirmation en cours", async ({ context }) => {
  const [a, b] = [await context.newPage(), await context.newPage()];
  await ouvrir(a);
  await ouvrir(b);
  const [ga, gb] = [a.locator("#pause-comptes"), b.locator("#pause-comptes")];
  await gb.click();
  await expect(gb).toHaveText("Confirmer : mettre en pause");
  await ga.dblclick(); // un double-clic arme, il ne confirme pas
  await expect(ga).toHaveText("Confirmer : mettre en pause");
  await a.waitForTimeout(500);
  const t = Date.now();
  await ga.click();
  await expect(ga).toHaveText("Reprendre");
  await expect(etatPause(b)).toHaveText("En pause", { timeout: 1000 });
  expect(Date.now() - t).toBeLessThan(1500);
  await gb.click(); // l'action armée reste « mettre en pause » : jamais l'inverse de ce qui est écrit
  await expect(b.locator("#pause-comptes-resultat")).toHaveText("En pause.");
  await expect(gb).toHaveText("Reprendre");
  await expect(gb).toBeFocused();
  await b.goto("about:blank");
  await ga.click();
  await a.waitForTimeout(500);
  await ga.click();
  await expect(etatPause(a)).toHaveText("Ouverts");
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
  await page.locator("#pause-comptes").click({ force: true });
  await expect(page.locator("#pause-comptes")).toHaveText("Mettre en pause");
  expect(jetons).toBeLessThanOrEqual(3); // les lectures déjà lancées
  const avant = jetons;
  await page.waitForTimeout(2500);
  expect(jetons).toBe(avant);
  await page.unroute("**/*");
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
  await expect(page.locator("#perdu")).toBeHidden();
  await expect(page.locator("#pause-comptes")).toHaveAttribute("aria-disabled", "false");
});

test("une coupure se voit à la première lecture ratée ; « Confirmer » n'envoie plus rien", async ({ page }) => {
  await ouvrir(page);
  await page.click("#pause-comptes");
  let actions = 0;
  await page.route("**/api/**", (r) => {
    if (r.request().url().includes("/api/pause")) actions++;
    return r.abort();
  });
  await expect(page.locator("#perdu")).toBeVisible({ timeout: 1000 });
  await expect(page.locator("#pause-comptes")).toHaveText("Mettre en pause");
  await page.locator("#pause-comptes").dispatchEvent("click");
  await page.waitForTimeout(500);
  await page.locator("#pause-comptes").dispatchEvent("click");
  expect(actions).toBe(0);
});

test("pauses, message à tous et version minimale : dits par le serveur à l'app, puis retirés", async ({ page }) => {
  await ouvrir(page);
  const etat = async () => (await (await fetch(srv.origin + "/api/status")).json()) as Record<string, unknown>;
  const confirmer = async (id: string) => {
    // Une lecture ratée désarme le bouton : on l'arme de nouveau.
    await expect(async () => {
      await page.click(id);
      await expect(page.locator(id)).toContainText("Confirmer", { timeout: 500 });
    }).toPass();
    await page.waitForTimeout(450);
    await page.click(id);
  };
  for (const f of ["messages", "appels", "position", "contacts"]) {
    await aller(page, "commandes/" + f);
    await confirmer("#pause-" + f);
    await expect(page.locator(`#pause-${f}-resultat`)).toHaveText("En pause.");
    expect((await etat()).pauses).toEqual([f]);
    await expect(page.locator(`#pause-${f}`)).toHaveText("Reprendre");
    await confirmer("#pause-" + f);
    await expect(page.locator(`#pause-${f}-resultat`)).toHaveText("C’est reparti.");
    expect((await etat()).pauses).toBeUndefined();
  }
  for (const [q, champ, faux, texte] of [["message", "message", "", "Coupure prévue à 22 h."], ["version", "version_min", "1.4", "1.4.0"]]) {
    await aller(page, "commandes/" + q);
    await expect(page.locator(`#${q}-retirer`)).toBeHidden();
    await page.fill(`#${q}-texte`, faux);
    await page.click(`#${q}-poser`);
    await expect(page.locator(`#${q}-poser`)).not.toContainText("Confirmer");
    await page.fill(`#${q}-texte`, texte);
    await confirmer(`#${q}-poser`);
    await expect(page.locator(`#p-commandes-${q} .tete .sous`)).toContainText(texte);
    await expect.poll(async () => (await etat())[champ]).toBe(texte);
    await confirmer(`#${q}-retirer`);
    await expect(page.locator(`#${q}-resultat`)).toHaveText("Retiré.");
    await expect.poll(async () => (await etat())[champ]).toBeUndefined();
  }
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
  await aller(page, "accueil");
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
  // Le point mène à sa page, qui dit quoi faire.
  etat = (e) => (e.machine.processeur.utilise = 7600);
  await page.locator("#feux a").click();
  await expect(page.locator("#t-sante-machine")).toBeFocused();
  await expect(page.locator("#p-sante-machine .faire")).toContainText("il faut une machine plus forte");
  etat = () => {};
  await expect(page.locator("#p-sante-machine .faire")).toBeHidden();
  await aller(page, "accueil");
  entretien = 500;
  await expect(verdict).toHaveText("Un point à vérifier");
  await expect(page.locator("#feux")).toContainText("Lecture impossible, nouvel essai en cours");
});

test("accueil et santé : la machine entière mesurée, les comptes utilisés ou non, aucune place", async ({ page }) => {
  await page.route("**/api/state", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    Object.assign(e.comptes, { comptes: 120, actifs: 90 });
    return r.fulfill({ json: e });
  });
  await ouvrir(page);
  await aller(page, "sante/machine");
  for (const nom of ["Processeur", "Mémoire", "Disque"]) {
    await expect(page.getByRole("meter", { name: nom })).toHaveAttribute("aria-valuetext", /^[\d,]+ sur [\d,]+\u00a0(cœurs?|Go|To)$/, { timeout: 8000 });
  }
  await aller(page, "accueil");
  await expect(page.locator(".kpi", { hasText: "Comptes en tout" })).toContainText("120");
  await expect(page.locator(".kpi", { hasText: "Utilisés ce mois" }).first()).toContainText("90");
  await expect(page.locator(".kpi", { hasText: "Pas utilisés ce mois" })).toContainText("30");
  await expect(page.locator("#s-accueil").getByText(/places/)).toHaveCount(0);
});

test("téléphone : cinq onglets en bas, la page glisse sur la liste ; ordinateur : liste et page côte à côte", async ({ page, isMobile }) => {
  await page.route("**/api/entretien", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    e.fichier = "lu";
    e.systeme.niveau = "attention";
    return r.fulfill({ json: e });
  });
  await ouvrir(page);
  const nav = page.locator("#nav");
  await expect(nav.getByRole("link")).toHaveCount(5);
  await nav.getByRole("link", { name: "Santé" }).click();
  await expect(nav.locator("[aria-current=page]")).toContainText("Santé");
  await expect(nav.locator("[aria-current=page] .compte")).toBeVisible();
  const liste = page.locator("#lignes-sante"), fiche = page.locator("#t-sante-systeme");
  await liste.getByRole("link", { name: "Mises à jour du système" }).click();
  await expect(fiche).toBeFocused();
  await expect(fiche).toBeInViewport();
  const retour = page.locator("#p-sante-systeme .retour");
  if (!isMobile) {
    await expect(liste).toBeInViewport();
    await expect(retour).toBeHidden();
    return;
  }
  const [ecran, barre] = [page.viewportSize()!, (await nav.boundingBox())!];
  expect(barre.y + barre.height).toBeCloseTo(ecran.height, 0);
  await retour.click();
  await expect(fiche).toBeHidden();
  await expect(liste).toBeInViewport();
});

test("restaurer : l'empreinte vient du fichier choisi ; la commande attend l'envoi et la fermeture", async ({ page }) => {
  let ferme = false, envois = 0;
  await page.route("**/api/state", async (r) => {
    const e = await (await r.fetch({ postData: "" })).json();
    e.sante.ferme = ferme;
    return r.fulfill({ json: e });
  });
  // Un serveur qui aurait reçu autre chose ; ensuite, le vrai.
  await page.route("**/api/restauration", (r) => {
    envois++;
    return r.fulfill({ json: { empreinte: "0".repeat(64) } });
  });
  await ouvrir(page);
  await aller(page, "commandes/restaurer");
  const envoyer = (buffer: Buffer) => page.setInputFiles("#recue-fichier", { name: "comptes.db.age", mimeType: "application/octet-stream", buffer });
  const etat = page.locator("#recue-etat"), copier = page.locator("#recue-copier"), commande = page.locator("#recue-commande");
  await envoyer(Buffer.from("SQLite format 3"));
  await expect(etat).toContainText("Rien n’est parti");
  expect(envois).toBe(0);
  const copie = Buffer.concat([Buffer.from("age-encryption.org/v1\n"), randomBytes(4096)]);
  await envoyer(copie);
  await expect(etat).toContainText("abîmé");
  await expect(commande).toHaveText(/recue …$/);
  await page.unroute("**/api/restauration");
  await envoyer(copie);
  await expect(etat).toContainText("comptes.db.age est arrivée");
  await expect(commande).toHaveText("sudo /opt/shhdrop/deploy/restaurer.sh recue " + createHash("sha256").update(copie).digest("hex"));
  await expect(copier).toBeDisabled();
  ferme = true;
  await expect(copier).toBeEnabled();
});

test("bannir demande un motif ; un numéro se cherche ; fichiers fermés : la page n'en parle pas", async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator("#lignes-commandes")).not.toContainText(/fichier/i);
  await aller(page, "activite/semaine");
  await expect(page.locator("#resume")).toContainText("Comptes créés");
  await expect(page.locator("#s-activite").getByText(/fichier/i)).toHaveCount(0);
  await aller(page, "moderation/bannir");
  await page.fill("#bannir-cible", "personne");
  await page.click("#bannir-bouton");
  await expect(page.locator("#bannir-resultat")).toHaveText("Choisis un motif.");
  await expect(page.locator("#bannir-bouton")).toHaveText("Bannir");
  await aller(page, "moderation/bannis");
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
  await aller(page, "commandes/sauvegarder");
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
  await expect(page.locator("#entree-erreur")).toContainText("la page est à recharger");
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
