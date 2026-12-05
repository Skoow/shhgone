// Accès offert sur l'appareil d'une page, pour les tests contre le vrai serveur (SHH_PAIEMENT=1).
// D42-52 : aucun prestataire, donc aucune vente ; le seul pass possible est un accès offert par
// l'exploitant. Le pass P est tiré ici, inscrit directement dans paiements.db du serveur de test
// comme le fait le tableau de bord (une ligne `passes` Pro marquée « offert », empreinte Q
// seulement), puis la page ouvre le lien d'accès offert (/pricing/gift#P) : le site lit l'état au
// vrai serveur et range le pass sur l'appareil. Ensuite tout est réel : clés des jetons, émission
// en aveugle par le serveur, dépense d'un jeton anonyme.
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

const JOUR = 86_400;

/** Jour du service : le jour civil de Paris, en secondes à minuit UTC de cette date (paris.Etiquette).
 *  OFFRES-20 (campagne d'essais du 6 décembre) : le jour UTC inscrivait, entre 23 h et minuit à
 *  Paris, un pass commencé la veille. */
function jourParis(ms = Date.now()): number {
  const j = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return Date.parse(j + "T00:00:00Z") / 1000;
}

/** `n` mois plus tard, de date à date (le 31 : dernier jour des mois plus courts), comme ajouterMois. */
function moisPlusTard(jour: number, n: number): number {
  const d = new Date(jour * 1000);
  const m = d.getUTCMonth() + n;
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), m + 1, 0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(), m, Math.min(d.getUTCDate(), dernier)) / 1000;
}

/** Empreinte Q = SHA-256(« shhdrop/v2/pass » ‖ 0x00 ‖ P) (server/internal/paiement/pass.go). */
function empreinte(pass: Buffer): Buffer {
  return createHash("sha256").update("shhdrop/v2/pass").update(Buffer.from([0])).update(pass).digest();
}

/** Inscrit le pass P accès offert Pro pour `jours` jours dans paiements.db (comme paiement.Offrir) ;
 *  remise à neuf des Go un mois après, de date à date (ou à la fin, si elle vient avant). */
async function inscrireOffert(dataDir: string, p: Buffer, jetons: number, jours: number): Promise<void> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(dataDir, "paiements.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const auj = jourParis();
    const fin = auj + jours * JOUR;
    db.prepare("INSERT INTO passes(q, offre, debut_jour, fin_jour, jetons, recharge_jour, revoque, offert) VALUES(?,?,?,?,?,?,0,1)").run(
      empreinte(p),
      2,
      auj,
      fin,
      jetons, // jetons restants (Pro : 30 720 jetons de 10 Mo = 300 Go par mois, offres.go, D42-97)
      Math.min(moisPlusTard(auj, 1), fin),
    );
  } finally {
    db.close();
  }
}

/**
 * Range sur l'appareil de `page` un accès offert Pro (30 jours), par le lien d'accès offert.
 * `shh` : le serveur de test (paiement activé, sans prestataire). `jetons` : jetons de 10 Mo
 * restants ce mois-ci (10 240 = 100 Go ; 30 720 = 300 Go, tout le mois de Pro).
 */
export async function passOffert(page: Page, shh: { origin: string; server: { dataDir: string } }, jetons = 30720, jours = 30): Promise<void> {
  const p = randomBytes(32);
  await inscrireOffert(shh.server.dataDir, p, jetons, jours);
  await page.goto(shh.origin + "/pricing/gift#" + p.toString("base64url"));
  await expect(page.locator('[data-gift="ok"]')).toBeVisible({ timeout: 30_000 });
}
