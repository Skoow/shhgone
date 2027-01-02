// Modération du tableau de bord (D42-208), vrai serveur : des blocages écrits dans sa base, montrés, puis décidés.
import { createCipheriv, createHash, createHmac, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import { startServer, type TestServer } from "../e2e/server";
import { lancerPanneau, type Panneau } from "./panneau";

const JOUR = 86400, HEURE = 3600;
let srv: TestServer;
let panneau: Panneau;
let db: DatabaseSync;

async function demarrer(env?: Record<string, string>): Promise<void> {
  srv = await startServer({ comptes: { cle: randomBytes(32), admin: true }, env: { SHH_SIGNALEMENTS: "1", ...env } });
  panneau = await lancerPanneau(srv);
  db = new DatabaseSync(join(srv.dataDir, "comptes.db"), { timeout: 5000 });
}
test.beforeEach(() => demarrer());
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  db.close();
  await panneau.fermer();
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
  await page.goto(`${panneau.origine}/#${srv.lienAdmin()}`);
  await expect(page.locator("#tableau")).toBeVisible();
  await page.goto(`${panneau.origine}/#${ancre}`);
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
  await page.goto(`${panneau.origine}/#moderation/decider`);
  const d = page.locator("#gens-decider > li");
  await expect(d).toHaveCount(2);
  await expect(d.filter({ hasText: "Danger pour un enfant" })).toContainText("Aucun blocage");
  await expect(d.first()).toContainText("Nom non public");
  await expect(d.first().getByRole("button", { name: "Lire les textes" })).toBeVisible();
  await page.goto(`${panneau.origine}/#moderation/cours`);
  await expect(page.locator("#gens-cours > li")).toContainText("leo_b");
  await expect(page.locator("#gens-cours > li").getByRole("button")).toHaveText(["Débloquer", "Bannir", "Lire les textes"]);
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
  await page.goto(`${panneau.origine}/#moderation/decider`);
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
  await page.goto(`${panneau.origine}/#moderation/bannis`);
  const numero = (await page.locator("#bannis .code").textContent())!;
  const fiche = page.locator("#bannis > li");
  const chercher = async (texte: string) => {
    await page.goto(`${panneau.origine}/#moderation/nom`);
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
  await expect(page.locator("#gens-cours > li").getByRole("button")).toHaveText(["Débloquer", "Lire les textes"]);
  await page.goto(`${panneau.origine}/#moderation/contestent`);
  await expect(page.locator("#gens-contestent-etat")).toHaveText("Personne ne conteste.");
});

const gcm = (cle: Uint8Array, info: string, iv: Buffer, ad: Uint8Array, clair: Uint8Array) => {
  const c = createCipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", cle, "", info, 32)), iv).setAAD(ad);
  return Buffer.concat([c.update(clair), c.final(), c.getAuthTag()]);
};
/** Un fichier scellé comme par l'app (engine/core/src/fichier.rs). */
function sceller(r: Uint8Array, image: Buffer, palier: number): Buffer {
  const k = randomBytes(32), M = 65536;
  const tete = Buffer.concat([Buffer.from("SHH2\x02"), Buffer.alloc(11), createHmac("sha256", r).update("shhdrop/v2/engagement").digest()]);
  const iv = (n: number, fin: number) => { const b = Buffer.alloc(12); b.writeUInt32BE(n, 7); b[11] = fin; return b; };
  const morceaux = [];
  for (let i = 0; i < palier - 1; i++) {
    const m = Buffer.alloc(M);
    image.subarray(i * M).copy(m);
    morceaux.push(gcm(k, "shhdrop/v2/element", iv(i, 0), Buffer.from("shhdrop/v2/element-ad"), m));
  }
  const json = Buffer.from(JSON.stringify({ v: 2, rights: "enregistrer", items: [{ kind: "file", name: "", mime: "", size: image.length, offset: 0, k: k.toString("base64url") }] }));
  const fin = Buffer.alloc(M);
  json.copy(fin, M - 4 - json.length);
  fin.writeUInt32BE(json.length, M - 4);
  return Buffer.concat([tete, ...morceaux, gcm(r, "shhdrop/v2/contenu", iv(palier - 1, 1), tete, fin)]);
}
const JPEG = Buffer.from("/9j/2wCEAP////////////////////////////////////////////////////////////////////////////////////8B///////////////////////////////////////////////////////////////////////////////////////AAAsIABAAEAEBEQD/xADSAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAAgBAQAAPwB1FFFf/9k=", "base64");

