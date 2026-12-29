// « Mes partages » (spec §33, D42-30) : les partages envoyés, les salons créés et, depuis D42-69,
// les salons REJOINTS sur cet appareil, gardés AUTOMATIQUEMENT (aucun interrupteur), chiffrés dans
// la base IndexedDB `shhdrop-partages` (mécanisme de storage/idb.ts). EXCEPTION ÉCRITE à « aucun
// stockage navigateur » (UI §12.1, source-rules.test.ts).
// - Une entrée ne contient que : le lien de gestion (S_gestion ; aucun pour un salon rejoint),
//   pour un salon son lien d'invitation (« #c<K_lien> »), le nom (partage : titre du manifeste ;
//   salon : nom du salon, D42-69 ; déjà nettoyés par le moteur), la taille, le nombre d'éléments,
//   l'heure locale de création, l'échéance, les ouvertures (utilisées / maximum) et l'état.
//   Salon où la personne est entrée : le RETOUR (D42-69) = jeton de membre, siège, pseudonyme,
//   couleur et K_maître_s courante. ATTENTION : K_maître_s équivaut au mot de passe POUR CE SALON
//   (avec le lien, elle y fait entrer) : un appareil déverrouillé donne accès au salon ; d'où le
//   scellé du retour et du nom par K_L, que seule une passkey du compte rend (décision du
//   propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur Salons ;
//   salons-cle.ts).
//   JAMAIS le mot de passe, un nom d'élément ou un contenu : tout champ inconnu est ignoré
//   (`nettoyer`). Envoi : depuis le 5 décembre 2026 (décision du propriétaire), le lien de partage
//   (`lien`, « …/s#<K_lien> » sans mot de passe) est gardé aussi, pour que l'expéditeur rentre
//   vérifier son partage sans compter d'ouverture (« Vérifier le contenu ») ; SECRET comme celui
//   d'un reçu : sans mot de passe, il suffit à ouvrir le partage.
// - Chaque entrée est chiffrée AES-256-GCM (WebCrypto), clé créée NON EXTRACTIBLE et gardée dans
//   la même base ; nonce aléatoire de 96 bits à chaque écriture ; l'identifiant (tiré au hasard,
//   sans lien avec le partage) est la donnée associée authentifiée. Honnêtement : la clé est sur le
//   même appareil, ce chiffrement ne protège que d'une lecture naïve du stockage ; la vraie
//   protection est le verrouillage de l'appareil.
// - Entrée terminée (détruite ou échue) retirée 7 jours après sa fin.
// - `origine` : « local » (créée ici) ou « compte » (venue du coffre privé du compte, retirée de
//   l'appareil à la déconnexion).
// - Avec un compte (sceau actif) : le retour et le nom d'un salon sont TOUJOURS écrits SCELLÉS
//   (`scelle`, salons-cle.ts) ; tant que la personne n'a pas confirmé avec sa passkey, l'entrée
//   est lue sans eux. Un salon sans retour ni nom n'a rien à sceller : il est écrit sans scellé.
// - Partage REÇU (D42-75, seulement avec un compte connecté) : le lien de partage tel qu'ouvert
//   (« https://…/s#<K_lien> » ou « …/s#l<K_lien> » sans mot de passe), qui suffit à rouvrir ;
//   JAMAIS le mot de passe (un lien qui le porte, « #<K_lien>.<mdp> » du QR code, est refusé) ;
//   le nom du partage, la taille, le nombre d'éléments, l'échéance et les ouvertures restantes au
//   dernier passage (`ouvertures`, jamais relues en arrière-plan).
// - Stockage absent ou refusé : ouvrirPartages rend null et le site marche sans la liste.
// Aucune requête réseau ici (relectures : partages-relecture.ts).
import { TITLE_MAX } from "../limits";
import type { Backend, Rec } from "./idb";

