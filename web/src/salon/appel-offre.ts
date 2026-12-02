// Droits d'appel (conception des appels §5.1, D42-66) : demande des identifiants du relais. Un
// siège qui a déjà le droit payant les reçoit sans rien présenter ; sinon, avec un pass Plus ou
// Pro sur cet appareil, un jeton anonyme prend ce droit ; sinon, l'appel est gratuit (2 min par
// salon, puis 30 min d'attente, comptés par le serveur). Le portefeuille est dans paiement/appel.ts.
import { jetonAppel } from "../paiement/appel";
import { SalonError, type Relais } from "./api";
import { AttenteAppel } from "./appel";

export { offresAppel } from "../paiement/appel";

export type DemandeRelais = (o: { jetonAnonyme?: string; gratuit?: boolean }) => Promise<Relais>;

const refus = (e: unknown, ...statuts: number[]) => e instanceof SalonError && statuts.includes(e.status);

/**
 * Identifiants du relais : d'abord sans rien (droit payant déjà pris par ce siège : rien n'est
 * dépensé) ; sur 402, un jeton anonyme s'il y en a un (refusé : on continue) ; sinon, ou refusé,
 * la demande gratuite, qui seule ouvre la fenêtre gratuite du salon (jamais gâchée par un siège
 * payant). Attente en cours : AttenteAppel (secondes dites par le serveur) ; toute autre erreur
 * telle quelle.
 */
export async function relaisAppel(demander: DemandeRelais, jeton: () => Promise<string | null> = () => jetonAppel()): Promise<Relais> {
  try {
    return await demander({});
  } catch (e) {
    if (!refus(e, 402)) throw e;
  }
  const j = await jeton().catch(() => null);
  if (j !== null) {
    try {
      return await demander({ jetonAnonyme: j });
    } catch (e) {
      if (!refus(e, 400, 402)) throw e;
    }
  }
  try {
    return await demander({ gratuit: true });
  } catch (e) {
    if (e instanceof SalonError && e.status === 429 && e.code === "appel_attente") throw new AttenteAppel(Math.max(1, e.retryS ?? 60));
    throw e;
  }
}
