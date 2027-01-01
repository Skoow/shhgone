// Modération du tableau de bord (D42-208), vrai serveur : des blocages écrits dans sa base, montrés, puis décidés.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import { startServer, type TestServer } from "../e2e/server";

const JETON = randomBytes(32).toString("base64url");
const JOUR = 86400, HEURE = 3600;
let srv: TestServer;
let db: DatabaseSync;

async function demarrer(env?: Record<string, string>): Promise<void> {
  srv = await startServer({ comptes: { cle: randomBytes(32), admin: JETON }, env: { SHH_SIGNALEMENTS: "1", ...env } });
  db = new DatabaseSync(join(srv.dataDir, "comptes.db"), { timeout: 5000 });
}
test.beforeEach(() => demarrer());
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  db.close();
  await srv.dispose();
});

const maintenant = () => Math.floor(Date.now() / 1000);
const jour = (il_y_a = 0) => (Math.floor(maintenant() / JOUR) - il_y_a) * JOUR;

type Ligne = { nom: string; compte?: boolean; niveau: number; motif: number; etat?: number; conteste?: number; gens?: number; avant?: [number, number, number][] };
let n = 0;
/** Une personne signalée : nom vide, aucune entrée publique. */
function personne(l: Ligne): number {
  const h = randomBytes(16), alea = (k: number) => randomBytes(k);
  if (l.compte !== false) {
    db.prepare(`INSERT INTO comptes(h, p_exact, v_r, env_r, blob_profil, gen_profil, blob_prive, gen_prive, cree_jour, vu_mois)
      VALUES(?,?,?,zeroblob(60),zeroblob(4141),1,zeroblob(4141),1,?,?)`).run(h, alea(32), alea(32), jour(90), Date.UTC(2026, 11, 1) / 1000);
  }
  if (l.nom) {
    db.prepare(`INSERT INTO annuaire(id, h, p_exact, jetable, fin_jour, cle_recherche, ik, cle_demandes, cert_cle, boite, jour_cle, pseudo_affiche, canon)
      VALUES(?,?,?,?,?,?,?,zeroblob(1216),zeroblob(64),?,?,?,?)`).run(h, l.compte === false ? null : h, l.compte === false ? alea(32) : null,
      l.compte === false ? 0 : null, l.compte === false ? jour(-400) : null, alea(32), alea(32), alea(16), jour(), l.nom, l.nom);
  }
  const poser = db.prepare("INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat, conteste) VALUES(?,?,?,?,?,?,?,?,?)");
  let rang = 0;
  for (const [niveau, motif, age] of l.avant ?? []) poser.run(++n, h, ++rang, niveau, motif, jour(age), jour(age) + 2 * JOUR, 0, 0);
  const fin = l.niveau ? Math.ceil((maintenant() + 30 * HEURE) / HEURE) * HEURE : 0;
  poser.run(++n, h, ++rang, l.niveau, l.motif, jour(), fin, l.etat ?? 0, l.conteste ?? 0);
  const ici = n;
  for (let i = 0; i < (l.gens ?? 5); i++) {
    db.prepare("INSERT INTO signalements(lien, id, jour, motif, auteur, blocage, texte) VALUES(?,?,?,?,?,?,zeroblob(16384))")
      .run(alea(32), h, jour(1), l.motif, alea(32), l.niveau ? ici : null);
  }
  return ici;
}
const ligneDe = (id: number) => db.prepare("SELECT niveau, etat, conteste FROM blocages WHERE n=?").get(id) as { niveau: number; etat: number; conteste: number };

async function ouvrir(page: Page, ancre: string): Promise<void> {
  await page.goto(`${srv.adminOrigin}/#${ancre}`);
  await page.fill("#jeton", JETON);
  await page.click("#entree button");
  await expect(page.locator("#fraicheur")).toHaveText("En direct");
}
/** Deux appuis : armer, puis confirmer. */
async function decider(page: Page, ligne: ReturnType<Page["locator"]>, bouton: string): Promise<void> {
  const b = ligne.getByRole("button", { name: bouton, exact: true });
  await b.click();
  await page.waitForTimeout(450);
  await ligne.locator(".arme").click();
}