export const PARTAGES_DB = "shhdrop-partages";
/**
 * Sans compte (D42-73) : entrées dans le stockage de l'onglet (préfixe PARTAGES_ONGLET), clé seule dans
 * la base PARTAGES_ONGLET_DB (storage/idb.ts ongletBackend).
 */
export const PARTAGES_ONGLET = "shhdrop-partages";
export const PARTAGES_ONGLET_DB = "shhdrop-partages-onglet";

/**
 * envoi : partage envoyé ; salon : salon créé (lien de gestion) ; rejoint : salon où l'on est entré
 * (D42-69) ; recu : partage reçu et ouvert avec un compte connecté (D42-75).
 */
export type Sorte = "envoi" | "salon" | "rejoint" | "recu";
export type Origine = "local" | "compte";
/** actif ; epuise : toutes les ouvertures utilisées (téléchargement en cours) ; detruit ; expire. */
export type Etat = "actif" | "epuise" | "detruit" | "expire";

/**
 * Retour d'un clic dans un salon (D42-69) : ce qu'il faut pour reprendre sa place sans retaper le
 * mot de passe. SECRET : `kMaitre` (K_maître_s courante, base64url) vaut le mot de passe pour ce salon.
 */
export type Retour = {
  jeton: string;
  siege: number;
  kMaitre: string;
  pseudo: string;
  couleur: number;
  /** graine_retour (base64url, 32 octets ; entrée libre, D42-113) : refait la clé de retour du siège. SECRET. */
  graineRetour?: string;
  /**
   * Mot de passe courant du salon (D42-113, revient sur §18.2 de la v3) : salon CRÉÉ seulement
   * (jamais dans un salon rejoint), toujours scellé avec le retour sous K_L. SECRET.
   */
  mdp?: string;
};
/** Retour et nom scellés par K_L (liste de « Salons », salons-cle.ts), en base64url. */
export type Scelle = { iv: string; ct: string };

export type Partage = {
  id: string;
  sorte: Sorte;
  origine: Origine;
  /** Envoi : « https://…#m<S_gestion> » ; salon : « https://…/salon#s<S_gestion> » ; rejoint, recu : "". */
  gestion: string;
  /**
   * Salon et rejoint : « https://…#c<K_lien> » (rejoint : le lien par lequel on est entré, qui
   * identifie l'entrée ; salon : l'invitation courante) ; envoi, recu : "" (leur lien est dans `lien`).
   */
  invitation: string;
  /**
   * Recu (D42-75) : le lien de partage ouvert ; envoi (5 décembre 2026, facultatif : absent des
   * envois plus anciens) : le lien de partage envoyé. « https://…/s#<K_lien> » ou « …/s#l<K_lien> »
   * (jamais le mot de passe) ; SECRET : sans mot de passe, il suffit à ouvrir le partage.
   */
  lien?: string;
  /** Envoi, recu : titre du partage (TITLE_MAX points de code au plus) ; salon, rejoint : nom du salon (40 au plus) ou "". */
  nom: string;
  /** Salon, rejoint : retour d'un clic (D42-69), absent si inconnu, fini ou encore scellé. */
  retour?: Retour;
  /** Retour et nom scellés par K_L (salons-cle.ts), absent sans compte ou sans rien à sceller. */
  scelle?: Scelle;
  taille: number;
  elements: number;
  /** Heure locale exacte de la création (jamais envoyée). */
  creeLe: number;
  /** Échéance (ms), d'après le serveur. */
  echeance: number;
  /** Envoi : ouvertures utilisées ; recu : ouvertures restantes pour d'autres à `vuLe` (dernier passage). */
  ouvertures: number;
  /** Envoi : 1 au moins ; salon, rejoint, recu : 0. */
  ouverturesMax: number;
  etat: Etat;
  /** Dernier état connu (création ou dernière relecture réussie). */
  vuLe: number;
  /** Fin observée (détruit, échu) ; 0 tant que le partage est actif. */
  finLe: number;
  /** Détruit depuis ce site (sinon : constaté absent du serveur). */
  detruitIci: boolean;
  /**
   * Envoi détruit avant son échéance : cause dite par le serveur au seul détenteur du lien de
   * gestion (PG-6, campagne d'essais du 6 décembre ; absente tant que le serveur ne la dit pas) :
   * « mdp » (trop de mots de passe faux, décision n° 22), « destinataire » (supprimé par la
   * dernière ouverture permise), « signalement », « expediteur » (son lien de suppression ouvert
   * ailleurs). Jamais synchronisée (état relu par chaque appareil).
   */
  cause?: Cause;
};
export type Cause = "mdp" | "destinataire" | "signalement" | "expediteur";
export const CAUSES: readonly Cause[] = ["mdp", "destinataire", "signalement", "expediteur"];
export type NouveauPartage = Pick<Partage, "sorte" | "gestion" | "creeLe" | "echeance"> & Partial<Pick<Partage, "invitation" | "lien" | "nom" | "taille" | "elements" | "ouvertures" | "ouverturesMax">>;
export type NouveauPartageSalon = NouveauPartage & { retour?: Retour };
/**
 * Champs modifiables. `nom` et `retour` (null : oublié) : salons seulement ; `invitation` :
 * salon créé seulement (nouvelle invitation après une exclusion). Sur une entrée scellée encore
 * fermée, `nom` et `retour` se donnent ENSEMBLE (le scellé est refait avec eux).
 */
