// Appels des salons sans limite avec Plus et Pro (conception des appels §5.1) : ce que le
// portefeuille de cet appareil en sait. Le serveur ouvre les appels payants d'un siège, jusqu'à
// la fin du salon, contre UN jeton d'appel anonyme (Privacy Pass, jetons.ts) : jamais le pass,
// jamais un compte, et rien de décompté du volume de partage ; au plus 5 salons par jour avec
// Plus, 20 avec Pro (décision du propriétaire du 6 décembre, campagne d'essais n° 30, qui
// remplace les 10 jetons de partage de D42-97 et D42-103). Utilisé par salon/appel-offre.ts et
// salon.svelte.ts.
//
// - `offresAppel` : formules dont un pass payé est gardé sur CET appareil, lues sur l'appareil
//   seulement (aucune requête : entrer dans un salon ne date pas le pass pour le serveur). Sert
//   à l'écran (« Réservé aux offres Plus et Pro » sans pass).
// - `jetonAppel` : un jeton d'appel, demandé seulement quand le serveur a répondu que les appels
//   sont fermés pour ce siège (402) ; d'abord celui de la réserve, sinon obtenu tout de suite
//   (écart résiduel S16 de la conception du paiement §7, écrit) ; puis réserve refaite à une
//   heure tirée au hasard. `rendre` le remet au portefeuille quand le serveur l'a refusé.
// - `lotJetonsAcces` : un lot de JETONS_ACCES jetons de partage, pour renouveler un salon sans
//   offre du compte (D42-97) ; plus pour les appels.
// Apps (D42-20) : mêmes règles, rien de propre au navigateur.
import type { OffrePayante } from "./api";
import { JETONS_ACCES, planifierReapprovisionnement, planifierReserveAppel, prendreJetonAppel, prendreJetons, type JetonAppel, type LotJetons } from "./jetons";
import { idbDuNavigateur, lireEtatGarde, lirePasses } from "./pass";
import { dateParis } from "../jour-paris";

/** Formules (Plus, Pro) dont un pass payé est gardé ici ; un pass connu échu, non payé, sans le droit ou en attente ne compte pas. */
export async function offresAppel(idb: IDBFactory | null = idbDuNavigateur(), maintenant: Date = new Date()): Promise<OffrePayante[]> {
  if (idb === null) return [];
  const auj = dateParis(maintenant.getTime()); // jour du service (jour de Paris, point 14)
  const out = new Set<OffrePayante>();
  for (const g of await lirePasses(idb)) {
    const e = await lireEtatGarde(idb, g.id).catch(() => null);
    // Commande en attente : ne compte que si le serveur l'a déjà dite payée (page de retour
    // fermée avant la confirmation ; formulesDisponibles la range alors comme payée).
    if (g.enAttente && e?.etat !== "payee") continue;
    // État gardé (au plus d'un jour) : il fait foi ; sans état, le serveur tranchera.
    if (e !== null && (e.etat !== "payee" || e.fin === null || e.fin <= auj || !e.droits.includes("appel_audio"))) continue;
    out.add(g.offre);
  }
  return (["plus", "pro"] as const).filter((o) => out.has(o));
}

/**
 * Un jeton d'appel retiré du portefeuille ; `{ limite }` : plafond du jour atteint (secondes
 * jusqu'à minuit à Paris) ; null : aucun pass payé ni jeton possible.
 */
export async function jetonAppel(idb: IDBFactory | null = idbDuNavigateur()): Promise<JetonAppel | { limite: number } | null> {
  if (idb === null || (await offresAppel(idb)).length === 0) return null;
  const r = await prendreJetonAppel(idb);
  if (r !== null && "jeton" in r) planifierReserveAppel(idb);
  return r;
}

/** Un lot de JETONS_ACCES jetons anonymes (renouvellement d'un salon), retiré du portefeuille ; null sans pass ni jetons. */
export async function lotJetonsAcces(idb: IDBFactory | null = idbDuNavigateur()): Promise<LotJetons | null> {
  if (idb === null) return null;
  for (const o of await offresAppel(idb)) {
    try {
      const lot = await prendreJetons(idb, o, JETONS_ACCES);
      planifierReapprovisionnement(idb, o);
      return lot;
    } catch {
      // aucune réserve pour cette formule (révoqué, épuisé, clé refusée) : la suivante
    }
  }
  return null;
}
