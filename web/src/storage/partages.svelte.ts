// État de « Partages » et « Salons » pour les écrans (pages /shares et /rooms, « Lien prêt », « Salon
// prêt ») et pour la synchronisation du compte (account/session.svelte.ts). Deux modes (D42-73,
// décision du propriétaire du 3 décembre) :
// - « compte » (session du compte gardée sur l'appareil) : base IndexedDB PARTAGES_DB, cache du
//   coffre privé ; partages envoyés et reçus (D42-75), salons créés et rejoints. « Se déconnecter » l'EFFACE en entier (elle
//   revient du coffre à la reconnexion) ; au chargement sans session, elle est effacée aussi
//   (restes d'une version précédente, onglet fermé sans se déconnecter).
// - « onglet » (sans compte) : partages envoyés SEULEMENT, jamais un salon ni un partage reçu ; entrées dans
//   sessionStorage (ongletBackend), effacées à la fermeture de l'onglet ; à la connexion, elles
//   passent dans le compte.
// Le mode est donné par la coque ou la session (passerSansCompte, passerAuCompte, quitterCompte) ;
// avant, lectures et écritures attendent. Mémoire dans la démo (origine partagée de GitHub Pages :
// rien n'y est écrit) ; indisponible → `statut: "indisponible"`, et « Lien prêt » montre alors le
// lien de gestion. Une simple visite ne crée rien ; lire la liste ne fait aucune requête ; le
// suivi en direct passe par partages-relecture.ts (page affichée et visible).
import { getDemo } from "../app/demo-hooks";
import { heureServeur } from "../heure-serveur";
import { TITLE_MAX } from "../limits";
import { destroyShare, watchShares } from "../index";
import { idbBackend, memoryBackend, ongletBackend, type Backend } from "./idb";
import { PARTAGES_DB, PARTAGES_ONGLET, PARTAGES_ONGLET_DB, cleDe, estActif, estSalon, fragmentInvitation, fragmentRecu, ouvrirPartages, type NouveauPartage, type Partage, type Partages, type Retour, type Sceau, type Sorte } from "./partages";
import { patchDetruit, relecteur, type ErreurRelecture, type Relecteur } from "./partages-relecture";
import { cleListe, oublierCleListe } from "./cle-liste";
import { ouvrirEntree, scellerEntree } from "./salons-cle";

/** Avec un compte ouvert sur l'appareil, ou sans (D42-73). */
export type Mode = "compte" | "onglet";

export const mesPartages = $state({
  /** « attente » : pas encore connu (restauration de la session en cours). */
  mode: "attente" as "attente" | Mode,
  statut: "attente" as "attente" | "lecture" | "pret" | "indisponible",
  liste: [] as Partage[],
  /** Dernière surveillance échouée, par identifiant : l'entrée garde son dernier état connu. */
  erreurs: {} as Record<string, ErreurRelecture>,
  /**
   * « Supprimer » échoué, par identifiant (PG-8, campagne d'essais du 6 décembre) : dit sur la
   * carte, à part de l'état non relu (« Pas supprimé »), jusqu'au prochain essai.
   */
  echecs: {} as Record<string, ErreurRelecture>,
});

/** Ajout, retrait ou mise à jour (salon : nom, retour, fin) faits sur cet appareil (synchronisation du compte). */
export type Changement = { sorte: "ajout" | "retrait" | "maj"; partage: Partage };
const auditeurs = new Set<(c: Changement) => void>();
export function surChangement(f: (c: Changement) => void): () => void {
  auditeurs.add(f);
  return () => void auditeurs.delete(f);
}
function signaler(c: Changement): void {
  for (const f of [...auditeurs])
    try {
      f(c);
    } catch {
      // un auditeur en échec ne bloque pas la liste
    }
}

function choisir(m: Mode): Backend | null {
  if (getDemo()) return memoryBackend();
  try {
    const idb = globalThis.indexedDB;
    if (m === "compte") return idb ? idbBackend(idb, PARTAGES_DB) : null;
    const ss = globalThis.sessionStorage;
    return ss ? ongletBackend(ss, idb ? idbBackend(idb, PARTAGES_ONGLET_DB) : null, PARTAGES_ONGLET) : null;
  } catch {
    return null; // accès refusé (navigation privée stricte, cadres)
  }
}
let choisis: Partial<Record<Mode, Backend | null>> = {};
const backendDe = (m: Mode): Backend | null => (m in choisis ? choisis[m]! : (choisis[m] = choisir(m)));
/** Stockage du mode courant ; null tant que le mode n'est pas connu (jamais appelé avant `modeConnu`). */
const backend = (): Backend | null => (mesPartages.mode === "attente" ? null : backendDe(mesPartages.mode));

