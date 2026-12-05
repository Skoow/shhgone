// Portefeuille de jetons anonymes de cet appareil (conception du paiement §7, §11) : une formule
// payante est disponible quand un pass payé (état « payee » chez le serveur) est gardé ici ; un
// partage payant dépense un jeton, obtenu en aveugle (moteur Rust, Privacy Pass) : le serveur
// signe sans voir le jeton, puis l'accepte sans savoir de quel pass il vient.
//
// Règles :
// - jetons demandés par petits lots (JETONS_PAR_LOT) et gardés chiffrés à côté du pass (pass.ts) ;
//   un jeton n'est valable que le jour de sa clé et le lendemain (S9) : les plus vieux sont jetés ;
// - S16 (heure d'émission) : un lot est demandé EN AVANCE, à une heure tirée au hasard
//   (planifierReapprovisionnement, appelé après chaque dépense : la réserve est refaite pour le
//   partage suivant), et un partage dépense d'abord un jeton « mûr », obtenu au moins MUR_MS
//   avant. Écart résiduel, assumé (attendre ferait attendre la personne) : réserve vide au moment
//   d'un partage (premier partage payant, ou après deux jours sans, ou réserve vidée avant l'heure
//   tirée) → lot demandé tout de suite, émission et dépense à quelques secondes d'écart. Pas de
//   réapprovisionnement au simple chargement de la page : un jeton vit deux jours au plus et
//   chaque jeton jeté est autant de Go perdus (10 Mio par jeton, D42-97) ;
// - l'état secret de chaque demande (nonce, facteur d'aveuglement) ne quitte jamais cette
//   fonction et est mis à zéro ;
// - aucun réseau ici (source-rules.test.ts) : tout passe par api.ts.
// Apps (D42-20) : rien de propre au navigateur. Mêmes routes et format de jeton ; l'heure
// d'obtention est locale (jamais envoyée) ; la minuterie devient celle de l'app (au premier plan).
import { b64u } from "../engine/pure";
import { jetonFinaliser, jetonPreparer } from "./moteur";
import { emettre, lireCles, lireEtat, netParDefaut, type CleJetons, type Net, type OffrePayante } from "./api";
import { jetonsRestantsLocal } from "./disponibles";
import { dateParis, veilleParis } from "../jour-paris";
import {
  garder,
  garderCleVue,
  garderEtat,
  garderJeton,
  lireClesVues,
  lireEtatGarde,
  lireJetons,
  lirePasses,
  nouvelId,
  oublierEtat,
  retirerCleVue,
  retirerJeton,
  type CleVue,
  type EtatGarde,
} from "./pass";

/** Jetons demandés par requête de réapprovisionnement (au plus JETONS_MAX_LOT côté serveur).
 *  D42-97 : 30 jetons de 10 Mo, autant d'octets que les 3 jetons de 100 Mo d'avant (3 appels ou
 *  renouvellements de salon, JETONS_ACCES chacun). */
export const JETONS_PAR_LOT = 30;
/** Jetons au plus pris pour une dépense : un paiement d'envoi (share.JetonsParPaiement, D42-97 :
 *  100, soit 1 Go) ; le serveur en émet jusqu'à paiement.MaxRequetes (100) par demande. */
export const JETONS_MAX_LOT = 100;
/** Jetons dépensés pour ouvrir les appels payants d'un siège ou renouveler un salon
 *  (paiement.JetonsAcces du serveur, D42-97 : 10 jetons de 10 Mo, la valeur d'un jeton d'avant). */
export const JETONS_ACCES = 10;
/** Réserve visée : en dessous, un réapprovisionnement programmé demande un lot (D42-97 : de
 *  quoi ouvrir un appel). */
export const RESERVE_MIN = JETONS_ACCES;
/** Âge à partir duquel un jeton gardé est « mûr » (dépensé en priorité, S16). */
export const MUR_MS = 5 * 60_000;
/** Délai du réapprovisionnement programmé, tiré au hasard dans [min, max). */
export const DELAI_MIN_MS = 5 * 60_000;
export const DELAI_MAX_MS = 30 * 60_000;

