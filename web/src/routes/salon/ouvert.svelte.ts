// Écran de messagerie des salons (conception du 9 décembre, §1) : quel salon de la liste est
// ouvert, et ce que la ligne de chaque salon montre (aperçu du dernier message, nombre de non-lus,
// heure de la dernière activité). Tout reste en mémoire de la page : rien n'est écrit sur
// l'appareil, rien n'est envoyé. L'aperçu n'est calculé que sur l'appareil, à partir des messages
// déjà déchiffrés (§1, « Ligne d'un salon ») ; il est vidé à la déconnexion et quand la page se ferme.
//
// Phase 1 : un seul salon est connecté à la fois (celui qui est ouvert) ; l'aperçu et les non-lus
// des autres sont ceux vus pendant la visite de cette page. Phase 2 (§2, plus tard) : tous les
// salons de la liste restent connectés et remplissent ces mêmes emplacements en direct.
import { navigate } from "../../app/router.svelte";
import { SALON_PATH, confierFragment } from "../../salon/liens";
import { fragmentInvitation, type Partage } from "../../storage/partages";

export type Apercu = {
  /** Texte de la ligne (« Vous : … », « Lina : … », « 🎤 Message vocal »…), déjà déchiffré ici. */
  texte: string;
  /** Heure du dernier message (ms, horloge de l'appareil). */
  ms: number;
  /** Messages des autres reçus et pas encore vus sur cet appareil. */
  nonLus: number;
  /** Heure où ce message s'efface au plus tard (ms), null s'il ne s'efface pas. */
  finMs: number | null;
};

/**
 * Salon de la liste ouvert dans le volet de droite (identifiant de l'entrée de « Salons »), ou null ;
 * `n` change à chaque ouverture depuis la liste (le volet remonte la page du salon, même route).
 */
export const salonOuvert = $state<{ id: string | null; n: number }>({ id: null, n: 0 });
/** Écran de messagerie à l'écran (compte ouvert) : la conversation met ‹ (retour à la liste) au lieu de « Retour au site ». */
export const messagerie = $state({ active: false });
/** Entrée de la liste dont le lien vient d'être confié (lue une fois par la page du salon). */
let idConfie: string | null = null;
export function prendreIdConfie(): string | null {
  const id = idConfie;
  idConfie = null;
  return id;
}

/** Aperçus par identifiant d'entrée de « Salons » (mémoire de la page seulement). */
export const apercus = $state<Record<string, Apercu>>({});

/** `a` null, ou déjà échu : aucun message à montrer (effacé, retiré). */
export function noterApercu(id: string, a: Apercu | null): void {
  if (!a || (a.finMs !== null && a.finMs <= Date.now())) return void delete apercus[id];
  const avant = apercus[id];
  if (avant && avant.texte === a.texte && avant.ms === a.ms && avant.nonLus === a.nonLus && avant.finMs === a.finMs) return;
  apercus[id] = a;
}
/** Salon quitté : l'aperçu d'un message effacé depuis est oublié. */
export function purgerApercus(maintenant: number): void {
  for (const [id, a] of Object.entries(apercus)) if (a.finMs !== null && a.finMs <= maintenant) delete apercus[id];
}

/**
 * Son coupé d'un salon (fin en ms, 0 : son actif), noté par la conversation ouverte : la ligne de
 * la liste montre une cloche barrée. En mémoire seulement, comme les aperçus.
 */
export const sourdines = $state<Record<string, number>>({});
/**
 * Brouillon d'un salon (13 décembre) : le message commencé, gardé EN MÉMOIRE seulement (jamais sur
 * le disque, jamais envoyé) ; la ligne montre « Brouillon : … ». Oublié comme les aperçus.
 */
export const brouillons = $state<Record<string, string>>({});

/** Liste fermée (passkey redemandée), déconnexion : les aperçus déchiffrés sont oubliés. */
export function oublierApercus(): void {
  for (const k of Object.keys(apercus)) delete apercus[k];
  for (const k of Object.keys(sourdines)) delete sourdines[k];
  for (const k of Object.keys(brouillons)) delete brouillons[k];
  salonOuvert.id = null;
}

/** Un salon de la liste peut s'ouvrir d'un toucher (retour gardé, ou créateur avec son invitation). */
export function ouvrable(p: Partage): boolean {
  return !!p.retour || (p.sorte === "salon" && fragmentInvitation(p.invitation) !== "");
}

/**
 * Ouvre un salon de la liste : son lien est remis en mémoire (jamais dans l'adresse, donc ni dans
 * l'historique ni dans sa synchronisation), puis « /room ». `remplacer` : depuis un autre salon
 * (ordinateur), l'entrée d'historique est remplacée pour que « Précédent » ramène à la liste.
 */
export function ouvrirSalon(p: Partage, remplacer = false): boolean {
  const f = fragmentInvitation(p.invitation);
  if (!ouvrable(p) || f === "") return false;
  salonOuvert.id = p.id;
  salonOuvert.n++;
  idConfie = p.id;
  confierFragment(f);
  navigate(SALON_PATH, { replace: remplacer });
  return true;
}

/**
 * Identifiant du salon ouvert, posé sur l'entrée d'historique de « /room » (jamais le lien ni
 * aucune clé : un identifiant local de l'entrée de la liste) : « Suivant », après « Précédent »,
 * rouvre ce salon depuis la liste du compte au lieu d'une page d'erreur.
 */
export function marquerEntree(id: string, h: History = history): void {
  const s = (h.state ?? {}) as Record<string, unknown>;
  if (s.salon === id) return;
  h.replaceState({ ...s, salon: id }, "");
}
export function salonDeLEntree(h: History = history): string | null {
  const s = h.state as { salon?: unknown } | null;
  return typeof s?.salon === "string" ? s.salon : null;
}