let modeOk: () => void = () => undefined;
let modeConnu = new Promise<void>((r) => (modeOk = r));

/** Change de mode : rien de l'autre mode ne reste en mémoire ; la liste affichée est relue. */
async function basculer(m: Mode): Promise<void> {
  if (mesPartages.mode === m) return;
  mesPartages.mode = m;
  relect?.arreter();
  relect = undefined;
  ouverture = undefined;
  mesPartages.liste = [];
  mesPartages.erreurs = {};
  mesPartages.echecs = {};
  modeOk();
  if (mesPartages.statut !== "attente") await chargerPartages();
}

/**
 * Tests : remplace les stockages (null : indisponible ; `onglet` : celui sans compte, sinon en
 * mémoire) et pose le mode (« compte » par défaut) ; `undefined` : retour à la production (mode
 * inconnu jusqu'à la coque ou la session).
 */
export function configurerPartages(b: Backend | null | undefined, o: { mode?: Mode; onglet?: Backend | null } = {}): void {
  choisis = b === undefined ? {} : { compte: b, onglet: o.onglet === undefined ? memoryBackend() : o.onglet };
  oublierCleListe();
  ouverture = undefined;
  relect = undefined;
  mesPartages.statut = "attente";
  mesPartages.liste = [];
  mesPartages.erreurs = {};
  mesPartages.echecs = {};
  if (b === undefined) {
    mesPartages.mode = "attente";
    modeConnu = new Promise<void>((r) => (modeOk = r));
  } else {
    mesPartages.mode = o.mode ?? "compte";
    modeOk();
    modeConnu = Promise.resolve();
  }
}

/**
 * Aucune session de compte sur l'appareil (chargement, site sans comptes) : la base du compte est
 * effacée (restes d'une version précédente : partages et salons gardés durablement, entrées d'un
 * compte non déconnecté), puis la liste vit dans l'onglet.
 */
export async function passerSansCompte(): Promise<void> {
  if (mesPartages.mode === "compte") return quitterCompte();
  await backendDe("compte")?.drop().catch(() => undefined);
  await basculer("onglet");
}

/**
 * Session du compte gardée ou ouverte : la base du compte sert ; les partages faits sans compte
 * dans cet onglet y passent (origine « local » : la synchronisation les range dans le coffre). Un
 * envoi que la base du compte refuse reste dans l'onglet, avec son lien de gestion, et est
 * repris au chargement suivant ; « Se déconnecter » l'efface comme le reste.
 */
export async function passerAuCompte(): Promise<void> {
  if (mesPartages.mode === "compte") return;
  const o = backendDe("onglet");
  let onglet: Partages | null = null;
  let avant: Partage[] = [];
  let reste = false;
  try {
    if (o && (await o.exists())) {
      onglet = await ouvrirPartages({ backend: o, serveur: heureServeur });
      if (onglet) avant = await onglet.liste();
      else reste = true;
    }
  } catch {
    reste = true;
  }
  await basculer("compte");
  if (onglet && avant.length > 0) {
    const s = await stock();
    for (const p of avant) {
      try {
        if (p.sorte === "envoi") {
          if (!s) throw new Error("indisponible");
          await s.garder([p]);
        }
        await onglet.retirer(p.id);
      } catch {
        reste = true;
      }
    }
    if (s) await recharger(s).catch(() => undefined);
  }
  if (!reste) await o?.drop().catch(() => undefined);
}

/**
 * « Se déconnecter », session échue ou fermée ailleurs : tout ce qui appartient au compte part de
 * l'appareil (base du compte entière : partages, salons, clé de la liste) ; la liste repart vide,
 * sans compte. K_L part aussi de la mémoire (oublierCleListe).
 */
export async function quitterCompte(): Promise<void> {
  relect?.arreter();
  relect = undefined;
  ouverture = undefined;
  oublierCleListe();
  await backendDe("compte")?.drop().catch(() => undefined);
  await backendDe("onglet")?.drop().catch(() => undefined);
  if (mesPartages.mode !== "onglet") await basculer("onglet");
  else {
    mesPartages.liste = [];
    mesPartages.erreurs = {};
    mesPartages.echecs = {};
  }
}