/** Jour du service (jour de Paris, point 14), comme le serveur (paiement.jourDe). */
const jour = (d: Date) => dateParis(d.getTime());
const veilleDe = (d: Date) => veilleParis(d.getTime());
/** Un jeton de la clé du jour `j` est encore accepté aujourd'hui (son jour ou le lendemain). */
export function jetonValable(j: string, maintenant: Date = new Date()): boolean {
  return j === jour(maintenant) || j === veilleDe(maintenant);
}

/** Délai aléatoire (crypto.getRandomValues) dans [DELAI_MIN_MS, DELAI_MAX_MS). */
export function delaiAleatoire(u: Uint32Array = crypto.getRandomValues(new Uint32Array(1))): number {
  return DELAI_MIN_MS + Math.floor((u[0]! / 2 ** 32) * (DELAI_MAX_MS - DELAI_MIN_MS));
}

// Formules payantes utilisables : dans disponibles.ts (sans le moteur : la page Offres la lit).
export { formulesDisponibles } from "./disponibles";

export type ClesVerifiees = { emetteur: string; cles: CleJetons[]; refusees: { jour: string; offre: OffrePayante }[] };

/**
 * S17 : clés servies par GET /api/payment/tokens/keys (aujourd'hui à J+7), comparées à celles
 * que cet appareil a déjà vues. Une clé différente pour un (jour, formule) déjà vu est refusée,
 * et ce (jour, formule) le reste (même si le serveur revient ensuite à l'ancienne) : ni émission
 * ni dépense sous lui. Une clé jamais vue est gardée (rien à comparer). Avec un pass gardé
 * seulement (sinon rien n'est écrit : la base n'est pas créée). Null : clés indisponibles.
 * Limite écrite (§7, §15) : un serveur qui donne à cet appareil ses propres clés dès le premier
 * contact n'est pas détecté ici ; seul un second chemin (une autre personne, les apps) le peut.
 */
export async function clesVerifiees(idb: IDBFactory, n: Net = netParDefaut(), maintenant: Date = new Date()): Promise<ClesVerifiees | null> {
  const servies = await lireCles(n);
  if (servies === null) return null;
  if ((await lirePasses(idb)).length === 0) return { emetteur: servies.emetteur, cles: servies.cles, refusees: [] };
  const veille = veilleDe(maintenant);
  const vues = new Map<string, CleVue>();
  for (const v of await lireClesVues(idb)) {
    if (v.jour < veille) await retirerCleVue(idb, v.id).catch(() => undefined);
    else vues.set(`${v.jour}/${v.offre}`, v);
  }
  const cles: CleJetons[] = [];
  const refusees: ClesVerifiees["refusees"] = [];
  for (const c of servies.cles) {
    const spki = b64u(c.spki);
    const v = vues.get(`${c.jour}/${c.offre}`);
    if (v === undefined) {
      const nv: CleVue = { id: "c:" + nouvelId(), jour: c.jour, offre: c.offre, spki, differente: false };
      await garderCleVue(idb, nv);
      vues.set(`${c.jour}/${c.offre}`, nv); // la même réponse ne peut pas en donner deux
      cles.push(c);
    } else if (!v.differente && v.spki === spki) cles.push(c);
    else {
      if (!v.differente) {
        v.differente = true;
        await garderCleVue(idb, v);
      }
      // Déjà acceptée plus haut dans cette même réponse : retirée aussi.
      const i = cles.findIndex((x) => x.jour === c.jour && x.offre === c.offre);
      if (i >= 0) cles.splice(i, 1);
      if (!refusees.some((r) => r.jour === c.jour && r.offre === c.offre)) refusees.push({ jour: c.jour, offre: c.offre });
    }
  }
  return { emetteur: servies.emetteur, cles, refusees };
}

/** (jour, formule) refusés par S17, d'après les clés vues sur cet appareil (aucune requête). */
async function refuseesLocales(idb: IDBFactory): Promise<Set<string>> {
  return new Set((await lireClesVues(idb)).filter((v) => v.differente).map((v) => `${v.jour}/${v.offre}`));
}

