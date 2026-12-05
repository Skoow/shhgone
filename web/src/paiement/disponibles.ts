// Formules payantes détenues sur cet appareil, sans le moteur de chiffrement (la page Offres,
// page d'information, la lit pour marquer « votre offre » ; check-dist interdit le moteur
// dans ces pages). Réexportée par jetons.ts.
import { lireEtat, netParDefaut, type Net, type OffrePayante } from "./api";
import { garder, garderEtat, lireEtatGarde, lireJetons, lirePasses, type EtatGarde } from "./pass";
import { dateParis, veilleParis } from "../jour-paris";

/** Jour du service (jour de Paris, point 14), comme le serveur (paiement.jourDe). */
const jour = (d: Date) => dateParis(d.getTime());

/**
 * Formules payantes utilisables sur cet appareil : pass gardés que le serveur dit payés et non
 * échus. Aucune requête sans pass gardé. L'état de chaque pass (POST /status, qui envoie P) est
 * demandé au plus une fois par jour (jour de Paris) : gardé chiffré sur l'appareil (pass.ts, garderEtat) et
 * resservi le même jour, sauf événement qui l'a oublié (pass rangé de nouveau ou oublié, émission
 * refusée, résiliation). Sans cela, chaque chargement datait le pass pour le serveur.
 */
export async function formulesDisponibles(idb: IDBFactory, n: Net = netParDefaut(), maintenant: Date = new Date()): Promise<OffrePayante[]> {
  const out = new Set<OffrePayante>();
  const auj = jour(maintenant);
  for (const g of await lirePasses(idb)) {
    const garde = await lireEtatGarde(idb, g.id);
    let e: EtatGarde | null = garde !== null && garde.jour === auj ? garde : null;
    if (e === null) {
      const lu = await lireEtat(g.pass, n);
      if (lu !== null) {
        e = { ...lu, jour: auj, lu: maintenant.getTime() };
        await garderEtat(idb, g.id, e).catch(() => undefined);
      }
    }
    if (e?.etat === "payee" && g.enAttente) {
      // Paiement confirmé alors que la page de retour a été fermée avant (crypto, webhook
      // tardif) : la commande n'est plus en attente, sans quoi ni jeton (reapprovisionner), ni
      // appel, ni rangement dans le compte ne la prendraient. garder()
      // oublie l'état gardé : il est rangé de nouveau.
      await garder(idb, { ...g, enAttente: false }).catch(() => undefined);
      await garderEtat(idb, g.id, e).catch(() => undefined);
    }
    if (e?.etat === "payee" && e.offre !== null && e.fin !== null && e.fin > auj) out.add(e.offre);
  }
  return (["plus", "pro"] as const).filter((x) => out.has(x));
}

/**
 * Meilleure formule payante gardée sur cet appareil (Pro avant Plus), selon le DERNIER état lu,
 * sans aucune requête (cadran de la page Partages, D42-91 : aucune lecture du pass depuis une
 * page qui montre aussi la liste du compte). null : aucune (Gratuit), ou état jamais lu ici.
 */
export async function offreGardee(idb: IDBFactory, maintenant: Date = new Date()): Promise<OffrePayante | null> {
  const auj = jour(maintenant);
  const out = new Set<OffrePayante>();
  for (const g of await lirePasses(idb)) {
    if (g.enAttente) continue;
    const e = await lireEtatGarde(idb, g.id).catch(() => null);
    if (e?.etat === "payee" && e.offre !== null && e.fin !== null && e.fin > auj) out.add(e.offre);
  }
  return out.has("pro") ? "pro" : out.has("plus") ? "plus" : null;
}

/**
 * Jetons (10 Mo, D42-97) encore disponibles ce mois-ci pour la formule `offre` (D42-81), sans aucune requête : jetons
 * que le serveur doit encore émettre selon le dernier état lu (décomptés ici à chaque lot obtenu)
 * plus les jetons valables du portefeuille. `recharge` : jour (AAAA-MM-JJ) de remise à neuf le
 * plus proche (la fin de l'offre s'il n'y en a plus avant elle) ; `prochaine` : vraie remise à
 * neuf la plus proche, avant la fin de l'offre (null : aucune, l'offre s'arrête d'abord).
 * null : aucun pass payé de cette formule ou état jamais lu sur cet appareil.
 * Estimation de cet appareil : un autre appareil qui dépense le même pass n'y est vu qu'à la
 * prochaine lecture de l'état (une fois par jour au plus).
 */
export async function jetonsRestantsLocal(idb: IDBFactory, offre: OffrePayante, maintenant: Date = new Date()): Promise<{ reste: number; recharge: string; prochaine: string | null } | null> {
  const auj = jour(maintenant);
  const veille = veilleParis(maintenant.getTime());
  let reste = 0;
  let recharge: string | null = null;
  let prochaine: string | null = null;
  for (const g of await lirePasses(idb)) {
    if (g.offre !== offre || g.enAttente) continue;
    const e = await lireEtatGarde(idb, g.id).catch(() => null);
    if (e === null || e.etat !== "payee" || e.jetonsRestants === undefined || e.recharge === undefined || (e.fin !== null && e.fin <= auj)) continue;
    // Remise à neuf passée depuis la lecture : état périmé, rien n'est affiché pour ce pass
    // jusqu'à la prochaine lecture (formulesDisponibles, une fois par jour au plus).
    if (e.recharge <= auj) continue;
    reste += e.jetonsRestants;
    if (recharge === null || e.recharge < recharge) recharge = e.recharge;
    // Le serveur borne la remise à neuf à la fin de l'offre : à cette date, rien ne revient.
    if ((e.fin === null || e.recharge < e.fin) && (prochaine === null || e.recharge < prochaine)) prochaine = e.recharge;
  }
  if (recharge === null) return null;
  reste += (await lireJetons(idb)).filter((j) => j.offre === offre && (j.jour === auj || j.jour === veille)).length;
  return { reste, recharge, prochaine };
}