export type Patch = Partial<Pick<Partage, "echeance" | "ouvertures" | "ouverturesMax" | "etat" | "vuLe" | "finLe" | "detruitIci" | "nom" | "invitation" | "cause">> & { retour?: Retour | null };

export const GARDE_APRES_FIN_MS = 7 * 86_400_000;

const GESTION_ENVOI = /^https?:\/\/[^#\s]+#m[A-Za-z0-9_-]{43}$/;
const GESTION_SALON = /^https?:\/\/[^#\s]+#s[A-Za-z0-9_-]{43}$/;
const INVITATION = /^https?:\/\/[^#\s]+#c[A-Za-z0-9_-]{43}$/;
/** Lien de partage reçu : « …/s#<K_lien> » ou « …/s#l<K_lien> » ; jamais « #<K_lien>.<mot de passe> ». */
export const LIEN_RECU = /^https?:\/\/[^#\s]+\/s#l?[A-Za-z0-9_-]{43}$/;
const CONTROLES = /[\u0000-\u001f\u007f-\u009f]/;
const ID = /^[A-Za-z0-9_-]{22}$/;
const ETATS: readonly Etat[] = ["actif", "epuise", "detruit", "expire"];
/** Nom d'un salon : 40 points de code au plus (NOM_SALON_MAX du moteur, D42-69). */
export const NOM_SALON_MAX = 40;
const B64U_32 = /^[A-Za-z0-9_-]{43}$/;
const JETON = /^[A-Za-z0-9_-]{43}$/;
const B64U = /^[A-Za-z0-9_-]{1,8192}$/;

/** Retour valide (sinon undefined) ; tout champ inconnu est ignoré. */
export function nettoyerRetour(x: unknown): Retour | undefined {
  if (typeof x !== "object" || x === null) return undefined;
  const o = x as Record<string, unknown>;
  if (typeof o.jeton !== "string" || !JETON.test(o.jeton) || typeof o.kMaitre !== "string" || !B64U_32.test(o.kMaitre)) return undefined;
  if (!Number.isSafeInteger(o.siege) || (o.siege as number) < 0 || (o.siege as number) > 255) return undefined;
  if (typeof o.pseudo !== "string" || o.pseudo === "" || [...o.pseudo].length > 64 || CONTROLES.test(o.pseudo)) return undefined;
  if (!Number.isSafeInteger(o.couleur) || (o.couleur as number) < 0 || (o.couleur as number) > 255) return undefined;
  const graine = typeof o.graineRetour === "string" && B64U_32.test(o.graineRetour) ? o.graineRetour : undefined;
  const mdp = typeof o.mdp === "string" && o.mdp.length >= 8 && o.mdp.length <= MDP_MAX && !CONTROLES.test(o.mdp) ? o.mdp : undefined;
  return { jeton: o.jeton, siege: o.siege as number, kMaitre: o.kMaitre, pseudo: o.pseudo, couleur: o.couleur as number, ...(graine ? { graineRetour: graine } : {}), ...(mdp ? { mdp } : {}) };
}
/** Mot de passe gardé d'un salon créé : 128 caractères au plus (le mot de passe généré en a 11). */
const MDP_MAX = 128;
function nettoyerScelle(x: unknown): Scelle | undefined {
  if (typeof x !== "object" || x === null) return undefined;
  const o = x as Record<string, unknown>;
  if (typeof o.iv !== "string" || typeof o.ct !== "string" || !B64U.test(o.iv) || !B64U.test(o.ct)) return undefined;
  return { iv: o.iv, ct: o.ct };
}
const AAD = "shhdrop/partages/v1/";

const entier = (x: unknown, min = 0): x is number => Number.isSafeInteger(x) && (x as number) >= min;

/** Entrée validée champ par champ, ou null ; tout champ inconnu (mot de passe, lien de partage…) est ignoré. */
export function nettoyer(x: unknown): Partage | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID.test(o.id)) return null;
  if (o.sorte !== "envoi" && o.sorte !== "salon" && o.sorte !== "rejoint" && o.sorte !== "recu") return null;
  if (o.origine !== "local" && o.origine !== "compte") return null;
  const { gestion, invitation, nom } = o;
  if (typeof gestion !== "string" || typeof invitation !== "string" || typeof nom !== "string") return null;
  const recu = o.sorte === "recu";
  if (recu && (typeof o.lien !== "string" || !LIEN_RECU.test(o.lien))) return null;
  // Envoi : lien facultatif (envois d'avant le 5 décembre 2026), refusé s'il est mal formé.
  const lienEnvoi = o.sorte === "envoi" && o.lien !== undefined;
  if (lienEnvoi && (typeof o.lien !== "string" || !LIEN_RECU.test(o.lien))) return null;
  if (o.sorte === "envoi" || recu) {
    if (recu ? gestion !== "" : !GESTION_ENVOI.test(gestion)) return null;
    if (invitation !== "") return null;
    if ([...nom].length > TITLE_MAX || CONTROLES.test(nom)) return null;
  } else {
    if (o.sorte === "salon" ? !GESTION_SALON.test(gestion) : gestion !== "") return null;
    if (!INVITATION.test(invitation) || [...nom].length > NOM_SALON_MAX || CONTROLES.test(nom)) return null;
  }
  const salon = o.sorte === "salon" || o.sorte === "rejoint";
  let retour = salon ? nettoyerRetour(o.retour) : undefined;
  // Mot de passe : salon créé seulement (D42-113) ; jamais dans un salon rejoint.
  if (retour?.mdp !== undefined && o.sorte !== "salon") {
    const { mdp: _m, ...r } = retour;
    retour = r;
  }
  const scelle = salon ? nettoyerScelle(o.scelle) : undefined;
  for (const k of ["taille", "elements", "creeLe", "echeance", "ouvertures", "vuLe", "finLe"]) if (!entier(o[k])) return null;
  if (!entier(o.ouverturesMax, o.sorte === "envoi" ? 1 : 0)) return null;
  if (!ETATS.includes(o.etat as Etat) || typeof o.detruitIci !== "boolean") return null;
  // Cause (PG-6) : envoi détruit seulement ; toute autre valeur est ignorée.
  const cause = o.sorte === "envoi" && o.etat === "detruit" && CAUSES.includes(o.cause as Cause) ? (o.cause as Cause) : undefined;
  return {
    id: o.id,
    sorte: o.sorte,
    origine: o.origine,
    gestion,
    invitation,
    nom,
    taille: o.taille as number,
    elements: o.elements as number,
    creeLe: o.creeLe as number,
    echeance: o.echeance as number,
    ouvertures: o.ouvertures as number,
    ouverturesMax: o.ouverturesMax as number,
    etat: o.etat as Etat,
    vuLe: o.vuLe as number,
    finLe: o.finLe as number,
    detruitIci: o.detruitIci,
    ...(recu || lienEnvoi ? { lien: o.lien as string } : {}),
    ...(retour ? { retour } : {}),
    ...(scelle ? { scelle } : {}),
    ...(cause ? { cause } : {}),
  };
}

/**
 * Ce qui identifie une entrée d'un appareil à l'autre : le fragment de son lien de gestion ; pour
 * un salon rejoint (aucun lien de gestion), celui de son lien d'invitation ; pour un partage reçu,
 * celui de son lien de partage (« #K » ou « #lK » : jamais égal à « #m… », « #s… », « #c… », de
 * longueur 45).
 */
export const cleDe = (p: Pick<Partage, "gestion"> & Partial<Pick<Partage, "invitation" | "lien">>): string => {
  const l = p.gestion || p.invitation || p.lien || "";
  return l.slice(l.lastIndexOf("#"));
};
/** Fragment « #c… » d'un lien d'invitation (ou "") : relie un lien ouvert à son entrée. */
export const fragmentInvitation = (lien: string): string => (INVITATION.test(lien) ? lien.slice(lien.lastIndexOf("#")) : "");
/** Fragment « #K » ou « #lK » d'un lien de partage reçu (ou "") : relie un lien ouvert à son entrée. */
export const fragmentRecu = (lien: string): string => (LIEN_RECU.test(lien) ? lien.slice(lien.lastIndexOf("#")) : "");
/** Salon (créé ou rejoint). */
export const estSalon = (p: Pick<Partage, "sorte">): boolean => p.sorte === "salon" || p.sorte === "rejoint";

// ---------- État affiché, tri ----------

/** État à afficher : un partage actif dont l'échéance est passée est échu (sans requête). */
export function etatVu(p: Partage, now: number): Etat {
  if ((p.etat === "actif" || p.etat === "epuise") && now >= p.echeance) return "expire";
  return p.etat;
}
export const estActif = (p: Partage, now: number): boolean => {
  const e = etatVu(p, now);
  return e === "actif" || e === "epuise";
};
/** Fin de l'entrée (tri, retrait à 7 jours) ; 0 tant qu'elle est active. */
export function finDe(p: Partage, now: number): number {
  if (p.etat === "detruit" || p.etat === "expire") return p.finLe || p.echeance;
  return etatVu(p, now) === "expire" ? p.echeance : 0;
}
/** Fini depuis 7 jours ou plus à l'heure du serveur : à retirer ; heure inconnue (null) : gardé. */
export const perime = (p: Partage, now: number | null): boolean => {
  if (now === null) return false;
  const f = finDe(p, now);
  return f > 0 && now - f >= GARDE_APRES_FIN_MS;
};

/**
 * Actifs d'abord, par échéance croissante ; puis terminés, fin la plus récente d'abord. À égalité
 * (échéance au quart d'heure : presque tous les envois d'une même demi-journée), le plus récemment
 * créé d'abord, puis l'identifiant : un ordre stable, le même après un rechargement (PG-17,
 * campagne d'essais du 6 décembre).
 */
export function trier(list: readonly Partage[], now: number): Partage[] {
  return [...list].sort((a, b) => {
    const fa = estActif(a, now);
    const fb = estActif(b, now);
    if (fa !== fb) return fa ? -1 : 1;
    const d = fa ? a.echeance - b.echeance : finDe(b, now) - finDe(a, now);
    if (d !== 0) return d;
    if (a.creeLe !== b.creeLe) return b.creeLe - a.creeLe;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

// ---------- Ouverture ----------

export type Partages = {
  liste(): Promise<Partage[]>;
  get(id: string): Promise<Partage | null>;
  /** Ajoute une entrée de cet appareil ; même lien de gestion déjà gardé : celle-là. */
  ajouter(n: NouveauPartageSalon): Promise<Partage>;
  /** Garde des entrées entières (venues du compte), sauf celles dont le lien est déjà là ou qui sont invalides. */
  garder(l: readonly Partage[]): Promise<void>;
  modifier(id: string, patch: Patch): Promise<Partage | null>;
  retirer(id: string): Promise<void>;
  /**
   * Retraits faits ici et pas encore écrits dans le coffre du compte (PG-2, campagne d'essais du
   * 6 décembre) : la clé (cleDe) de chaque entrée retirée, gardée CHIFFRÉE comme les entrées (la
   * clé est un fragment de lien secret). La fusion avec le coffre les applique avant d'importer :
   * une entrée retirée ne revient plus au rechargement.
   */
  retraits(): Promise<string[]>;
  noterRetraits(cles: readonly string[]): Promise<void>;
  oublierRetraits(cles: readonly string[]): Promise<void>;
};
/** Retraits en attente gardés au plus (les plus anciens partent d'abord). */
export const RETRAITS_MAX = 500;
const RETRAITS = "retraits";

function idAuHasard(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const aad = (id: string) => new TextEncoder().encode(AAD + id);

/**
 * Scellé de la liste de « Salons » (salons-cle.ts) vu du stockage : `actif` (retour et nom de
 * salon jamais écrits en clair), `sceller` et `ouvrir` par K_L, en mémoire seulement une fois la
 * personne confirmée par sa passkey (null avant : un salon rejoint pendant ce temps est gardé sans
 * retour ni nom, et complété à la confirmation, par sa page si elle est encore ouverte, sinon par
 * le coffre privé du compte).
 */
export type Sceau = {
  actif(): boolean;
  sceller(clair: Uint8Array): Promise<Scelle | null>;
  ouvrir(s: Scelle): Promise<Uint8Array | null>;
};

/**
 * Ouvre la liste. `backend` null ou toute erreur (IndexedDB absent ou refusé, clé impossible à
 * écrire, WebCrypto absent) : null. `persist` : demandé une fois, au premier ajout (le navigateur
 * est prié de ne pas effacer ce stockage quand la place manque) ; refus ou erreur sans effet.
 */
export async function ouvrirPartages(deps: { backend: Backend | null; now?: () => number; serveur?: () => number | null; persist?: () => Promise<unknown>; sceau?: () => Sceau | null }): Promise<Partages | null> {
  const now = deps.now ?? Date.now;
  const serveur = deps.serveur ?? (() => null);
  const b = deps.backend;
  if (b === null) return null;
  let demande = false;
  const persister = () => {
    if (demande || !deps.persist) return;
    demande = true;
    void deps.persist().catch(() => undefined);
  };
  let key: CryptoKey;
  try {
    key = await b.key(await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    // Écriture d'essai : un stockage en lecture seule ou plein se voit tout de suite.
    await b.setFlag("essai", undefined);
  } catch {
    return null;
  }

  /** Retour et nom d'un salon scellés si le sceau est actif ; sinon gardés tels quels. */
  async function corpsScelle(p: Partage): Promise<Partage> {
    const v = deps.sceau?.();
    if (!estSalon(p) || !v?.actif()) {
      // Scellé encore fermé (clé absente) : gardé tel quel, jamais perdu.
      if (p.scelle && !p.retour && p.nom === "") return p;
      const { scelle: _s, ...q } = p;
      return q;
    }
    // Rien de neuf à sceller (entrée scellée encore fermée : le scellé reste tel quel ; ni retour
    // ni nom : rien à cacher, écrite sans scellé, pour que le coffre la complète).
    if (!p.retour && p.nom === "") return p;
    const clair = new TextEncoder().encode(JSON.stringify({ nom: p.nom, retour: p.retour ?? null }));
    const scelle = await v.sceller(clair).catch(() => null);
    clair.fill(0);
    const { retour: _r, scelle: ancien, ...q } = p;
    // Liste pas encore confirmée : rien en clair ; l'ancien scellé (s'il y en a un) reste.
    if (!scelle) return { ...q, nom: "", ...(ancien ? { scelle: ancien } : {}) };
    return { ...q, nom: "", scelle };
  }
  /** Ouvre le scellé si K_L est en mémoire (sinon l'entrée reste sans retour ni nom). */
  async function ouvrirScelle(p: Partage): Promise<Partage> {
    const v = deps.sceau?.();
    if (!p.scelle || !v) return p;
    const clair = await v.ouvrir(p.scelle).catch(() => null);
    if (!clair) return p;
    try {
      const o = JSON.parse(new TextDecoder().decode(clair)) as Record<string, unknown>;
      const q = nettoyer({ ...p, nom: o.nom, retour: o.retour ?? undefined });
      return q ?? p;
    } catch {
      return p;
    } finally {
      clair.fill(0);
    }
  }

  async function sceller(p0: Partage): Promise<void> {
    const p = await corpsScelle(p0);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const { id, ...corps } = p;
    const pt = new TextEncoder().encode(JSON.stringify(corps));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(id) }, key, pt));
    pt.fill(0);
    await b!.put(id, { iv, ct });
  }
  async function ouvrir(id: string, r: Rec | undefined): Promise<Partage | null> {
    try {
      if (!ID.test(id) || !(r?.iv instanceof Uint8Array) || !(r.ct instanceof Uint8Array)) return null;
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: aad(id) }, key, r.ct));
      const v = JSON.parse(new TextDecoder().decode(pt)) as Record<string, unknown>;
      pt.fill(0);
      const p = nettoyer({ ...v, id });
      return p && (await ouvrirScelle(p));
    } catch {
      return null;
    }
  }
  async function tout(): Promise<Partage[]> {
    const t = serveur();
    const out: Partage[] = [];
    let cleRelue = false;
    for (const [id, r] of await b!.all()) {
      let p = await ouvrir(id, r);
      // Base refaite par un autre onglet (déconnexion puis connexion) : c'est la clé d'ici qui est périmée.
      if (p === null && !cleRelue) {
        cleRelue = true;
        key = await b!.key(key);
        p = await ouvrir(id, r);
      }
      // Illisible (clé perdue, enregistrement abîmé) ou fini depuis 7 jours : retiré.
      if (p === null || perime(p, t)) await b!.del(id).catch(() => undefined);
      else out.push(p);
    }
    return out;
  }

  // Lecture puis écriture : une à la fois, pour qu'une entrée retirée entre les deux ne revienne pas.
  let file: Promise<unknown> = Promise.resolve();
  function enSerie<T>(f: () => Promise<T>): Promise<T> {
    const p = file.then(f);
    file = p.catch(() => undefined);
    return p;
  }

  const s: Partages = {
    liste: async () => trier(await tout(), now()),
    async get(id) {
      const p = await ouvrir(id, await b.get(id));
      return p && !perime(p, serveur()) ? p : null;
    },
    ajouter: (n) => enSerie(async () => {
      const t = now();
      const p = nettoyer({
        retour: n.retour,
        lien: n.lien,
        id: idAuHasard(),
        sorte: n.sorte,
        origine: "local",
        gestion: n.gestion,
        invitation: n.invitation ?? "",
        nom: n.nom ?? "",
        taille: n.taille ?? 0,
        elements: n.elements ?? 0,
        creeLe: n.creeLe,
        echeance: n.echeance,
        ouvertures: n.ouvertures ?? 0,
        ouverturesMax: n.ouverturesMax ?? 0,
        etat: "actif",
        vuLe: Math.min(t, n.creeLe),
        finLe: 0,
        detruitIci: false,
      });
      if (p === null) throw new Error("entree_invalide");
      const meme = (await tout()).find((x) => cleDe(x) === cleDe(p));
      if (meme) return meme;
      await sceller(p);
      // Gardé de nouveau ici (partage reçu rouvert après un retrait) : le retrait en attente tombe.
      await oublier([cleDe(p)]).catch(() => undefined);
      persister();
      return p;
    }),
    garder: (l) => enSerie(async () => {
      const la = new Set((await tout()).flatMap((p) => [p.id, cleDe(p)]));
      for (const x of l) {
        const p = nettoyer(x);
        if (p === null || la.has(p.id) || la.has(cleDe(p))) continue;
        await sceller(p);
        la.add(p.id).add(cleDe(p));
      }
    }),
    modifier: (id, patch) => enSerie(async () => {
      const old = await s.get(id);
      if (!old) return null;
      const salon = estSalon(old);
      const { retour, ...reste } = patch;
      const p = nettoyer({
        ...old,
        ...reste,
        id: old.id,
        sorte: old.sorte,
        origine: old.origine,
        gestion: old.gestion,
        lien: old.lien,
        invitation: old.sorte === "salon" && patch.invitation !== undefined ? patch.invitation : old.invitation,
        nom: salon && patch.nom !== undefined ? patch.nom : old.nom,
        retour: salon && retour !== undefined ? (retour ?? undefined) : old.retour,
      });
      if (p === null) throw new Error("entree_invalide");
      // Retour oublié (salon fini, exclu) : le scellé part avec lui.
      if (retour === null) delete p.scelle;
      await sceller(p);
      return p;
    }),
    retirer: (id) => enSerie(async () => void (await b.del(id))),
    retraits: lireRetraits,
    noterRetraits: (cles) => enSerie(async () => {
      const l = (await lireRetraits()).filter((k) => !cles.includes(k));
      // Sans doublon, même dans un seul appel (la même carte supprimée deux fois avant le réseau).
      await ecrireRetraits([...l, ...new Set(cles.filter((k) => k !== ""))].slice(-RETRAITS_MAX));
    }),
    oublierRetraits: (cles) => enSerie(() => oublier(cles)),
  };

  // Retraits en attente : un seul réglage chiffré (même clé, donnée associée à part).
  const aadRetraits = new TextEncoder().encode(AAD + "#" + RETRAITS);
  async function lireRetraits(): Promise<string[]> {
    try {
      const r = (await b!.flag(RETRAITS)) as Rec | undefined;
      if (!(r?.iv instanceof Uint8Array) || !(r.ct instanceof Uint8Array)) return [];
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: aadRetraits }, key, r.ct));
      const v = JSON.parse(new TextDecoder().decode(pt)) as unknown;
      pt.fill(0);
      return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && /^#[A-Za-z0-9_-]{43,44}$/.test(k)) : [];
    } catch {
      return [];
    }
  }
  async function oublier(cles: readonly string[]): Promise<void> {
    if (cles.length === 0) return;
    const l = await lireRetraits();
    const reste = l.filter((k) => !cles.includes(k));
    if (reste.length !== l.length) await ecrireRetraits(reste);
  }
  async function ecrireRetraits(l: readonly string[]): Promise<void> {
    if (l.length === 0) return b!.setFlag(RETRAITS, undefined);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const pt = new TextEncoder().encode(JSON.stringify(l));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aadRetraits }, key, pt));
    pt.fill(0);
    await b!.setFlag(RETRAITS, { iv, ct });
  }
  return s;
}