/**
 * S17, pour l'écran : formules dont la clé d'aujourd'hui est refusée sur cet appareil, et s'il
 * reste un refus (avertissement). Lu sur l'appareil seulement, aucune requête.
 */
export async function refusCles(idb: IDBFactory, maintenant: Date = new Date()): Promise<{ avertir: boolean; formules: OffrePayante[] }> {
  const veille = veilleDe(maintenant);
  const r = (await lireClesVues(idb)).filter((v) => v.differente && v.jour >= veille);
  return { avertir: r.length > 0, formules: (["plus", "pro"] as const).filter((o) => r.some((v) => v.offre === o && v.jour === jour(maintenant))) };
}

/**
 * Un lot de jetons de la formule `offre`, obtenu en aveugle avec un pass payé ; null sinon.
 * Erreur « cle_differente » si la clé du jour est refusée (S17). D42-81 : le serveur refuse un lot
 * entier qui dépasse les Go restants ; le lot est donc ramené aux Go restants du dernier état lu
 * (`combien` au plus, `auMoins` au moins : sinon aucune demande pour ce pass).
 */
async function obtenirLot(idb: IDBFactory, offre: OffrePayante, n: Net, maintenant: Date, combien: number = JETONS_PAR_LOT, auMoins: number = combien): Promise<{ jetons: string[]; jour: string } | null> {
  const passes = (await lirePasses(idb)).filter((g) => g.offre === offre && !g.enAttente);
  if (passes.length === 0) return null; // aucune requête sans pass
  const cles = await clesVerifiees(idb, n, maintenant);
  if (cles?.refusees.some((r) => r.offre === offre && r.jour === jour(maintenant))) throw new Error("cle_differente");
  const cle = cles?.cles.find((c) => c.offre === offre && c.jour === jour(maintenant));
  if (!cles || !cle) return null;
  for (const g of passes) {
    const avant = await lireEtatGarde(idb, g.id).catch(() => null);
    const reste = avant?.jetonsRestants !== undefined && avant.recharge !== undefined && avant.recharge > jour(maintenant) ? avant.jetonsRestants : Infinity;
    const m = Math.min(combien, reste);
    if (m < auMoins) continue;
    const demandes = [];
    for (let i = 0; i < m; i++) demandes.push(await jetonPreparer(cle.spki, cles.emetteur));
    try {
      const rep = await emettre(
        g.pass,
        demandes.map((d) => d.requete),
        n,
      );
      // Refus (révoqué, échu, réserve épuisée) : l'état gardé de ce pass n'est plus sûr.
      if (rep === "aucun") await oublierEtat(idb, g.id).catch(() => undefined);
      if (rep === "aucun" || rep === null || rep.offre !== offre) continue;
      const jetons: string[] = [];
      for (let i = 0; i < demandes.length; i++) jetons.push(b64u(await jetonFinaliser(cle.spki, cles.emetteur, demandes[i]!.etat, rep.reponses[i]!)));
      // D42-81 : Go restants gardés pour la jauge du compte (aucune requête de plus) : ce lot
      // est décompté de la dernière lecture de l'état.
      const e = await lireEtatGarde(idb, g.id).catch(() => null);
      if (e?.jetonsRestants !== undefined) await garderEtat(idb, g.id, { ...e, jetonsRestants: Math.max(0, e.jetonsRestants - jetons.length) }).catch(() => undefined);
      return { jetons, jour: cle.jour };
    } finally {
      for (const d of demandes) d.etat.fill(0);
    }
  }
  return null;
}

// Réapprovisionnement en cours, par base et par formule : une dépense l'attend plutôt que de
// demander un second lot en même temps.
const enCours = new WeakMap<IDBFactory, Map<OffrePayante, Promise<number>>>();

/**
 * Réapprovisionnement (S16) : si la réserve de jetons valables de `offre` est sous RESERVE_MIN,
 * un lot est demandé et gardé entier (aucun n'est dépensé tout de suite). Rend le nombre de
 * jetons obtenus ; 0 sans pass payé de cette formule, réserve suffisante ou échec (jamais d'erreur).
 */