test("contestent, à décider, en cours : chacun sa page, comptés dans « À faire » et sur la rubrique", async ({ page }) => {
  personne({ nom: "martin_l", niveau: 2, motif: 1, conteste: 1, avant: [[1, 2, 45]] });
  personne({ nom: "", niveau: 4, motif: 4, etat: 1, avant: [[3, 1, 20], [2, 1, 30], [1, 1, 40]] });
  personne({ nom: "", niveau: 0, motif: 5, etat: 1, gens: 1 });
  personne({ nom: "leo_b", niveau: 1, motif: 2 });
  await ouvrir(page, "accueil");
  await expect(page.locator("#feux")).toContainText("1 personne conteste son blocage");
  await expect(page.locator("#feux")).toContainText("2 personnes à juger");
  await expect(page.locator("#nav a", { hasText: "Modération" }).locator(".compte")).toHaveText("3");
  await page.locator("#feux a", { hasText: "conteste" }).click();
  const c = page.locator("#gens-contestent > li");
  await expect(c).toHaveCount(1);
  await expect(c).toContainText("martin_l");
  await expect(c).toContainText("Harcèlement ou menaces");
  await expect(c).toContainText("5 personnes");
  await expect(c.locator(".echelle [aria-current]")).toHaveText("3 jours");
  await expect(c).toContainText("Arnaque, 24 heures");
  await page.goto(`${srv.adminOrigin}/#moderation/decider`);
  const d = page.locator("#gens-decider > li");
  await expect(d).toHaveCount(2);
  await expect(d.filter({ hasText: "Danger pour un enfant" })).toContainText("Aucun blocage");
  await expect(d.first()).toContainText("Nom non public");
  const [fichier] = await Promise.all([page.waitForEvent("download"), d.first().getByRole("button", { name: "Télécharger les textes" }).click()]);
  expect(fichier.suggestedFilename()).toMatch(/^signalements-\d+\.json$/);
  const lu = JSON.parse(readFileSync(await fichier.path(), "utf8"));
  expect(lu).toMatchObject({ version: 1, nom: "", restent: 0 });
  expect(lu.textes).toHaveLength(1);
  expect(Buffer.from(lu.textes[0].scelle, "base64")).toHaveLength(16384);
  await page.goto(`${srv.adminOrigin}/#moderation/cours`);
  await expect(page.locator("#gens-cours > li")).toContainText("leo_b");
  await expect(page.locator("#gens-cours > li").getByRole("button")).toHaveText(["Débloquer", "Bannir", "Télécharger les textes"]);
});

test("lever, garder, bannir : deux appuis, puis la décision est dans la base", async ({ page }) => {
  const leve = personne({ nom: "martin_l", niveau: 2, motif: 1, conteste: 1 });
  const garde = personne({ nom: "ines_b", niveau: 1, motif: 2, conteste: 1 });
  const alerte = personne({ nom: "", niveau: 0, motif: 5, etat: 1, gens: 1 });
  const banni = personne({ nom: "", niveau: 4, motif: 4, etat: 1 });
  await ouvrir(page, "moderation/contestent");
  const ligne = (texte: string) => page.locator(".gens > li", { hasText: texte });
  await ligne("martin_l").getByRole("button", { name: "Débloquer" }).dblclick();
  await expect(ligne("martin_l").locator(".arme")).toBeVisible();
  expect(ligneDe(leve).etat).toBe(0);
  await page.waitForTimeout(450);
  await ligne("martin_l").locator(".arme").click();
  await expect(ligne("martin_l")).toContainText("Débloqué");
  expect(ligneDe(leve)).toMatchObject({ etat: 2, conteste: 2 });
  await decider(page, ligne("ines_b"), "Maintenir");
  await expect(ligne("ines_b")).toContainText("Blocage maintenu");
  expect(ligneDe(garde)).toMatchObject({ etat: 3, conteste: 2 });
  await page.goto(`${srv.adminOrigin}/#moderation/decider`);
  await decider(page, ligne("Danger pour un enfant"), "Bloquer");
  await expect.poll(() => ligneDe(alerte)).toMatchObject({ niveau: 1, etat: 3 });
  await decider(page, ligne("Contenu sexuel non voulu"), "Bannir");
  await expect.poll(() => ligneDe(banni).etat).toBe(4);
  expect(db.prepare("SELECT motif FROM bannis").all()).toEqual([{ motif: 3 }]);
});