const persister = async (): Promise<unknown> => (mesPartages.mode === "compte" ? globalThis.navigator?.storage?.persist?.() : undefined);

/**
 * Liste de « Salons » (décision du propriétaire du 6 décembre : code d'accès retiré, confirmation
 * par passkey sur Salons) : avec un compte sur l'appareil, retours et noms des salons TOUJOURS
 * scellés par K_L (cle-liste.ts, en mémoire une fois la personne confirmée par sa passkey ;
 * salons-cle.ts). Sans compte, aucun salon n'est gardé (D42-73).
 */
const sceau: Sceau = {
  actif: () => mesPartages.mode === "compte",
  sceller: async (c) => {
    const k = cleListe();
    return k ? scellerEntree(k, c) : null;
  },
  ouvrir: async (x) => {
    const k = cleListe();
    return k ? ouvrirEntree(k, x) : null;
  },
};

/** Réglage propre à l'appareil, dans la même base (clé de la liste de « Salons », salons-cle.ts) ; absent : undefined. */
export async function lireReglage(nom: string): Promise<unknown> {
  await modeConnu;
  const b = backend();
  if (!b || mesPartages.mode !== "compte") return undefined;
  try {
    if (!(await b.exists())) return undefined;
    return await b.flag(nom);
  } catch {
    return undefined;
  }
}
export async function ecrireReglage(nom: string, v: unknown): Promise<boolean> {
  const s = await stock();
  if (!s) return false;
  try {
    await backend()!.setFlag(nom, v);
    return true;
  } catch {
    return false;
  }
}

let ouverture: Promise<Partages | null> | undefined;
/** Ouvre en créant au besoin (clé, base) : seulement pour écrire. Un échec n'est pas gardé. */
function stock(): Promise<Partages | null> {
  return (ouverture ??= modeConnu
    .then(() => ouvrirPartages({ backend: backend(), serveur: heureServeur, persist: persister, sceau: () => sceau }))
    .catch(() => null)
    .then((s) => {
      if (s === null) ouverture = undefined;
      return s;
    }));
}
/** Ouvre sans rien créer ; « absent » : aucune base encore sur cet appareil. */
async function lireSansCreer(): Promise<Partages | null | "absent"> {
  await modeConnu;
  if (ouverture) return ouverture;
  const b = backend();
  if (!b) return null;
  try {
    if (!(await b.exists())) return "absent";
  } catch {
    return null;
  }
  return stock();
}

async function recharger(s: Partages): Promise<void> {
  mesPartages.liste = await s.liste();
}

/** Lecture locale (aucune requête). */
export async function chargerPartages(): Promise<void> {
  if (mesPartages.statut === "attente") mesPartages.statut = "lecture";
  const s = await lireSansCreer();
  if (s === "absent") {
    mesPartages.liste = [];
    mesPartages.statut = "pret";
    return;
  }
  if (!s) return void (mesPartages.statut = "indisponible");
  try {
    await recharger(s);
    mesPartages.statut = "pret";
  } catch {
    mesPartages.statut = "indisponible";
  }
}

/** Écran qui compte les discussions sans montrer la liste : lue si elle ne l'est pas encore. */
export const lireListeGardee = (): void => void (mesPartages.mode === "compte" && mesPartages.statut === "attente" && chargerPartages());

/**
 * « Lien prêt », « Salon prêt » : garde le partage (lien de gestion et mesures ; jamais le lien de
 * partage ni le mot de passe). Rend l'identifiant, ou null si l'appareil ne peut rien garder.
 */
export async function garderPartage(n: NouveauPartage): Promise<string | null> {
  await modeConnu;
  // Sans compte : jamais un salon (créer un salon exige un compte).
  if (n.sorte !== "envoi" && mesPartages.mode !== "compte") return null;
  const s = await stock();
  if (!s) {
    mesPartages.statut = "indisponible";
    return null;
  }
  try {
    const p = await s.ajouter(n);
    await recharger(s);
    mesPartages.statut = "pret";
    signaler({ sorte: "ajout", partage: p });
    return p.id;
  } catch {
    return null;
  }
}

/**
 * Avec un compte : retrait noté sur l'appareil (chiffré) avant d'être fait, jusqu'à ce que le
 * coffre ne garde plus l'entrée (PG-2) ; sans compte, rien (aucun coffre).
 */