export function reapprovisionner(idb: IDBFactory, offre: OffrePayante, n: Net = netParDefaut(), maintenant: Date = new Date()): Promise<number> {
  let parOffre = enCours.get(idb);
  if (!parOffre) enCours.set(idb, (parOffre = new Map()));
  const deja = parOffre.get(offre);
  if (deja) return deja;
  const m = parOffre;
  const p = (async () => {
    try {
      const refusees = await refuseesLocales(idb);
      const reserve = (await lireJetons(idb)).filter((j) => j.offre === offre && jetonValable(j.jour, maintenant) && !refusees.has(`${j.jour}/${j.offre}`));
      if (reserve.length >= RESERVE_MIN) return 0;
      const lot = await obtenirLot(idb, offre, n, maintenant, JETONS_PAR_LOT, 1);
      if (lot === null) return 0;
      for (const j of lot.jetons) await garderJeton(idb, { jeton: j, offre, jour: lot.jour, obtenu: maintenant.getTime() });
      return lot.jetons.length;
    } catch {
      return 0;
    } finally {
      m.delete(offre);
    }
  })();
  m.set(offre, p);
  return p;
}

export type Minuteur = (f: () => void, ms: number) => () => void;
const minuteurParDefaut: Minuteur = (f, ms) => {
  const id = setTimeout(f, ms);
  return () => clearTimeout(id);
};
const planifiees = new WeakMap<IDBFactory, Map<OffrePayante, () => void>>();

/**
 * Programme un réapprovisionnement de `offre` à une heure tirée au hasard (delaiAleatoire), tant
 * que l'application reste ouverte ; une seule minuterie par formule. Rend de quoi l'annuler.
 */
export function planifierReapprovisionnement(
  idb: IDBFactory,
  offre: OffrePayante,
  o: { n?: Net; minuteur?: Minuteur; horloge?: () => Date; apres?: (p: Promise<number>) => void } = {},
): () => void {
  let parOffre = planifiees.get(idb);
  if (!parOffre) planifiees.set(idb, (parOffre = new Map()));
  const deja = parOffre.get(offre);
  if (deja) return deja;
  const m = parOffre;
  const arreter = (o.minuteur ?? minuteurParDefaut)(() => {
    if (m.get(offre) === annuler) m.delete(offre);
    const p = reapprovisionner(idb, offre, o.n ?? netParDefaut(), (o.horloge ?? (() => new Date()))());
    o.apres?.(p);
  }, delaiAleatoire());
  const annuler = () => {
    if (m.get(offre) !== annuler) return;
    m.delete(offre);
    arreter();
  };
  m.set(offre, annuler);
  return annuler;
}

/**
 * Un jeton de la formule `offre` (base64url, 472 caractères), retiré du portefeuille : d'abord un
 * jeton gardé mûr, puis le plus près d'expirer ; sinon (réserve vide, écart résiduel S16) un lot
 * obtenu tout de suite, dont le reste est gardé. Erreur « aucun_jeton » si aucun n'est disponible
 * (pas de pass, réserve du serveur épuisée, révoqué).
 */
export async function prendreJeton(idb: IDBFactory, offre: OffrePayante, n: Net = netParDefaut(), maintenant: Date = new Date()): Promise<string> {
  await enCours.get(idb)?.get(offre);
  const t = maintenant.getTime();
  const refusees = await refuseesLocales(idb); // S17 : jamais dépensé sous une clé refusée
  const candidats = [];
  for (const j of await lireJetons(idb)) {
    if (!jetonValable(j.jour, maintenant)) {
      await retirerJeton(idb, j.id).catch(() => undefined);
      continue;
    }
    if (j.offre === offre && !refusees.has(`${j.jour}/${j.offre}`)) candidats.push(j);
  }
  const mur = (j: { obtenu: number }) => (t - j.obtenu >= MUR_MS ? 0 : 1);
  candidats.sort((a, b) => mur(a) - mur(b) || (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0) || a.obtenu - b.obtenu);
  const pris = candidats[0];
  if (pris) {
    await retirerJeton(idb, pris.id);
    return pris.jeton;
  }
  const lot = await obtenirLot(idb, offre, n, maintenant, JETONS_PAR_LOT, 1);
  if (lot === null) throw new Error("aucun_jeton");
  for (const j of lot.jetons.slice(1)) await garderJeton(idb, { jeton: j, offre, jour: lot.jour, obtenu: t });
  return lot.jetons[0]!;
}