test("chercher un nom exact ; un nom inconnu ou mal écrit le dit", async ({ page }) => {
  personne({ nom: "leo_b", niveau: 1, motif: 2 });
  await ouvrir(page, "moderation/nom");
  const chercher = async (nom: string) => { await page.fill("#chercher-nom", nom); await page.press("#chercher-nom", "Enter"); };
  // L'empreinte du nom est à clé : ce compte écrit à la main n'a pas la bonne, le vrai cas est TestPersonnes.
  await chercher("leo_b");
  await expect(page.locator("#gens-nom-etat")).toContainText("Aucun signalement en attente");
  await chercher("é");
  await expect(page.locator("#gens-nom-etat")).toHaveText("Ce n’est pas un nom de compte.");
});

test("un numéro « B-… » collé, sans préfixe, en minuscules ou avec des espaces ouvre la fiche du compte banni", async ({ page }) => {
  const banni = personne({ nom: "", niveau: 2, motif: 4, etat: 1, avant: [[1, 2, 45]] });
  await ouvrir(page, "moderation/decider");
  await decider(page, page.locator("#gens-decider > li"), "Bannir");
  await expect.poll(() => ligneDe(banni).etat).toBe(4);
  await page.goto(`${srv.adminOrigin}/#moderation/bannis`);
  const numero = (await page.locator("#bannis .code").textContent())!;
  const fiche = page.locator("#bannis > li");
  const chercher = async (texte: string) => {
    await page.goto(`${srv.adminOrigin}/#moderation/nom`);
    await page.fill("#chercher-nom", texte);
    await page.press("#chercher-nom", "Enter");
  };
  for (const texte of [numero, ` ${numero.toLowerCase()} `, numero.slice(2), numero.replaceAll("-", " ")]) {
    await chercher(texte);
    await expect(page).toHaveURL(/#moderation\/bannis$/);
    await expect(fiche).toHaveCount(1);
    await expect(fiche).toContainText(numero);
    await expect(fiche).toContainText("Signalé par 5 personnes : Contenu sexuel non voulu (5)");
    await expect(fiche).toContainText("Arnaque, 24 heures");
    await expect(fiche.getByRole("button", { name: "Débloquer" })).toBeVisible();
  }
  await chercher("B-0000-0000-00000");
  await expect(page.locator("#bannis-total")).toHaveText("Aucun bannissement avec ce numéro.");
  // Un nom de 13 signes reste un nom.
  await chercher("martin_482100");
  await expect(page.locator("#gens-nom-etat")).toContainText("Aucun signalement en attente");
  await chercher("martin4821000");
  await expect(page.locator("#gens-nom-etat")).toContainText("Aucun signalement en attente");
});

test("identité ajoutée : aucun bouton « Bannir » ; rien en attente : les pages le disent", async ({ page }) => {
  personne({ nom: "velo", compte: false, niveau: 1, motif: 6 });
  await ouvrir(page, "moderation/cours");
  await expect(page.locator("#gens-cours > li").getByRole("button")).toHaveText(["Débloquer", "Télécharger les textes"]);
  await page.goto(`${srv.adminOrigin}/#moderation/contestent`);
  await expect(page.locator("#gens-contestent-etat")).toHaveText("Personne ne conteste.");
});

/** Un Moment public à juger, ligne et octets ; fin : heures à partir de maintenant, 0 : supprimé par l'auteur. */
function moment(nom: string, o: { video?: boolean; motif: number; etat?: number; conteste?: number; fin?: number }): { m: Buffer; octets: Buffer } {
  personne({ nom, niveau: 0, motif: 1 });
  const m = randomBytes(16), octets = randomBytes(48 + 65552), id = (db.prepare("SELECT id FROM annuaire WHERE canon=?").get(nom) as { id: Uint8Array }).id;
  mkdirSync(join(srv.dataDir, "moments"), { recursive: true });
  db.prepare(`INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin, etat, dossier, motif, conteste, decide_jour)
    VALUES(?,?,?,1,1,zeroblob(32),zeroblob(64),?,?,1,?,?,?)`).run(m, id, o.video ? 2 : 1, o.fin === 0 ? 0 : Math.floor(maintenant() / HEURE) + (o.fin ?? 50),
    o.etat ?? 1, o.motif, o.conteste ?? 0, o.etat === 3 ? jour() : 0);
  writeFileSync(join(srv.dataDir, "moments", m.toString("base64url")), octets);
  db.prepare("INSERT INTO signalements_moments(lien, m, motif, compte) VALUES(?,?,?,1)").run(randomBytes(32), m, o.motif);
  return { m, octets };
}

test("Moments signalés : jamais l'image, trois décisions, un fichier encore chiffré", async ({ page }) => {
  db.close();
  await srv.dispose();
  await demarrer({ SHH_MOMENTS_PUBLICS: "1" });
  const danger = moment("martin_l", { motif: 5 });
  const retire = moment("ines_b", { video: true, motif: 1, etat: 3, conteste: 1 });
  const parti = moment("leo_b", { motif: 5, fin: 0 });
  await ouvrir(page, "accueil");
  await expect(page.locator("#feux")).toContainText("3 Moments à juger");
  await page.goto(`${srv.adminOrigin}/#moderation/moments`);
  const l = page.locator("#moments-liste > li"), ligne = (nom: string) => l.filter({ hasText: nom });
  await expect(l).toHaveCount(3);
  await expect(page.locator("#moments-liste").locator("img, video, canvas")).toHaveCount(0);
  await expect(ligne("martin_l")).toContainText("Photo masquée · Danger pour un enfant (1)");
  await expect(ligne("ines_b")).toContainText("Vidéo retirée · Harcèlement ou menaces (1)");
  await expect(ligne("ines_b")).toContainText("Conteste");
  await expect(ligne("leo_b")).toContainText("supprimée par l’auteur");
  const [fichier] = await Promise.all([page.waitForEvent("download"), ligne("martin_l").getByRole("button", { name: "Télécharger" }).click()]);
  expect(fichier.suggestedFilename()).toBe(`moment-${danger.m.toString("base64url")}.bin`);
  const lu = readFileSync(await fichier.path());
  expect(lu.subarray(0, 17).toString()).toBe("shhgone/v1/moment");
  expect(lu.subarray(-danger.octets.length).equals(danger.octets)).toBe(true);
  const etat = (m: Buffer) => db.prepare("SELECT etat, dossier, conteste FROM moments WHERE m=?").get(m);
  await decider(page, ligne("ines_b"), "Laisser en ligne");
  await expect.poll(() => etat(retire.m)).toMatchObject({ etat: 2, dossier: 0, conteste: 2 });
  await decider(page, ligne("martin_l"), "Retirer et bloquer");
  await expect(ligne("martin_l")).toContainText("Moment retiré, auteur bloqué");
  expect(etat(danger.m)).toMatchObject({ etat: 3, dossier: 0 });
  expect(db.prepare("SELECT niveau, motif FROM blocages WHERE etat=3").all()).toEqual([{ niveau: 1, motif: 5 }]);
  await decider(page, ligne("leo_b"), "Classer");
  await expect.poll(() => etat(parti.m)).toBeUndefined();
});

test("Moments fermés : aucune page", async ({ page }) => {
  await ouvrir(page, "moderation");
  await expect(page.locator("#lignes-moderation")).toContainText("En cours");
  await expect(page.locator("#lignes-moderation")).not.toContainText("Moments");
});
