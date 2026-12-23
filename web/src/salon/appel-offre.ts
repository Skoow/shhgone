// Droits d'appel (conception des appels §5.1, D42-66), demandés AVANT le micro et la caméra
// (campagne d'essais du 6 décembre, APPELS-3 : rien n'est demandé à la personne pour un appel
// refusé). Un siège qui a déjà le droit payant reçoit les identifiants du relais sans rien
// présenter ; sinon, avec un pass Plus ou Pro sur cet appareil, UN jeton d'appel anonyme prend ce
// droit (5 salons par jour avec Plus, 20 avec Pro, rien de décompté du volume ; campagne
// d'essais n° 30) ; sinon, l'appel est gratuit (2 min par salon, puis 30 min d'attente, comptés
// par le serveur) : on vérifie seulement qu'il est possible (sonde), et les identifiants
// gratuits sont demandés par appel.ts au moment où quelqu'un décroche (n° 8 : la fenêtre part au
// premier décroché). Le portefeuille est dans paiement/appel.ts.
import { jetonAppel } from "../paiement/appel";
import type { JetonAppel } from "../paiement/jetons";
import type { Relais } from "../appel/relais";
import { SalonError } from "./api";
import { AttenteAppel, TropDAppels, type DroitAppel } from "./appel";

export { offresAppel } from "../paiement/appel";

export type DemandeRelais = (o: { jetonAnonyme?: string; gratuit?: boolean }) => Promise<Relais>;
export type SondeAppel = () => Promise<{ gratuit: boolean; ttlS: number }>;

const refus = (e: unknown, ...statuts: number[]) => e instanceof SalonError && statuts.includes(e.status);

/** Refus du serveur traduits pour appel.ts : attente ou fin proche de l'appel gratuit, trop de requêtes ; le reste tel quel. */
export function erreurAppel(e: unknown): unknown {
  if (!(e instanceof SalonError) || e.status !== 429) return e;
  const s = Math.max(1, e.retryS ?? 60);
  if (e.code === "appel_attente") return new AttenteAppel(s, false);
  if (e.code === "appel_se_termine") return new AttenteAppel(s, true);
  if (e.code === "rate") return new TropDAppels(s);
  return e;
}

/**
 * Droit d'appel : d'abord sans rien (droit payant déjà pris par ce siège : rien n'est dépensé) ;
 * sur 402, un jeton d'appel s'il y en a un (refusé : on continue ; plafond du jour atteint :
 * `limiteJour`, et on continue en gratuit) ; sinon, ou refusé, la sonde gratuite, qui n'ouvre
 * rien. Refus : AttenteAppel ou TropDAppels (erreurAppel) ; toute autre erreur telle quelle.
 */
export async function droitAppel(
  demander: DemandeRelais,
  sonder: SondeAppel,
  jeton: () => Promise<JetonAppel | { limite: number } | null> = () => jetonAppel(),
): Promise<DroitAppel> {
  try {
    return { relais: await demander({}), ttlS: 0, limiteJour: null };
  } catch (e) {
    if (!refus(e, 402)) throw erreurAppel(e);
  }
  let limiteJour: number | null = null;
  const j = await jeton().catch(() => null);
  if (j !== null && "limite" in j) limiteJour = j.limite;
  else if (j !== null) {
    try {
      return { relais: await demander({ jetonAnonyme: j.jeton }), ttlS: 0, limiteJour: null };
    } catch (e) {
      // Réponse du serveur : il n'a rien dépensé (ou l'a rendu) ; le jeton revient au
      // portefeuille, sauf s'il est invalide (400 : il le resterait). Coupure : il a pu être
      // dépensé, jamais rendu ni rejoué.
      if (e instanceof SalonError && e.status !== 400) await j.rendre().catch(() => undefined);
      if (!refus(e, 400, 402)) throw erreurAppel(e);
    }
  }
  try {
    const s = await sonder();
    // Droit payant pris entre-temps (autre onglet du même siège) : ses identifiants.
    if (!s.gratuit) return { relais: await demander({}), ttlS: 0, limiteJour: null };
    return { relais: null, ttlS: s.ttlS, limiteJour };
  } catch (e) {
    throw erreurAppel(e);
  }
}

/** Identifiants gratuits (ouvre la fenêtre gratuite du salon si elle ne l'est pas). */
export async function relaisGratuit(demander: DemandeRelais): Promise<Relais> {
  try {
    return await demander({ gratuit: true });
  } catch (e) {
    throw erreurAppel(e);
  }
}
