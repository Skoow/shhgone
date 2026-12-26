// Suppression totale du compte (conception compte §21.12 ; « suppression simplifiée » ; décision
// du propriétaire du 28 novembre : supprimer le compte supprime toujours l'offre payée aussi). On
// supprime ce dont la personne est l'auteur ou l'admin, et rien de plus n'est promis. Ordre :
// (a) pour chaque pass connu (coffre privé et appareil, offres.ts) : révocation du pass sur le
//     serveur (POST /api/payment/revoke) : il ne marche plus nulle part, y compris sur ses autres
//     appareils. Rien d'autre à arrêter : un achat = une période, rien n'est reconduit (D42-44).
//     Un échec arrête TOUT avant la suppression du compte (ErreurPass : « Réessayer » ; l'appel
//     est idempotent) ;
// (b) les identités ajoutées par une app, par leur s_boite lu dans le coffre privé, sans session
//     (décision du propriétaire, 26 décembre 2026 : elles partent toutes avec le compte) ; un échec
//     arrête TOUT avant la suppression du compte ;
// (c) POST /api/account/delete : le serveur ferme les salons créés, efface les lignes, les deux
//     coffres (et le pass qu'y était rangé) et l'empreinte du pseudo ;
// (d) l'appareil oublie le compte et les pass traités (et ses jetons), puis efface TOUTES ses
//     autres données du site (décision du propriétaire, 28 novembre : plus de case ; l'appareil
//     revient à zéro, Mes partages créés sans compte compris ; une commande en attente reste).
// Les requêtes de pass (a) sont celles du paiement, sans en-tête de session : le serveur ne
// relie pas pass et compte en base ; leur succession dans le temps est dite dans la conception du
// paiement (§5.6).
// Partages en cours (décision du propriétaire du 6 décembre, campagne d'essais n° 10) : case
// « Supprimer aussi mes N partages en cours », cochée par défaut. Cochée : AVANT tout le reste
// (avant même la révocation des pass, qui ne se défait pas), chaque envoi en cours de la liste de
// l'appareil est détruit par son lien de gestion gardé (POST /api/manage/destroy, comme
// « Supprimer » dans Partages ; aucune requête du compte). Un échec arrête TOUT (ErreurPartages :
// « Réessayer » ; un partage déjà détruit compte comme supprimé). Décochée : les partages
// s'effacent à leur échéance, ou plus tôt par leur lien de suppression gardé ailleurs.
// Fonctions pures et dépendances injectées : session.svelte.ts les branche.
import type { PassGarde } from "../paiement/pass";

export type Progres = { etape: "partages" } | { etape: "pass" } | { etape: "compte" } | { etape: "fini"; salonsFermes: number };

/** Des partages en cours n'ont pas pu être détruits : rien d'autre n'est supprimé, l'écran propose « Réessayer ». */
export class ErreurPartages extends Error {
  constructor(readonly echecs: number) {
    super("partages");
  }
}

/** La révocation d'un pass a échoué (réseau, serveur, limite) : rien n'est supprimé, l'écran propose « Réessayer ». */
export class ErreurPass extends Error {
  constructor() {
    super("pass");
  }
}

export type DepsSuppression = {
  /** Lectures avant toute suppression (passkeys, coffre privé) ; rejette pour arrêter. */
  avant: () => Promise<void>;
  /**
   * Case cochée : détruit les envois en cours depuis l'appareil ; rend le nombre d'échecs. Absent
   * (case décochée) : aucun partage n'est détruit.
   */
  detruirePartages?: () => Promise<number>;
  /** Pass connus (coffre privé et appareil, sans doublon ni commande en attente). */
  passes: () => Promise<PassGarde[]>;
  revoquer: (pass: Uint8Array<ArrayBuffer>) => Promise<"ok" | "erreur">;
  /** Identités ajoutées supprimées du serveur ; rejette pour arrêter. */
  supprimerIdentites: () => Promise<void>;
  /** POST supprimer ; rend le nombre de salons fermés. */
  supprimerCompte: () => Promise<number>;
  /** L'appareil oublie le compte (session, copie gardée). */
  oublierCompte: () => Promise<void>;
  /** Pass traités (identifiants de l'appareil) et jetons : effacés de l'appareil. */
  oublierPass: (ids: readonly string[]) => Promise<void>;
  /** Effacement de toutes les données du site sur cet appareil (storage/appareil.ts), toujours. */
  effacerAppareil: () => Promise<void>;
};

export async function* supprimerTout(d: DepsSuppression): AsyncGenerator<Progres> {
  await d.avant();
  if (d.detruirePartages) {
    yield { etape: "partages" };
    const echecs = await d.detruirePartages();
    if (echecs > 0) throw new ErreurPartages(echecs);
  }
  const passes = await d.passes();
  if (passes.length > 0) {
    yield { etape: "pass" };
    for (const g of passes) if ((await d.revoquer(g.pass)) !== "ok") throw new ErreurPass();
  }
  yield { etape: "compte" };
  await d.supprimerIdentites();
  const salonsFermes = await d.supprimerCompte();
  await d.oublierCompte();
  if (passes.length > 0) await d.oublierPass(passes.map((g) => g.id)).catch(() => undefined);
  await d.effacerAppareil();
  yield { etape: "fini", salonsFermes };
}