async function noterRetraits(s: Partages, ps: readonly Partage[]): Promise<void> {
  if (mesPartages.mode !== "compte" || ps.length === 0) return;
  await s.noterRetraits(ps.map(cleDe)).catch(() => undefined);
}

/** « Retirer de la liste » : sur cet appareil (et dans le compte) ; le partage n'est pas détruit. */
export async function retirerPartage(id: string): Promise<void> {
  const s = await stock();
  if (!s) return;
  const p = await s.get(id).catch(() => null);
  if (p) await noterRetraits(s, [p]);
  await s.retirer(id).catch(() => undefined);
  delete mesPartages.erreurs[id];
  delete mesPartages.echecs[id];
  await recharger(s).catch(() => undefined);
  if (p) signaler({ sorte: "retrait", partage: p });
}

/** Retraits pas encore écrits dans le coffre (clés des entrées, PG-2) ; aucune base : []. */
export async function retraitsEnAttente(): Promise<string[]> {
  const s = await lireSansCreer();
  if (!s || s === "absent") return [];
  return s.retraits().catch(() => []);
}
/** Retraits désormais absents du coffre : plus à appliquer. */
export async function oublierRetraits(cles: readonly string[]): Promise<void> {
  if (cles.length === 0) return;
  const s = await lireSansCreer();
  if (!s || s === "absent") return;
  await s.oublierRetraits(cles).catch(() => undefined);
}

/**
 * « Effacer l'historique » (Mes partages, Mes salons ; 28 novembre) : retire de la liste les
 * entrées TERMINÉES de la sorte donnée (détruites ou échues), sur cet appareil et dans le compte ;
 * les entrées en cours restent. Rien n'est détruit sur le serveur (une entrée terminée n'y existe
 * plus). Rend le nombre d'entrées retirées.
 */
export async function retirerTermines(sorte: Sorte, now = heureServeur() ?? Date.now()): Promise<number> {
  const s = await stock();
  if (!s) return 0;
  const finis = (await s.liste().catch(() => [] as Partage[])).filter((p) => p.sorte === sorte && !estActif(p, now));
  await noterRetraits(s, finis);
  for (const p of finis) {
    await s.retirer(p.id).catch(() => undefined);
    delete mesPartages.erreurs[p.id];
    signaler({ sorte: "retrait", partage: p });
  }
  await recharger(s).catch(() => undefined);
  return finis.length;
}

/** « Supprimer » sur « Lien prêt » : l'entrée du même partage est notée détruite. */
export async function noterDetruit(id: string): Promise<void> {
  const s = await stock();
  if (!s) return;
  await s.modifier(id, patchDetruit(Date.now())).catch(() => undefined);
  await recharger(s).catch(() => undefined);
}

let relect: Relecteur | undefined;
async function relecteurPret(): Promise<Relecteur | null> {
  const s = await stock();
  if (!s) return null;
  return (relect ??= relecteur(s, {
    surveiller: (suivis, signal) => watchShares(suivis.map((x) => ({ manage: x.gestion, opensUsed: x.opensUsed, state: x.state })), location.origin, signal),
    detruire: (g) => destroyShare(g, location.origin),
    now: () => Date.now(),
    visible: () => document.visibilityState === "visible",
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    change: () => {
      void stock().then((st) => {
        if (st && relect) mesPartages.erreurs = relect.erreurs();
        return st ? recharger(st) : undefined;
      });
    },
  }));
}

/** Arrêts demandés : un suivi encore en préparation à ce moment-là ne part pas. */
let arrets = 0;
/** Affichage de « Mes partages » (page visible) : suit les envois actifs en direct jusqu'à arreterRelecture. */
export async function relirePartages(): Promise<void> {
  if (mesPartages.liste.length === 0) return; // rien à suivre : aucune base ouverte ni créée
  const a = arrets;
  const r = await relecteurPret();
  if (!r || a !== arrets) return;
  await r.suivre();
}
export function arreterRelecture(): void {
  arrets++;
  relect?.arreter();
}

/**
 * Réseau revenu (événement `online`, PG-8) : les messages « connexion impossible » partent tout
 * de suite et la surveillance repart (elle les redit si le serveur reste injoignable).
 */
export async function repriseReseau(): Promise<void> {
  relect?.oublierErreurs();
  mesPartages.erreurs = {};
  await relirePartages();
}