/** Un Moment public à juger, ligne et octets ; fin : heures à partir de maintenant, 0 : supprimé par l'auteur. */
function moment(nom: string, o: { video?: boolean; motif: number; etat?: number; conteste?: number; fin?: number }): { m: Buffer; octets: Buffer } {
  personne({ nom, niveau: 0, motif: 1 });
  const m = randomBytes(16), id = (db.prepare("SELECT id FROM annuaire WHERE canon=?").get(nom) as { id: Uint8Array }).id;
  const cle = generateKeyPairSync("ed25519"), ik = Buffer.from(cle.publicKey.export({ format: "jwk" }).x!, "base64url");
  const octets = sceller(new Uint8Array(hkdfSync("sha256", Buffer.concat([ik, m]), "", "shhgone/v1/moment-cle", 32)), JPEG, 16);
  const empreinte = createHash("sha256").update(octets).digest(), sorte = o.video ? 2 : 1;
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const sig = sign(null, Buffer.concat([Buffer.from("shhgone/v1/moment"), u32(1), ik, m, Buffer.from([sorte]), u32(16), empreinte]), cle.privateKey);
  db.prepare("UPDATE annuaire SET ik=? WHERE id=?").run(ik, id);
  mkdirSync(join(srv.dataDir, "moments"), { recursive: true });
  db.prepare(`INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin, etat, dossier, motif, conteste, decide_jour)
    VALUES(?,?,?,16,1,?,?,?,?,1,?,?,?)`).run(m, id, sorte, empreinte, sig, o.fin === 0 ? 0 : Math.floor(maintenant() / HEURE) + (o.fin ?? 50),
    o.etat ?? 1, o.motif, o.conteste ?? 0, o.etat === 3 ? jour() : 0);
  writeFileSync(join(srv.dataDir, "moments", m.toString("base64url")), octets);
  db.prepare("INSERT INTO signalements_moments(lien, m, motif, compte) VALUES(?,?,?,1)").run(randomBytes(32), m, o.motif);
  return { m, octets };
}