/** Lot de jetons pris pour une dépense (D42-81) : `rendre` les remet dans le portefeuille si la
 *  dépense n'a pas eu lieu (refus du serveur, coupure : le serveur rend aussi ce qu'il a refusé). */
export type LotJetons = { jetons: string[]; rendre: () => Promise<void> };

/** Go manquants (D42-81) : la réserve de la période ne suffit pas pour ce partage. Unités : jetons
 *  de 10 Mo (D42-97), affichés en Go (paiement/go.ts). `reste` : jetons
 *  encore disponibles (portefeuille et serveur, selon le dernier état lu) ; `besoin` : Go demandés ;
 *  `recharge` : prochaine remise à neuf avant la fin de l'offre (null : aucune ou inconnue). */
export class GoManquants extends Error {
  constructor(
    readonly offre: OffrePayante,
    readonly besoin: number,
    readonly reste: number | null,
    readonly recharge: string | null,
  ) {
    super("aucun_jeton");
  }
}

/**
 * `k` jetons de la formule `offre` (1 jeton = 10 Mo envoyés, D42-97), retirés du portefeuille : d'abord
 * les jetons mûrs, puis les plus près d'expirer ; le reste obtenu en une seule demande (au plus
 * JETONS_MAX_LOT). Échec : ceux déjà pris sont remis, erreur GoManquants (aucun pass, réserve du
 * mois ou du jour épuisée, révoqué) ou « cle_differente » (S17).
 */
export async function prendreJetons(idb: IDBFactory, offre: OffrePayante, k: number, n: Net = netParDefaut(), maintenant: Date = new Date()): Promise<LotJetons> {
  if (!Number.isSafeInteger(k) || k < 1 || k > JETONS_MAX_LOT) throw new Error("aucun_jeton");
  await enCours.get(idb)?.get(offre);
  const t = maintenant.getTime();
  // Go restants lus avant toute prise : un refus de l'émission oublie l'état gardé (révocation
  // possible), le message de refus doit pourtant dire ce qu'il restait.
  const avant = await jetonsRestantsLocal(idb, offre, maintenant).catch(() => null);
  const refusees = await refuseesLocales(idb);
  const candidats = [];
  for (const j of await lireJetons(idb)) {
    if (!jetonValable(j.jour, maintenant)) {
      await retirerJeton(idb, j.id).catch(() => undefined);
      continue;
    }
    if (j.offre === offre && !refusees.has(`${j.jour}/${j.offre}`)) candidats.push(j);
  }
  const mur = (j: { obtenu: number }) => (t - j.obtenu >= MUR_MS ? 0 : 1);
  candidats.sort((a, b) => mur(a) - mur(b) || (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0) || a.obtenu - b.obtenu);
  const pris: { jeton: string; jour: string; obtenu: number }[] = [];
  for (const j of candidats.slice(0, k)) {
    await retirerJeton(idb, j.id);
    pris.push({ jeton: j.jeton, jour: j.jour, obtenu: j.obtenu });
  }
  const rendre = async () => {
    for (const j of pris) await garderJeton(idb, { jeton: j.jeton, offre, jour: j.jour, obtenu: j.obtenu }).catch(() => undefined);
  };
  if (pris.length < k) {
    let lot: { jetons: string[]; jour: string } | null;
    try {
      lot = await obtenirLot(idb, offre, n, maintenant, k - pris.length);
    } catch (e) {
      await rendre();
      throw e;
    }
    if (lot === null) {
      await rendre();
      // Estimation contredite par le refus (autre appareil, révocation) : pas de chiffre affiché.
      const r = avant !== null && avant.reste < k ? avant : null;
      throw new GoManquants(offre, k, r?.reste ?? null, r?.prochaine ?? null);
    }
    for (const j of lot.jetons) pris.push({ jeton: j, jour: lot.jour, obtenu: t });
  }
  return { jetons: pris.map((j) => j.jeton), rendre };
}

export { jetonsRestantsLocal } from "./disponibles";