/**
 * « Supprimer » : détruit le partage pour tout le monde, par le lien de gestion de la carte
 * AFFICHÉE (PG-15) : le serveur est toujours appelé, même si l'entrée a quitté la base entre-temps.
 * Rend vrai si c'est fait (réponse du serveur) ; sinon l'échec est gardé dans `echecs`.
 */
export async function detruirePartage(p: Pick<Partage, "id" | "sorte" | "gestion">): Promise<boolean> {
  const r = await relecteurPret();
  const s = await stock();
  if (!r || !s) {
    mesPartages.echecs[p.id] = "serveur";
    return false;
  }
  const e = await r.detruire(p);
  if (e) mesPartages.echecs[p.id] = e;
  else {
    delete mesPartages.echecs[p.id];
    delete mesPartages.erreurs[p.id];
  }
  await recharger(s).catch(() => undefined);
  return e === null;
}

/** Envois en cours de la liste (suppression du compte, PG-10) : lecture locale, aucune requête. */
export async function envoisEnCours(now = heureServeur() ?? Date.now()): Promise<Partage[]> {
  return (await tousLesPartages()).filter((p) => p.sorte === "envoi" && p.gestion !== "" && estActif(p, now));
}

/**
 * Suppression du compte avec « Supprimer aussi mes N partages en cours » (décision du
 * propriétaire du 6 décembre, campagne d'essais n° 10) : chaque envoi en cours est détruit
 * depuis CET appareil, par son lien de gestion gardé (POST /api/manage/destroy, comme
 * « Supprimer »), AVANT la suppression du compte. Un partage déjà absent compte comme supprimé.
 * Rend le nombre d'échecs (réseau, serveur) : 0 si tout est supprimé.
 */
export async function detruireEnvoisEnCours(now?: number): Promise<number> {
  const l = await envoisEnCours(now);
  if (l.length === 0) return 0;
  const r = await relecteurPret();
  if (!r) return l.length;
  let echecs = 0;
  for (const p of l) if ((await r.detruire(p)) !== null) echecs++;
  return echecs;
}

// ---------- Salons créés et rejoints (D42-69) ----------

/** Écritures des salons l'une après l'autre (une fin ne passe jamais avant l'entrée qui la précède). */
let file: Promise<unknown> = Promise.resolve();
function enFile(f: () => Promise<void>): Promise<void> {
  const r = file.then(f, f);
  file = r.catch(() => undefined);
  return r;
}

/**
 * Salon où la personne est entrée (créateur : `gestion` donné, entrée « salon » ; sinon « rejoint »,
 * identifiée par le lien d'invitation par lequel elle est entrée). Garde le nom et le retour d'un
 * clic ; met à jour une entrée existante. Créateur : une entrée « rejoint » du même lien part (il
 * a retrouvé ses droits). Rien n'est gardé si l'appareil ne peut rien garder.
 */
export function memoriserSalon(o: { gestion?: string; invitation: string; invitationActuelle?: string; nom: string; retour: Retour; echeance: number; creeLe?: number }): Promise<void> {
  return enFile(() => memoriserMaintenant(o));
}
async function memoriserMaintenant(o: Parameters<typeof memoriserSalon>[0]): Promise<void> {
  await modeConnu;
  // Sans compte : aucun salon gardé, ni retour d'un clic (D42-73).
  if (mesPartages.mode !== "compte") return;
  const s = await stock();
  if (!s) return;
  try {
    const tous = await s.liste();
    const createur = o.gestion !== undefined;
    const cle = createur ? cleDe({ gestion: o.gestion! }) : fragmentInvitation(o.invitation);
    const deja = tous.find((p) => p.sorte === (createur ? "salon" : "rejoint") && cleDe(p) === cle);
    const echeance = Math.round(o.echeance);
    if (deja) {
      const p = await s.modifier(deja.id, { nom: o.nom, retour: o.retour, echeance, ...(createur && o.invitationActuelle ? { invitation: o.invitationActuelle } : {}) });
      if (p && (deja.nom !== p.nom || JSON.stringify(deja.retour) !== JSON.stringify(p.retour) || deja.invitation !== p.invitation || deja.echeance !== p.echeance)) signaler({ sorte: "maj", partage: p });
    } else {
      const p = await s.ajouter({ sorte: createur ? "salon" : "rejoint", gestion: o.gestion ?? "", invitation: createur ? (o.invitationActuelle ?? o.invitation) : o.invitation, nom: o.nom, creeLe: o.creeLe ?? Date.now(), echeance, retour: o.retour });
      signaler({ sorte: "ajout", partage: p });
    }
    if (createur) {
      const f = fragmentInvitation(o.invitation);
      for (const r of tous.filter((p) => p.sorte === "rejoint" && cleDe(p) === f)) {
        await noterRetraits(s, [r]);
        await s.retirer(r.id).catch(() => undefined);
        signaler({ sorte: "retrait", partage: r });
      }
    }
    await recharger(s).catch(() => undefined);
  } catch {
    // stockage plein ou refusé : le salon marche sans la liste
  }
}

