// Règles d'une demande de contact reçue (conception messagerie 2026-12-14 §6 ; plan de l'étape 1,
// tâche 8), jugées sur l'appareil seulement : le serveur ne connaît ni les contacts, ni les refus,
// ni les blocages.
import type { CoffrePrive } from "../../src/account/vaults";

/**
 * - « nouvelle » : 1re demande de cette `IK` (notification ; Accepter, Refuser) ;
 * - « seconde » : `IK` déjà refusée (sans notification, pastille ; Accepter, Bloquer) ;
 * - « ignoree » : `IK` bloquée (jetée sans réponse) ;
 * - « deja_vue » : même dépôt déjà ouvert (copié par le serveur), ou `IK` déjà contact.
 */
export type Decision = "nouvelle" | "seconde" | "ignoree" | "deja_vue";

/** `vues` : empreintes des demandes déjà ouvertes ; `ik` et empreintes en hex. */
export type EtatRegles = Pick<CoffrePrive, "contacts" | "refuses" | "bloques"> & { vues: ReadonlySet<string> };

export function decider(d: { ik: string; empreinte: string }, e: EtatRegles): Decision {
  if (e.bloques?.includes(d.ik)) return "ignoree";
  if (e.vues.has(d.empreinte) || e.contacts?.some((c) => c.ik === d.ik)) return "deja_vue";
  return e.refuses?.includes(d.ik) ? "seconde" : "nouvelle";
}