test("textes : la clé est demandée à chaque fois ; photo montrée seulement si on le demande ; plus rien une fois fermé", async ({ page }) => {
  const v = JSON.parse(readFileSync(new URL("../../engine/vectors/texte-scelle-v1.json", import.meta.url), "utf8")) as Record<string, string>;
  personne({ nom: "martin_l", niveau: 1, motif: v.motif as unknown as number, gens: 1 });
  const p = randomBytes(16), photo = Buffer.alloc(v.photo_taille as unknown as number);
  JPEG.copy(photo);
  db.prepare("UPDATE annuaire SET ik=?").run(Buffer.from(v.ik!, "hex"));
  db.prepare("UPDATE signalements SET texte=?, photos=?, nb_photos=1, recues=1").run(Buffer.from(v.signalement!, "hex"), p);
  mkdirSync(join(srv.dataDir, "signalements"), { recursive: true });
  writeFileSync(join(srv.dataDir, "signalements", p.toString("base64url")), sceller(Buffer.from(v.photo_r!, "hex"), photo, 16));
  const graine = Buffer.from(v.graine!, "hex");
  const cle = Buffer.concat([graine, createHash("sha256").update(graine).digest().subarray(0, 4)]).toString("base64url");

  await ouvrir(page, "moderation/cours");
  const d = page.locator("#lecture"), lire = page.getByRole("button", { name: "Lire les textes" });
  await lire.click();
  await page.fill("#lecture-cle", "fausse");
  await page.press("#lecture-cle", "Enter");
  await expect(page.locator("#lecture-etat")).toHaveText("Clé mal recopiée.");
  await page.fill("#lecture-cle", cle);
  await page.press("#lecture-cle", "Enter");
  await expect(d).toContainText("Il me menace.\nTous les soirs, à 20 h.", { useInnerText: true });
  await expect(d).not.toContainText("Écrit pour une autre identité");
  await expect(page.locator("#lecture-cle")).toBeHidden();
  await expect(d.locator("img")).toHaveCount(0);
  await d.getByRole("button", { name: "Montrer la photo" }).click();
  await expect.poll(() => d.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(16);
  const adresse = await d.locator("img").getAttribute("src");
  await page.click("#lecture-fermer");
  await expect(d).toBeHidden();
  expect(await page.locator("#lecture-resultat").textContent()).toBe("");
  await lire.click();
  await expect(page.locator("#lecture-cle")).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.click("#quitter");
  await expect(page.locator("#entree")).toBeVisible();
  expect((await page.request.get(panneau.origine + adresse)).status()).toBe(404);
});

test("Moments signalés : l'image seulement si on la demande, trois décisions", async ({ page }) => {
  db.close();
  await panneau.fermer();
  await srv.dispose();
  await demarrer({ SHH_FICHIERS: "1", SHH_MOMENTS_PUBLICS: "1" });
  const danger = moment("martin_l", { motif: 5 });
  const retire = moment("ines_b", { video: true, motif: 8, etat: 3, conteste: 1 });
  const parti = moment("leo_b", { motif: 5, fin: 0 });
  const photo = moment("nora_k", { motif: 8, etat: 0 });
  await ouvrir(page, "accueil");
  await expect(page.locator("#feux")).toContainText("4 Moments à juger");
  await page.goto(`${panneau.origine}/#moderation/moments`);
  const l = page.locator("#moments-liste > li"), ligne = (nom: string) => l.filter({ hasText: nom });
  await expect(l).toHaveCount(4);
  await expect(page.locator("#moments-liste").locator("img, video, canvas")).toHaveCount(0);
  await expect(ligne("martin_l")).toContainText("Photo masquée · Danger pour un enfant (1)");
  await expect(ligne("ines_b")).toContainText("Vidéo retirée · Photo de moi sans mon accord (1)");
  await expect(ligne("ines_b")).toContainText("Conteste");
  await expect(ligne("leo_b")).toContainText("supprimée par l’auteur");
  await expect(ligne("nora_k")).toContainText("Photo en ligne · Photo de moi sans mon accord (1)");
  await expect(ligne("nora_k")).not.toContainText("si elle est laissée en ligne");
  const d = page.locator("#lecture");
  await ligne("martin_l").getByRole("button", { name: "Ouvrir" }).click();
  await d.getByRole("button", { name: "Montrer la photo" }).click();
  await expect.poll(() => d.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(16);
  await page.click("#lecture-fermer");
  // Le serveur montre autre chose que ce que l'auteur a signé : refusé.
  danger.octets[100]! ^= 1;
  writeFileSync(join(srv.dataDir, "moments", danger.m.toString("base64url")), danger.octets);
  await ligne("martin_l").getByRole("button", { name: "Ouvrir" }).click();
  await expect(page.locator("#lecture-etat")).toContainText("Illisible");
  await page.click("#lecture-fermer");
  const etat = (m: Buffer) => db.prepare("SELECT etat, dossier, conteste FROM moments WHERE m=?").get(m);
  await decider(page, ligne("ines_b"), "Laisser en ligne");
  await expect.poll(() => etat(retire.m)).toMatchObject({ etat: 2, dossier: 0, conteste: 2 });
  await decider(page, ligne("nora_k"), "Laisser en ligne");
  await expect.poll(() => etat(photo.m)).toMatchObject({ etat: 2, dossier: 0 });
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

test("canaux suspendus : en tête, avec la mention ; rendu ou fermé", async ({ page }) => {
  db.close();
  await panneau.fermer();
  await srv.dispose();
  await demarrer({ SHH_CANAUX: "1" });
  const msg = new DatabaseSync(join(srv.dataDir, "messagerie.db"), { timeout: 5000 });
  const canal = (membres: number, motifs: number[], age: number): Buffer => {
    const b = randomBytes(16);
    msg.prepare("INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque, groupe, canal) VALUES(?,?,?,?,0,0,0,1,1)").run(b, randomBytes(32), jour() / JOUR, jour() / JOUR);
    msg.prepare("INSERT INTO canaux(boite, n, v, avis, suspendu) VALUES(?,1,1,zeroblob(4096),1)").run(b);
    for (let i = 0; i < membres; i++) msg.prepare("INSERT INTO lecteurs(boite, l, curseur, administre) VALUES(?,?,0,?)").run(b, randomBytes(32), i ? 0 : 1);
    for (const m of motifs) msg.prepare("INSERT INTO signales_canal(publication, boite, jour, motif, texte) VALUES(?,?,?,?,zeroblob(16384))").run(randomBytes(32), b, jour(age) / JOUR, m);
    return b;
  };
  const grand = canal(120, [1, 1, 2], 2), petit = canal(1, [5], 0);
  personne({ nom: "martin_l", niveau: 2, motif: 1, etat: 1 });
  await ouvrir(page, "accueil");
  await expect(page.locator("#feux")).toContainText("2 canaux suspendus");
  await page.goto(`${panneau.origine}/#moderation`);
  await expect(page.locator("#lignes-moderation a").first()).toContainText("Canaux suspendus");
  await page.goto(`${panneau.origine}/#moderation/canaux`);
  const l = page.locator("#canaux-liste > li");
  await expect(l).toHaveCount(2);
  await expect(l.first()).toContainText("Canal de 120 membres");
  await expect(l.first()).toContainText("Auteur introuvable");
  await expect(l.first()).toContainText("(2)");
  if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, `canaux-${test.info().project.name}.png`) });
  await l.first().getByRole("button", { name: "Lire les textes" }).click();
  await page.fill("#lecture-cle", Buffer.concat([Buffer.alloc(32), createHash("sha256").update(Buffer.alloc(32)).digest().subarray(0, 4)]).toString("base64url"));
  await page.press("#lecture-cle", "Enter");
  await expect(page.locator("#lecture-resultat .texte-lu")).toHaveCount(3);
  await page.click("#lecture-fermer");
  const etat = (b: Buffer) => msg.prepare("SELECT (SELECT suspendu FROM canaux WHERE boite=?1) s, (SELECT fermee FROM boites WHERE boite=?1) f").get(b);
  await decider(page, l.first(), "Laisser publier");
  await expect.poll(() => etat(grand)).toMatchObject({ s: 0, f: 0 });
  await decider(page, l.filter({ hasText: "Canal de 1 membre" }), "Fermer");
  await expect.poll(() => etat(petit)).toMatchObject({ s: null, f: 1 });
  await expect(page.locator("#feux")).not.toContainText("suspendu");
  msg.close();
});