/**
 * Fin d'un salon vue de l'intérieur : détruit ou échu (« Terminé », retour oublié) ; exclu ou
 * parti (« Quitter ») : l'entrée « rejoint » part de la liste (un salon créé reste, terminé pour
 * lui : il ne peut plus y revenir).
 */
export function finirSalon(o: { gestion?: string; invitation: string }, raison: "detruit" | "expire" | "parti"): Promise<void> {
  return enFile(() => finirMaintenant(o, raison));
}
async function finirMaintenant(o: { gestion?: string; invitation: string }, raison: "detruit" | "expire" | "parti"): Promise<void> {
  const s = await lireSansCreer();
  if (!s || s === "absent") return;
  try {
    const cle = o.gestion !== undefined ? cleDe({ gestion: o.gestion }) : fragmentInvitation(o.invitation);
    const p = (await s.liste()).find((x) => estSalon(x) && cleDe(x) === cle);
    if (!p) return;
    if (raison === "parti" && p.sorte === "rejoint") {
      await noterRetraits(s, [p]);
      await s.retirer(p.id);
      signaler({ sorte: "retrait", partage: p });
    } else {
      const t = Date.now();
      const q = await s.modifier(p.id, { retour: null, ...(raison === "parti" ? {} : { etat: raison, finLe: t, vuLe: t }) });
      if (q) signaler({ sorte: "maj", partage: q });
    }
    await recharger(s).catch(() => undefined);
  } catch {
    // rien
  }
}

/** Entrée d'un salon (créé ou rejoint) à rouvrir par ce lien d'invitation, avec son retour ; sinon null. */
export async function retourPour(invitation: string, now = Date.now()): Promise<Partage | null> {
  const f = fragmentInvitation(invitation);
  if (!f) return null;
  const s = await lireSansCreer();
  if (!s || s === "absent" || mesPartages.mode !== "compte") return null;
  const l = await s.liste().catch(() => [] as Partage[]);
  return l.find((p) => estSalon(p) && p.retour && estActif(p, now) && fragmentInvitation(p.invitation) === f) ?? null;
}

/**
 * Salon rechargé avant la confirmation (décision du propriétaire du 6 décembre, campagne d'essais) :
 * vrai si la liste de « Salons » est FERMÉE dans cette page (K_L absente) et qu'un salon actif de
 * ce lien d'invitation y est gardé sans retour lisible (retour scellé, ou à reprendre du coffre
 * privé) : la confirmation par passkey peut le rendre. Lecture locale seulement.
 */
export async function retourFermePour(invitation: string, now = Date.now()): Promise<boolean> {
  if (cleListe()) return false;
  const f = fragmentInvitation(invitation);
  if (!f) return false;
  const s = await lireSansCreer();
  if (!s || s === "absent" || mesPartages.mode !== "compte") return false;
  const l = await s.liste().catch(() => [] as Partage[]);
  return l.some((p) => estSalon(p) && !p.retour && estActif(p, now) && fragmentInvitation(p.invitation) === f);
}

/**
 * Lien de gestion gardé pour cette invitation (point 20, 4 décembre) : le créateur qui ouvre son
 * propre lien d'invitation sur cet appareil (sans retour gardé : pas encore entré, ou liste
 * verrouillée) reprend sa place de créateur au lieu d'entrer une seconde fois. Rien n'est envoyé
 * au serveur de plus que ce que le lien de gestion collé envoie déjà (J_gestion). null : aucun.
 */
export async function gestionPour(invitation: string, now = Date.now()): Promise<string | null> {
  const f = fragmentInvitation(invitation);
  if (!f) return null;
  const s = await lireSansCreer();
  if (!s || s === "absent" || mesPartages.mode !== "compte") return null;
  const l = await s.liste().catch(() => [] as Partage[]);
  const p = l.find((q) => q.sorte === "salon" && q.gestion !== "" && estActif(q, now) && fragmentInvitation(q.invitation) === f);
  return p ? p.gestion.slice(p.gestion.lastIndexOf("#")) : null;
}

/**
 * Liste ouverte par la passkey (K_L en mémoire ; décision du propriétaire du 6 décembre) :
 * - salon dont le scellé ne s'ouvre pas avec cette K_L (K_L neuve : passkey sans PRF, autre
 *   passkey, première confirmation, ancien code d'accès) : le scellé, illisible pour de bon, part ;
 *   retour et nom reviennent ensuite du coffre privé du compte (sync.ts `completer`, par
 *   session.svelte.ts refaireSalonsDepuisCoffre) ;
 * - salon encore gardé en clair (écrit avant cette version, sans code d'accès) : scellé maintenant.
 * Rien sans K_L en mémoire. Rend le nombre d'entrées touchées. Aucune requête.
 */
export async function resceller(): Promise<number> {
  if (!cleListe()) return 0;
  const s = await lireSansCreer();
  if (!s || s === "absent") return 0;
  let n = 0;
  for (const p of await s.liste()) {
    if (!estSalon(p)) continue;
    if (p.scelle && !p.retour && p.nom === "") await s.modifier(p.id, { retour: null }).catch(() => null);
    else if (!p.scelle && (p.retour || p.nom !== "")) await s.modifier(p.id, {}).catch(() => null);
    else continue;
    n++;
  }
  await recharger(s).catch(() => undefined);
  return n;
}

/** Relit la liste (ouverte ou fermée : retours et noms visibles ou non). */
export async function relireListe(): Promise<void> {
  const s = await lireSansCreer();
  if (!s || s === "absent") return;
  await recharger(s).catch(() => undefined);
}

// ---------- Partages reçus (D42-75) ----------

/** Page « /s » : la session est-elle encore gardée sur l'appareil (relu avant chaque écriture) ? */
let sessionIci: (() => Promise<boolean>) | null = null;

/**
 * Page « /s » (s.html) : elle ne charge pas le compte (aucune requête du compte depuis la page
 * d'un partage) ; le mode vient d'une lecture LOCALE (une session est-elle gardée sur cet
 * appareil, account/persist.ts). Rien n'est effacé ni migré ici (la coque de l'application le fait
 * à son chargement). Les reçus écrits ici (origine « local ») entrent dans le coffre à la
 * prochaine ouverture de session de l'application, par l'écriture différée (sync.ts).
 */
export async function modePageDuLien(session: () => Promise<boolean>): Promise<void> {
  sessionIci = session;
  const compte = await session().catch(() => false);
  await basculer(compte ? "compte" : "onglet");
}

/** Ce que l'écran d'ouverture sait d'un partage ouvert avec succès (jamais le mot de passe). */
export type Recu = { lien: string; nom: string; taille: number; elements: number; echeance: number; restantes: number };

/**
 * Lien de gestion d'un partage ENVOYÉ depuis ce compte ou cet onglet, retrouvé par son lien de
 * partage (5 décembre 2026, décision du propriétaire) : l'expéditeur qui ouvre son propre lien y
 * entre sans compter d'ouverture (serveur : share/createur.go ; le mot de passe reste demandé).
 * Rien n'est envoyé au serveur de plus que ce que « Partages » envoie déjà (S_gestion). null :
 * aucun (envoi d'avant le 5 décembre, autre appareil sans compte, liste absente).
 */
export async function gestionDuPartage(lien: string, now = Date.now()): Promise<string | null> {
  const f = fragmentRecu(lien);
  if (!f) return null;
  const s = await lireSansCreer();
  if (!s || s === "absent") return null;
  const l = await s.liste().catch(() => [] as Partage[]);
  const p = l.find((q) => q.sorte === "envoi" && q.lien !== undefined && estActif(q, now) && fragmentRecu(q.lien) === f);
  return p ? p.gestion : null;
}

/**
 * Partage ouvert avec succès (déverrouillage, retour) : AVEC un compte connecté seulement, gardé
 * dans « Partages », onglet « Reçus » (coffre du compte, écriture différée) ; déjà là : son dernier
 * état connu (ouvertures restantes, échéance) est mis à jour ICI seulement (aucune écriture du
 * coffre : l'état n'est pas synchronisé, chaque appareil garde son dernier passage). Sans compte :
 * rien. Aucune requête.
 */
export function memoriserRecu(o: Recu): Promise<void> {
  return enFile(() => memoriserRecuMaintenant(o));
}
async function memoriserRecuMaintenant(o: Recu): Promise<void> {
  await modeConnu;
  if (mesPartages.mode !== "compte") return;
  const f = fragmentRecu(o.lien);
  if (!f) return;
  // Déconnecté entre-temps (autre onglet) : rien n'est écrit.
  if (sessionIci && !(await sessionIci().catch(() => false))) return;
  const s = await stock();
  if (!s) return;
  try {
    const t = Date.now();
    const deja = (await s.liste()).find((p) => p.sorte === "recu" && cleDe(p) === f);
    const restantes = Number.isSafeInteger(o.restantes) && o.restantes >= 0 ? o.restantes : 0;
    const echeance = Math.round(o.echeance);
    if (deja) await s.modifier(deja.id, { ouvertures: restantes, echeance, vuLe: t, etat: "actif", finLe: 0 });
    else {
      const nom = [...o.nom].length <= TITLE_MAX && !/[\u0000-\u001f\u007f-\u009f]/.test(o.nom) ? o.nom : "";
      const p = await s.ajouter({ sorte: "recu", gestion: "", lien: o.lien, nom, taille: Math.max(0, Math.round(o.taille)), elements: Math.max(0, Math.round(o.elements)), creeLe: t, echeance, ouvertures: restantes });
      signaler({ sorte: "ajout", partage: p });
    }
    await recharger(s).catch(() => undefined);
  } catch {
    // stockage plein ou refusé : le partage s'ouvre sans la liste
  }
}

/**
 * Partage reçu introuvable au retour (détruit, échu, effacé) : son entrée passe « Terminé » (ici
 * seulement), jamais créée. Aucune requête.
 */
export function finirRecu(lien: string): Promise<void> {
  return enFile(async () => {
    const f = fragmentRecu(lien);
    if (!f || mesPartages.mode !== "compte") return;
    const s = await lireSansCreer();
    if (!s || s === "absent") return;
    try {
      const t = Date.now();
      const p = (await s.liste()).find((x) => x.sorte === "recu" && cleDe(x) === f);
      if (!p || !estActif(p, t)) return;
      await s.modifier(p.id, { etat: "detruit", finLe: t, vuLe: t });
      await recharger(s).catch(() => undefined);
    } catch {
      // rien
    }
  });
}

// ---------- Compte (account/session.svelte.ts) ----------

/** Toutes les entrées (lecture locale) ; aucune base : []. */
export async function tousLesPartages(): Promise<Partage[]> {
  const s = await lireSansCreer();
  if (!s || s === "absent") return [];
  return s.liste().catch(() => []);
}

/** Entrées venues du coffre privé du compte (origine « compte ») : gardées, sans signal. */
export async function importerPartages(list: readonly Partage[]): Promise<void> {
  if (list.length === 0) return;
  const s = await stock();
  if (!s) return;
  await s.garder(list).catch(() => undefined);
  await recharger(s).catch(() => undefined);
}

/** Salons gardés ici sans retour : complétés par celui du coffre (sync.ts `completer`), sans signal. */
export async function completerPartages(list: readonly Partage[]): Promise<void> {
  if (list.length === 0) return;
  const s = await lireSansCreer();
  if (!s || s === "absent") return;
  for (const p of list) await s.modifier(p.id, { nom: p.nom, retour: p.retour ?? null }).catch(() => null);
  await recharger(s).catch(() => undefined);
}

/** Retire des entrées (retirées du compte ailleurs), sans signal. */
export async function retirerPartages(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const s = await lireSansCreer();
  if (!s || s === "absent") return;
  for (const id of ids) await s.retirer(id).catch(() => undefined);
  await recharger(s).catch(() => undefined);
}

/** Données de cet appareil effacées (suppression du compte) : toute la liste, clé comprise, des deux modes. */
export async function effacerPartages(): Promise<void> {
  await backendDe("compte")?.drop();
  await backendDe("onglet")?.drop();
  if (!getDemo()) {
    const idb = globalThis.indexedDB;
    if (idb) await idbBackend(idb, PARTAGES_ONGLET_DB).drop().catch(() => undefined);
  }
  oublierCleListe();
  ouverture = undefined;
  relect = undefined;
  mesPartages.liste = [];
  mesPartages.erreurs = {};
  mesPartages.echecs = {};
}
