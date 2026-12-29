// Le compte sur cet appareil (conception 2026-11-22-compte-passkey-design.md §3, §5, §9 ;
// conception du compte §9, §10, §21.2 pour ce qu'elle ne remplace pas). Seul
// détenteur du jeton de session et de K_compte (règle de §37.3, source-rules.test.ts) ; les
// écrans n'importent que ce module, derrière __COMPTES__.
// - Passkey : navigator.credentials seulement dans navigateur.ts (via webauthn.ts), avec des options chargées AVANT
//   le clic (preparerInscription, preparerConnexion, preparerReauth, preparerAjout : Safari annule
//   une cérémonie précédée d'une requête). Ni la sortie PRF, ni la clé de récupération R, ni
//   K_compte ne partent : seulement les enveloppes (60 octets), A_r (route recup), v_r.
// - K_compte s'ouvre par une enveloppe PRF de la passkey (toutes essayées), sinon par la clé
//   locale de l'appareil (persist.ts), sinon par la clé de récupération, demandée une fois avec
//   la raison à l'écran (jamais de repli silencieux, §5.5). Obtenue autrement que par une
//   enveloppe alors qu'une sortie PRF existe : enveloppe réparée (reparation.ts) ; sinon la clé
//   reste gardée sur l'appareil (persist.ts).
// - Session toujours gardée sur l'appareil (persist.ts, chiffrée), jusqu'à « Se déconnecter »
//   (décision du propriétaire du 2 décembre, D42-65 : plus de case « Rester connecté »).
// - Deux coffres (vaults.ts), chiffrés par des clés tirées de K_compte : profil (pseudo, photo,
//   langue, réglages, pass) et privé (liens, salons). Le service ne lit ni l'un ni l'autre.
//   L'écriture du coffre privé après un événement de partage ou de salon est différée de 2 à 12
//   min, tirées au hasard (§37.11 A-G2).
// - Pseudo : règle et p_canon du module du salon (src/salon/engine.ts), chargé seulement ici.
// - Déconnexion : le serveur oublie la session (au mieux) ; l'appareil efface la base de
//   persist.ts (session gardée ET clé locale), K_compte et le clair des coffres.
// - « Mes partages » de l'appareil (sync.ts, D42-30) : fusion avec le coffre privé à l'ouverture,
//   puis chaque ajout ou retrait part dans l'écriture différée. Déconnexion, session échue, ou
//   démarrage sans session gardée : les entrées venues du compte sont retirées de l'appareil
//   (§37.11 A-G8) ; celles créées ici restent.
import { jetonsRestantsLocal } from "../paiement/disponibles";
import * as api from "./api";
import * as paiementApi from "../paiement/api";
import { marquerRanges, synchroniserPass } from "./pass";
import { netParDefaut, type Ceremonie, type Net, type Preuve } from "./api";
import { aleatoire32, clesDuCompte, enveloppePrf, enveloppeRecup, ouvrirEnveloppesPrf, ouvrirRecup, type ClesCompte } from "./keys";
import { creerCoffre, ouvrir, priveDeJson, priveEnJson, priveVide, profilDeJson, profilEnJson, REGLAGES_DEFAUT, sceller, VERROU_DEFAUT, type Coffre, type CoffrePrive, type Profil, type ReglageVerrou, type Sorte, type ThemeCompte } from "./vaults";
import { lienPasskey, lienSession, nomAppareil, ouvrirEtiquette, scellerEtiquette } from "./device";
import { ecrireReglageVerrou as ecrireReglageVerrouGarde, effacer, idbDuNavigateur, lire, lireCle, lireGens, lireReglageVerrou, sauver, sauverCle, sauverGens } from "./persist";
import { reparer, type Lien, type Resultat } from "./reparation";
import { defiRecup, signerAppareil } from "./appareil";
import * as listeGardee from "./liste-gardee";
import * as recupCle from "./recup";
import { creer, obtenir, optionsAssertion, optionsCreation, passkeysDisponibles, prfApresCreation, signalerInconnue, type Creation, type Parcours, type ParcoursCreation } from "./webauthn";
import { b64u, unb64u } from "../engine/pure";
import { entreePrf } from "../engine/index";
import { loadSalonEngine, type SalonEngine } from "../salon/engine";
import { accountFlag } from "../app/account-flag.svelte";
import { supprimerTout as suppression, type Progres } from "./suppression";
import { revoquer as revoquerPass } from "../paiement/api";
import { clearOpenGrant } from "../session/open-grant";
import { effacerDonneesAppareil, effacerTracesAppareil } from "../storage/appareil";
import { completerPartages, detruireEnvoisEnCours, envoisEnCours, importerPartages, mesPartages, oublierRetraits, passerAuCompte, passerSansCompte, quitterCompte, retirerPartages, retraitsEnAttente, surChangement, tousLesPartages, type Changement } from "../storage/partages.svelte";
import type { Partage } from "../storage/partages";
import { ajouterEntree, clesDuCoffre, fusionner, remplacerEntree, retirerEntree } from "./sync";
import { offresDe, passConnus, type OffreCompte } from "./offres";
import { lireEtatGarde, lirePasses, oublierPassEtJetons, retirerPassDuCompte, type PassGarde } from "../paiement/pass";
import { dateParis } from "../jour-paris";
import { heureServeur } from "../heure-serveur";
import { salonsDuJour } from "../ui/quotas";

export type { Profil, Reglages, CoffrePrive, ThemeCompte, ReglageVerrou } from "./vaults";
export { DELAIS_VERROU, REGLAGES_DEFAUT } from "./vaults";
export { CompteError, type Preuve, type EtatServeur } from "./api";
export type { Progres } from "./suppression";
export { ErreurPartages, ErreurPass } from "./suppression";
export type { OffreCompte } from "./offres";
export { passkeysDisponibles };
export { estMobile } from "./device";
export type { Parcours, ParcoursCreation };

type Bytes = Uint8Array<ArrayBuffer>;
type PseudoMoteur = Pick<SalonEngine, "pseudoValide" | "pseudoNouveau" | "cleUnicite" | "pseudoReserve">;

type Deps = {
  net: Net;
  idb: () => IDBFactory | null;
  agent: () => string;
  salon: () => Promise<PseudoMoteur>;
  /** E_prf du moteur (32 octets). */
  ePrf: () => Promise<Uint8Array>;
  /** Compte ouvert ici, vu par la coque (en-tête, menu, onglets ; app/account-flag.svelte.ts). */
  signalerOuvert: (ouvert: boolean) => void;
  /** Lance `f` dans `ms` ; rend l'annulation. */
  planifier: (ms: number, f: () => void) => () => void;
  /** « Mes partages » de l'appareil (storage/partages.svelte.ts). */
  partages: PartagesAppareil;
  /** Suppression du compte : effacement des données de l'appareil, si demandé. */
  effacerAppareil: () => Promise<void>;
  /** Suppression du compte : révocation de chaque pass (paiement/api.ts, sans session). */
  paiement: {
    revoquer: (p: Uint8Array<ArrayBuffer>) => Promise<"ok" | "erreur">;
  };
  /** Veille des pass pas encore rangés dans le coffre (« Pass et compte ») : lance `f` dans `ms`. */
  planifierPass: (ms: number, f: () => void) => () => void;
  maintenant: () => number;
  /** Heure du serveur, null tant qu'elle est inconnue. */
  serveur: () => number | null;
  /** RP ID des passkeys (hôte du site) : signalUnknownCredential. */
  rpId: () => string;
};

/** Ce que la session voit de « Mes partages » sur l'appareil. */
export type PartagesAppareil = {
  lister(): Promise<Partage[]>;
  importer(ps: readonly Partage[]): Promise<void>;
  retirer(ids: readonly string[]): Promise<void>;
  /**
   * Modes de la liste (D42-73) : session du compte gardée ou ouverte (base du compte ; les
   * partages faits sans compte dans l'onglet y passent) ; aucune session (base du compte effacée,
   * liste dans l'onglet) ; déconnexion (tout ce qui vient du compte part de l'appareil).
   */
  auCompte(): Promise<void>;
  sansCompte(): Promise<void>;
  quitterCompte(): Promise<void>;
  ecouter(f: (c: Changement) => void): () => void;
  /** Salons gardés ici sans retour : complétés par le coffre (D42-69, D42-70). */
  completer?(ps: readonly Partage[]): Promise<void>;
  /** Retraits faits ici pas encore écrits dans le coffre (PG-2) : clés des entrées. */
  retraits?(): Promise<string[]>;
  oublierRetraits?(cles: readonly string[]): Promise<void>;
  /** Suppression du compte (décision n° 10 du 6 décembre) : nombre d'envois en cours, et leur destruction (rend les échecs). */
  envoisEnCours?(): Promise<number>;
  detruireEnCours?(): Promise<number>;
};

const defaut = (): Deps => ({
  net: netParDefaut(),
  idb: idbDuNavigateur,
  agent: () => globalThis.navigator?.userAgent ?? "",
  salon: loadSalonEngine,
  ePrf: entreePrf,
  signalerOuvert: (v) => void (accountFlag.connected = v),
  planifier: (ms, f) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  },
  partages: { lister: tousLesPartages, importer: importerPartages, retirer: retirerPartages, auCompte: passerAuCompte, sansCompte: passerSansCompte, quitterCompte, ecouter: surChangement, completer: completerPartages, retraits: retraitsEnAttente, oublierRetraits, envoisEnCours: async () => (await envoisEnCours()).length, detruireEnCours: () => detruireEnvoisEnCours() },
  effacerAppareil: effacerDonneesAppareil,
  paiement: { revoquer: (p) => revoquerPass(p) },
  planifierPass: (ms, f) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  },
  maintenant: () => Date.now(),
  serveur: heureServeur,
  rpId: () => globalThis.location?.hostname ?? "",
});
let deps: Deps = defaut();

/** Tests : remplace les accès au réseau, au stockage, à l'horloge et aux moteurs. */
export function configurerCompte(d: Partial<Deps>): void {
  deps = { ...deps, ...d };
}

// --- État visible des écrans -----------------------------------------------------------------

class EtatCompte {
  /** absent : aucune session ; verrouille : session gardée, coffres en cours d'ouverture ; ouvert. */
  etat = $state<"absent" | "verrouille" | "ouvert">("absent");
  profil = $state.raw<Profil | undefined>(undefined);
  prive = $state.raw<CoffrePrive | undefined>(undefined);
  /**
   * Bandeau de §12.4 : coffre illisible, ou plus ancien que celui déjà vu sur cet appareil (« coffre_recule »,
   * D42-43 ; décision du propriétaire du 6 décembre, campagne d'essais, n° 12 : bloqué et expliqué,
   * rien n'est effacé ni fusionné, sortie par « Se déconnecter »).
   */
  erreur = $state.raw<"coffre_illisible" | "coffre_recule" | undefined>(undefined);
  /**
   * Session fermée par le serveur (401 : « Déconnecter tous les autres appareils », échéance,
   * bannissement) : la page de connexion le dit (campagne d'essais du 6 décembre, COMPTE-7 et 22).
   * En mémoire seulement ; remis à faux à l'ouverture suivante.
   */
  sessionFermee = $state(false);
  /** Session ouverte par la clé de récupération, pas encore renouvelée (Q10 : bandeau). */
  recupere = $state(false);
  /**
   * Nouvel appareil (D42-119) : connexion en attente de l'accord de l'appareil connu, ou de `fin`
   * (secondes Unix, minuit UTC) ; null sinon.
   */
  attente = $state.raw<{ fin: number } | null>(null);
  /** Appareil connu (D42-119) : demande d'un nouvel appareil à accepter ou refuser, ou acceptée et pas encore entrée (GET /api/account). */
  demande = $state.raw<api.EtatServeur["demande"]>(null);
  /** Les données s'ouvrent ici grâce à une clé gardée sur l'appareil (§5.5 : dit à l'écran). */
  cleLocale = $state(false);
  /** Le compte vient d'être supprimé depuis cette page : l'écran de fin reste affiché. */
  supprime = $state(false);
  /** Réglage du verrou d'ouverture (coffre de profil ; avant sa lecture, copie de l'appareil). */
  verrou = $state.raw<ReglageVerrou>(VERROU_DEFAUT);
  /**
   * Session gardée sur l'appareil, même si sa réouverture a échoué faute de réseau : le verrou
   * d'ouverture tient alors (la liste du compte se lit depuis le cache). Faux après oubli ou déconnexion.
   */
  sessionGardee = $state(false);
}
export const account = new EtatCompte();

// --- Secrets en mémoire ----------------------------------------------------------------------

type Ouverte = {
  jeton: string;
  h: Bytes;
  kCompte: Bytes;
  cles: ClesCompte;
  /** Passkey liée à la session (connexion, réauthentification), ou null (clé de récupération). */
  credId: Bytes | null;
  profil: Coffre<Profil>;
  prive: Coffre<CoffrePrive>;
};
let ouverte: Ouverte | null = null;
/**
 * Compte les oublis de l'appareil (déconnexion ou session échue, ici ou dans un autre onglet) : ce
 * qui a commencé avant n'écrit plus rien.
 */
let oublis = 0;

/** Cérémonie chargée d'avance (5 min au serveur ; refaite au-delà de 4 min 30). */
type Prete = Ceremonie & { recue: number };
const VALIDITE_MS = 270_000;
let inscription: (Prete & { ePrf: Uint8Array }) | null = null;
let connexionPrete: Prete | null = null;
let reauthPrete: Prete | null = null;
/** Confirmation de la liste de « Salons » (décision du propriétaire du 6 décembre). */
let salonsPrete: Prete | null = null;
let ajoutPret: Prete | null = null;
let ePrfCache: Uint8Array | null = null;
let salonCharge: PseudoMoteur | null = null;

/** Inscription en cours, passkey créée : rien n'existe encore côté serveur. */
// incertaine : inscription/fin est en vol, ou s'est finie sans réponse lisible (coupure, 5xx) : le
// compte existe peut-être déjà avec cette passkey ; elle n'est alors jamais signalée inconnue
// au gestionnaire (abandonnerInscription), qui la supprimerait.
// enVol, abandonnee : page quittée pendant « Terminer » ; rien n'est effacé avant la fin de l'envoi.
type Creee = { etape: string; h: Bytes; c: Creation; parcours: ParcoursCreation; prf: Bytes | null; affiche: string; pCanon: string; profil: Profil; kCompte: Bytes; r: Bytes; texte: string; incertaine?: boolean; enVol?: boolean; abandonnee?: boolean };
let creee: Creee | null = null;
/** Ajout de passkey en cours (deuxième geste attendu pour la sortie PRF). */
let ajoutEnCours: { etape: string; c: Creation; nom: string; parcours: ParcoursCreation; incertaine?: boolean } | null = null;
/**
 * Nouvel appareil en attente (D42-119) : jeton de device/wait et ce qu'il faut pour finir la
 * connexion à l'arrivée (sortie PRF de la passkey, ou KEK_r de la clé), en mémoire seulement.
 */
let enAttente: { jeton: string; sorte: "passkey"; a: { prf: Bytes | null } } | { jeton: string; sorte: "cle"; kekR: Bytes } | null = null;
/** Connexion par passkey dont les données ne s'ouvrent pas ici : clé de récupération attendue. */
let cleAttendue: { ouv: api.Ouverture; prf: Bytes | null } | null = null;
/** Nouvelle clé de récupération montrée, pas encore enregistrée. */
let nouvelleCle: { r: Bytes; texte: string } | null = null;
/** Écriture différée du coffre privé (§37.11 A-G2) et écoute de « Mes partages ». */
let attente: { patches: ((p: CoffrePrive) => CoffrePrive)[]; annuler: () => void } | null = null;
let arreterEcoute: (() => void) | null = null;
/** Veille des pass (veillerPass) : annulation. */
let arreterVeille: (() => void) | null = null;
/** Suppression du compte envoyée, réponse perdue : un 401 dit alors qu'elle est faite, et ceci vide l'appareil. */
let suppressionEnvoyee: (() => Promise<void>) | null = null;

const fraiche = (p: Prete | null): p is Prete => p !== null && deps.maintenant() - p.recue < VALIDITE_MS;

function oublierEtapes(): void {
  creee?.kCompte.fill(0);
  creee?.r.fill(0);
  creee?.prf?.fill(0);
  cleAttendue?.prf?.fill(0);
  nouvelleCle?.r.fill(0);
  if (enAttente?.sorte === "passkey") enAttente.a.prf?.fill(0);
  if (enAttente?.sorte === "cle") enAttente.kekR.fill(0);
  account.attente = null;
  creee = cleAttendue = nouvelleCle = ajoutEnCours = enAttente = null;
  inscription = connexionPrete = reauthPrete = ajoutPret = salonsPrete = null;
}

/** Efface tout ce que la page tient du compte (ce que fait aussi un rechargement). */
function oublierMemoire(): void {
  attente?.annuler();
  attente = null;
  arreterEcoute?.();
  arreterEcoute = null;
  arreterVeille?.();
  arreterVeille = null;
  ouverte?.kCompte.fill(0);
  ouverte = suppressionEnvoyee = null;
  oublierEtapes();
  account.etat = "absent";
  // La coque (« Mon compte », « Déconnexion ») suit l'état, par tous les chemins : déconnexion
  // ici ou dans un autre onglet (ecouterAutresOnglets n'appelait que oublierMemoire), session échue.
  deps.signalerOuvert(false);
  account.profil = account.prive = account.erreur = undefined;
  account.recupere = false;
  account.demande = null;
  account.cleLocale = false;
  account.verrou = VERROU_DEFAUT;
  account.sessionGardee = false;
  pseudoInvite = pseudoDu = null;
}
/** Tests : simule un rechargement de la page. */
export const _oublierMemoire = oublierMemoire;

const illisibles = new Set(["coffre_illisible", "coffre_recule", "coffre_version", "enveloppe_invalide"]);
const marquer = (e: Error) => void (account.erreur = e.message === "coffre_recule" ? "coffre_recule" : "coffre_illisible");

/** Session échue (401) : l'appareil oublie la session ; coffre illisible : signalé à l'écran. */
async function garde<T>(f: () => Promise<T>): Promise<T> {
  const avant = oublis;
  try {
    return await f();
  } catch (e) {
    if (avant !== oublis) throw e;
    if (e instanceof api.CompteError && e.status === 401) await (suppressionEnvoyee ?? oublierFermee)();
    else if (e instanceof Error && illisibles.has(e.message)) marquer(e);
    throw e;
  }
}

/** Session fermée par le serveur : oubliée sur l'appareil, et dite sur la page de connexion. */
async function oublierFermee(): Promise<void> {
  await oublierAppareil();
  account.sessionFermee = true;
}

async function oublierAppareil(): Promise<void> {
  oublis++;
  oublierMemoire();
  const idb = deps.idb();
  // Une écriture en cours ne revient pas après l'effacement.
  await ecritures;
  if (idb) await effacer(idb).catch(() => undefined);
  // Partages et salons du compte : effacés de l'appareil (ils reviennent du coffre, D42-73).
  await deps.partages.quitterCompte().catch(() => undefined);
  if (idb) await retirerPassDuCompte(idb).catch(() => 0);
  // Audit du 5 décembre : les preuves de membre des salons (jeton, K_maître_s, S_gestion) et les
  // retours sur les partages ouverts partent aussi ; ils ne servaient qu'aux listes effacées
  // ci-dessus, et la personne suivante sur cet appareil n'en hérite pas.
  await effacerTracesAppareil();
}

/**
 * « Partages » de l'appareil ↔ coffre privé tel que la session le tient (sync.ts) : à
 * l'ouverture, et au retour sur l'onglet après une relecture du coffre (PG-9). Les retraits faits
 * ici et pas encore écrits (PG-2) sont appliqués avant tout import. Au mieux : un échec est
 * rattrapé par la prochaine fusion.
 */
async function fusionnerAvecCoffre(o: Ouverte): Promise<void> {
  const h = deps.partages;
  try {
    const local = await h.lister();
    const retraits = (await h.retraits?.().catch(() => [] as string[])) ?? [];
    if (ouverte !== o) return;
    const r = fusionner(local, o.prive.valeur, deps.maintenant(), retraits, deps.serveur());
    if (r.retirer.length > 0) await h.retirer(r.retirer);
    if (r.importer.length > 0) await h.importer(r.importer);
    if (r.completer.length > 0) await h.completer?.(r.completer);
    // Partages reçus ouverts sur la page « /s » (D42-75) et entrées créées ici depuis moins de
    // 12 min (PG-3), salons changés ici et pas encore écrits : écriture différée, comme un ajout ici.
    for (const p of r.differer) void ecrirePrive((c) => remplacerEntree(c, p), { differe: true }).catch(() => undefined);
    // Sur 409, la fusion est refaite sur le coffre relu.
    if (r.coffre !== null && ouverte === o) await ecrireTout(o, [(p) => fusionner(local, p, deps.maintenant(), retraits, deps.serveur()).coffre ?? p]);
  } catch {
    // Liste illisible ou coffre refusé : la prochaine fusion rattrape.
  }
}

/**
 * « Se déconnecter » : ce que l'appareil garde et que le coffre n'a pas (envoi fait dans un autre
 * onglet, salon changé avant un rechargement) part avec l'écriture qui précède l'effacement.
 */
async function ajouterReste(o: Ouverte): Promise<void> {
  const local = await deps.partages.lister();
  const retraits = (await deps.partages.retraits?.()) ?? [];
  const patch = (c: CoffrePrive) => {
    const r = fusionner(local, c, deps.maintenant(), retraits, deps.serveur());
    return r.differer.reduce(remplacerEntree, r.coffre ?? c);
  };
  if (ouverte === o && patch(o.prive.valeur) !== o.prive.valeur) await ecrirePrive(patch, { differe: true });
}

/** Retraits en attente (PG-2) que le coffre écrit ne garde plus : oubliés sur l'appareil. */
async function retraitsEcrits(c: CoffrePrive): Promise<void> {
  const h = deps.partages;
  if (!h.retraits || !h.oublierRetraits) return;
  const l = await h.retraits().catch(() => [] as string[]);
  if (l.length === 0) return;
  const restent = clesDuCoffre(c);
  await h.oublierRetraits(l.filter((k) => !restent.has(k))).catch(() => undefined);
}

/**
 * À l'ouverture (la coque le sait déjà, ouvrirSession) : « Mes partages » de l'appareil et
 * les listes du coffre privé sont fusionnés (sync.ts ; entrées d'un ancien format des listes
 * `recus` et `rejoints` retirées), puis chaque ajout ou retrait fait ici part dans l'écriture différée ;
 * enfin le pass des offres. Au mieux : un échec laisse la session ouverte, la prochaine connexion
 * refusionne.
 */
async function synchroniser(o: Ouverte): Promise<void> {
  const h = deps.partages;
  arreterEcoute?.();
  arreterEcoute = h.ecouter((c) => {
    if (ouverte !== o) return;
    const f = (p: CoffrePrive) => (c.sorte === "ajout" ? ajouterEntree(p, c.partage) : c.sorte === "maj" ? remplacerEntree(p, c.partage) : retirerEntree(p, c.partage));
    void ecrirePrive(f, { differe: true }).catch(() => undefined);
  });
  await fusionnerAvecCoffre(o);
  // Pass des offres payantes (conception du paiement §6.2, §6.4) : appareil ↔ coffre privé ; un
  // pass pas encore rangé (écriture refusée, réseau) est réessayé par veillerPass.
  let manquent = 0;
  try {
    manquent = await rangerPass(o);
  } catch {
    manquent = 1;
  }
  veillerPass(o, manquent > 0 ? VEILLE_ECHEC_MS : VEILLE_MS);
}

/** Pass : 1 min après un échec, sinon toutes les 5 min tant que la session est ouverte. */
const VEILLE_ECHEC_MS = 60_000;
const VEILLE_MS = 300_000;

/**
 * Présente d'abord au serveur les pass de l'appareil (lierPass), puis range dans le coffre ceux
 * qui n'y sont pas, sauf ceux que le serveur a refusés parce qu'ils appartiennent à un autre
 * compte (n° 14 : jamais copiés dans ce coffre, retirés s'ils y sont) ou qu'il n'a pas encore pu
 * vérifier (réseau : réessayés à la veille) ; range ici ceux du coffre (présentés à leur tour),
 * puis marque `compte` ceux que le coffre confirme. Rend le nombre encore à ranger.
 */
async function rangerPass(o: Ouverte): Promise<number> {
  const idb = deps.idb();
  if (!idb || ouverte !== o) return 0;
  const avant = await lierPass(o, idb);
  if (ouverte !== o) return 0;
  const ecartes = { refuses: passAutres.get(o), attente: avant.attente };
  const patch = await synchroniserPass(idb, o.prive.valeur, ecartes);
  if (patch && ouverte === o) await ecrireTout(o, [patch]);
  // Pass venus du coffre sur cet appareil : présentés eux aussi (déjà faits : sautés).
  const apres = ouverte === o ? await lierPass(o, idb) : { attente: new Set<string>() };
  const erreur = avant.erreur ?? apres.erreur;
  if (erreur !== undefined) throw erreur;
  return ouverte === o ? marquerRanges(idb, o.prive.valeur, { refuses: passAutres.get(o), attente: avant.attente }) : 0;
}

/** Pass déjà présentés au serveur pendant cette session (une fois chacun). */
const passLies = new WeakMap<Ouverte, Set<string>>();
/** Pass refusés pendant cette session parce qu'ils appartiennent à un autre compte (n° 14). */
const passAutres = new WeakMap<Ouverte, Set<string>>();

/**
 * Rattache au compte, sur le serveur, chaque pass payé de l'appareil (D42-61, décision du
 * propriétaire) : le serveur garde son empreinte, pour le révoquer si le compte est banni ou
 * supprimé. Une fois par pass et par session ; une commande en attente n'est pas encore un pass.
 * Pass inconnu du serveur (404) : rien n'est gardé, pas de nouvel essai dans cette session ;
 * autre erreur (réseau) : rendue dans `attente` avec la première erreur, réessayé à la veille
 * suivante. Pass déjà rattaché à un autre compte (409 `pass_autre_compte`, décision du
 * propriétaire du 6 décembre, campagne d'essais, n° 14 : un pass reste pour toujours au premier
 * compte) : pas de nouvel essai, retenu (passAutres) pour ne jamais le copier dans le coffre de
 * ce compte et le dire à l'écran.
 */
async function lierPass(o: Ouverte, idb: IDBFactory): Promise<{ attente: Set<string>; erreur?: unknown }> {
  let faits = passLies.get(o);
  if (!faits) passLies.set(o, (faits = new Set()));
  const attente = new Set<string>();
  let erreur: unknown;
  for (const g of await lirePasses(idb)) {
    if (g.enAttente || ouverte !== o) continue;
    const k = b64u(g.pass);
    if (faits.has(k)) continue;
    try {
      await garde(() => api.lierPass(deps.net, o.jeton, g.pass));
      faits.add(k);
    } catch (e) {
      if (e instanceof api.CompteError && e.code === "not_found") faits.add(k);
      else if (e instanceof api.CompteError && e.code === "pass_autre_compte") {
        faits.add(k);
        let autres = passAutres.get(o);
        if (!autres) passAutres.set(o, (autres = new Set()));
        autres.add(k);
      } else {
        attente.add(k);
        erreur ??= e;
      }
    }
  }
  return { attente, erreur };
}

/**
 * Veille (lecture locale seulement tant qu'il n'y a rien à ranger) : un pass payé pendant la
 * session (retour de paiement, commande confirmée plus tard) ou dont l'écriture a échoué est rangé
 * dans le compte dès que possible, jusqu'à ce qu'il y soit : jamais d'offre payée hors du compte
 * pendant qu'il est ouvert.
 */
function veillerPass(o: Ouverte, ms: number): void {
  arreterVeille?.();
  arreterVeille = deps.planifierPass(ms, () => {
    if (ouverte !== o) return;
    void rangerPass(o)
      .then((n) => n, () => 1)
      .then((n) => ouverte === o && veillerPass(o, n > 0 ? VEILLE_ECHEC_MS : VEILLE_MS));
  });
}

/** Écritures dans la base du compte, l'une après l'autre ; `oublierAppareil` attend la dernière. */
let ecritures: Promise<void> = Promise.resolve();
function ecrireAppareil(f: () => Promise<void>): Promise<void> {
  ecritures = ecritures.then(f).catch(() => undefined);
  return ecritures;
}

const memoriser = (o: Ouverte): Promise<void> => ecrireAppareil(() => sauverSession(o));
async function sauverSession(o: Ouverte): Promise<void> {
  const idb = deps.idb();
  // Session oubliée entre-temps (déconnexion ici ou dans un autre onglet) : jamais réécrite.
  if (!idb || ouverte !== o) return;
  // Autre compte que celui gardé sur l'appareil : la clé de la liste de « Salons » gardée part.
  const avant = await lire(idb).catch(() => null);
  if (avant && (avant.h.length !== o.h.length || avant.h.some((x, i) => x !== o.h[i]))) await listeGardee.effacer(idb).catch(() => undefined);
  avant?.kCompte.fill(0);
  if (ouverte !== o) return;
  // Plus grands gen vus (D42-43) : retour en arrière refusé à la connexion suivante.
  await sauverGens(idb, o.h, { genProfil: o.profil.gen, genPrive: o.prive.gen }).catch(() => undefined);
  if (ouverte !== o) return;
  await sauver(idb, { jeton: o.jeton, h: o.h, kCompte: o.kCompte, credId: o.credId, parRecup: account.recupere, genProfil: o.profil.gen, genPrive: o.prive.gen }).catch(() => undefined);
}

function transport(jeton: string, sorte: Sorte) {
  return {
    lire: () => api.lireCoffre(deps.net, jeton, sorte),
    ecrire: (ifGen: number, blob: Bytes) => api.ecrireCoffre(deps.net, jeton, sorte, ifGen, blob),
  };
}

type Source<T> = { blob: Uint8Array; gen: number } | { relire: number } | { valeur: T; gen: number };

function retenirGen(idb: IDBFactory, h: Uint8Array, sorte: Sorte, g: number): Promise<void> {
  const gens = sorte === "profil" ? { genProfil: g, genPrive: 0 } : { genProfil: 0, genPrive: g };
  const avant = oublis;
  return ecrireAppareil(async () => {
    if (avant === oublis) await sauverGens(idb, h, gens);
  });
}

/** Ouvre la session : coffres déjà lus, à relire (`relire`) ou déjà en clair (`valeur`). */
async function ouvrirSession(s: { jeton: string; h: Bytes; kCompte: Bytes; credId: Bytes | null; recupere: boolean; cleLocale: boolean; restauree?: boolean; profil: Source<Profil>; prive: Source<CoffrePrive> }): Promise<void> {
  const avant = oublis;
  const cles = await clesDuCompte(s.kCompte);
  // Coffres donnés par le serveur à la connexion : jamais plus anciens que les derniers vus sur
  // cet appareil pour ce compte (D42-43 ; sans base, ou autre compte : aucun contrôle).
  const idb = deps.idb();
  const vus = idb ? await lireGens(idb, s.h).catch(() => null) : null;
  const coffre = async <T>(sorte: Sorte, src: Source<T>, versJson: (v: T) => Bytes, deJson: (b: Uint8Array) => T, vide: T) => {
    const dejaVu = vus ? (sorte === "profil" ? vus.genProfil : vus.genPrive) : 0;
    // Session gardée (« relire ») : son gen n'est réécrit qu'à memoriser ; le plus grand gen vu
    // compte aussi (COMPTE-1 et 2 : une écriture faite depuis, puis un ancien coffre servi au
    // rechargement, était acceptée et la fusion effaçait des salons).
    const gen = "relire" in src ? Math.max(src.relire, dejaVu) : src.gen;
    if ("blob" in src && src.gen < dejaVu) throw new Error("coffre_recule");
    const valeur = "valeur" in src ? src.valeur : "blob" in src ? deJson(await ouvrir(sorte, cles[sorte], s.h, src.blob, src.gen)) : vide;
    // Chaque gen authentifié plus grand est retenu tout de suite, avant toute fusion (D42-43).
    const surGen = idb ? (g: number) => retenirGen(idb, s.h, sorte, g) : undefined;
    const c = creerCoffre<T>({ sorte, cle: cles[sorte], h: s.h, transport: transport(s.jeton, sorte), versJson, deJson, valeur, gen, surGen });
    if ("relire" in src) await c.relire();
    return c;
  };
  let profil: Coffre<Profil>, prive: Coffre<CoffrePrive>;
  try {
    [profil, prive] = await Promise.all([
      coffre<Profil>("profil", s.profil, profilEnJson, profilDeJson, undefined as unknown as Profil),
      coffre<CoffrePrive>("prive", s.prive, priveEnJson, priveDeJson, priveVide()),
    ]);
  } catch (e) {
    if (!s.restauree) void revoquer(s.jeton);
    throw e;
  }
  if (avant !== oublis || (s.restauree && ouverte)) {
    s.kCompte.fill(0);
    if (!s.restauree) void revoquer(s.jeton);
    throw new Error("session_oubliee");
  }
  oublierMemoire();
  account.sessionFermee = false;
  account.sessionGardee = true;
  ouverte = { jeton: s.jeton, h: s.h, kCompte: s.kCompte, cles, credId: s.credId, profil, prive };
  recenteDepuis = s.restauree ? null : deps.maintenant();
  account.profil = profil.valeur;
  account.prive = prive.valeur;
  retenirReglage(idb, s.h, profil.valeur.reglages.verrou ?? VERROU_DEFAUT);
  account.etat = "ouvert";
  deps.signalerOuvert(true); // avec l'état, ni avant ni après (la barre du bas suit l'état)
  // Clé de la liste de « Salons » gardée et verrou d'ouverture : dans le même tour que l'état
  // « ouvert », pour que ni la carte « Confirmez que c'est vous » ni l'écran ne paraissent un instant.
  for (const f of [...ouvertures])
    try {
      f(s.restauree === true);
    } catch {
      // un auditeur en échec n'empêche pas l'ouverture
    }
  account.supprime = false;
  account.recupere = s.recupere;
  account.cleLocale = s.cleLocale;
  const o = ouverte;
  await memoriser(o);
  // Passkey qui n'ouvre pas les données ici : l'appareil garde K_compte (§5.5).
  if (s.cleLocale && !s.restauree) await garderCle(o);
  if (ouverte !== o) throw new Error("session_oubliee");
  await deps.partages.auCompte().catch(() => undefined);
  if (ouverte !== o) throw new Error("session_oubliee");
  await synchroniser(o);
  // Compte d'avant le rappel (aucun mois connu) : le compte à rebours des 6 mois part d'ici.
  if (o.prive.valeur.cleVerifiee === undefined && ouverte === o) void noterCleVerifiee({ differe: false }).catch(() => undefined);
}

async function etiquette(cle: CryptoKey, h: Uint8Array, lien: Uint8Array, nom?: string): Promise<Bytes> {
  return scellerEtiquette(cle, h, lien, nom ?? nomAppareil(deps.agent()));
}

/**
 * Nom d'appareil de la session, au mieux (K_etiquette n'est connue qu'après la réponse) : lié à
 * son sid (CETQ2), lu dans la liste des sessions (« courante »).
 */
async function nommerSession(o: Ouverte): Promise<void> {
  try {
    const moi = (await api.sessions(deps.net, o.jeton)).find((s) => s.courante);
    if (!moi) return;
    const e = await etiquette(o.cles.etiquette, o.h, lienSession(unb64u(moi.sid)));
    await api.etiquetterSession(deps.net, o.jeton, e);
  } catch {
    // au mieux : la session reste « sans nom »
  }
}

async function salon(): Promise<PseudoMoteur> {
  return (salonCharge ??= await deps.salon());
}
async function ePrf(): Promise<Uint8Array> {
  return (ePrfCache ??= await deps.ePrf());
}

/** Pseudo affiché et p_canon ; réservé : Error("pseudo_reserve"). `regle` : un pseudo de compte choisi maintenant, sinon « pseudoValide ». */
type RegleDuPseudo = "pseudoNouveau" | "pseudoValide";
function pseudoCanonDe(s: PseudoMoteur, p: string, regle: RegleDuPseudo = "pseudoNouveau"): { affiche: string; pCanon: string } {
  const affiche = s[regle](p);
  const pCanon = s.cleUnicite(affiche);
  if (s.pseudoReserve(pCanon)) throw new Error("pseudo_reserve");
  return { affiche, pCanon };
}
async function pseudoCanon(p: string, regle?: RegleDuPseudo): Promise<{ affiche: string; pCanon: string }> {
  return pseudoCanonDe(await salon(), p, regle);
}

// --- Saisie (écrans) ----------------------------------------------------------------------------

/**
 * Vérifie sur l'appareil, sans requête, le pseudo saisi : pseudo_longueur, pseudo_caracteres,
 * pseudo_reserve. Objet vide : rien à redire.
 */
export async function verifierSaisie(s: { pseudo?: string }): Promise<Partial<Record<"pseudo", string>>> {
  if (s.pseudo === undefined) return {};
  try {
    await pseudoCanon(s.pseudo);
    return {};
  } catch (e) {
    if (e instanceof Error) return { pseudo: e.message };
    throw e;
  }
}

// --- Inscription (§3.1, §5.2) -----------------------------------------------------------------

/**
 * Charge la cérémonie d'inscription (preuve anti-robot faite par l'écran) avant le clic, ainsi que
 * E_prf et la règle du pseudo : le clic sur « Créer avec une passkey » n'attend plus aucune requête.
 */
export async function preparerInscription(preuve: Preuve): Promise<void> {
  const [c, e] = await Promise.all([api.inscriptionDebut(deps.net, preuve), ePrf(), salon()]);
  inscription = { ...c, recue: deps.maintenant(), ePrf: e };
}

/** La cérémonie d'inscription est chargée et encore valable. */
export function inscriptionPrete(): boolean {
  return inscription !== null && fraiche(inscription);
}

/**
 * Geste « Créer avec une passkey » : navigator.credentials.create tout de suite (aucune requête
 * avant). « cle » : la clé de récupération est prête (cleAffichee) ; « second » : le gestionnaire
 * annonce PRF sans l'avoir rendu, un deuxième geste est nécessaire (deuxiemeGeste). Annulation :
 * Error("annule"), rien n'est créé. `parcours` (§19, D42-59) : « hybride » sur ordinateur (passkey
 * sur le téléphone, QR), « defaut » sur téléphone ou tablette ; jamais « cet ordinateur ».
 */
export async function creerPasskey(pseudo: string, langue: string, parcours: ParcoursCreation = "defaut"): Promise<"cle" | "second"> {
  const ins = inscription;
  if (!ins || !fraiche(ins) || !salonCharge) throw new Error("aucune_etape");
  const { affiche, pCanon } = pseudoCanonDe(salonCharge, pseudo);
  const user = ins.options.user as { id?: unknown } | undefined;
  const h = typeof user?.id === "string" ? unb64u(user.id) : new Uint8Array(0);
  if (h.length !== 16) throw new Error("reponse_invalide");
  const c = await creer(optionsCreation(ins.options, affiche, ins.ePrf, parcours));
  const profil: Profil = { pseudo: affiche, photo: null, langue, reglages: { ...REGLAGES_DEFAUT }, pass: null };
  const r = recupCle.nouvelleCle();
  creee?.kCompte.fill(0);
  creee = { etape: ins.etape, h, c, parcours, prf: c.prf, affiche, pCanon, profil, kCompte: aleatoire32(), r, texte: await recupCle.affichage(r) };
  return c.prf === null && c.prfAnnonce ? "second" : "cle";
}

/**
 * Où est la passkey de l'inscription en cours (§19) : « telephone » (autre appareil, par QR),
 * « ici » (cet appareil), d'après ce que dit le navigateur, sinon d'après le parcours demandé.
 * Lu localement, jamais envoyé ; sert à proposer « Ajouter mon téléphone » après la création.
 */
export function passkeyCreee(): "telephone" | "ici" {
  if (!creee) throw new Error("aucune_etape");
  const a = creee.c.attachement;
  if (a === "cross-platform") return "telephone";
  if (a === "platform") return "ici";
  return creee.parcours === "hybride" ? "telephone" : "ici";
}

/** Deuxième geste (§3.1, 2 bis) : la sortie PRF de la passkey créée ; faux si toujours absente. */
export async function deuxiemeGeste(): Promise<boolean> {
  const c = creee;
  if (!c) throw new Error("aucune_etape");
  c.prf = await prfApresCreation(c.c.rpId, c.c.credId, await ePrf(), c.parcours);
  return c.prf !== null;
}

/** Un envoi de « Terminer » est resté sans réponse : le compte existe peut-être avec cette passkey. */
export const inscriptionIncertaine = (): boolean => creee?.incertaine === true;

/** Texte de la clé de récupération de l'inscription en cours (montré une fois, jamais envoyé). */
export function cleAffichee(): string {
  if (!creee) throw new Error("aucune_etape");
  return creee.texte;
}

/**
 * « Terminer » (§3.1, écran 4) : enveloppes, coffres et libellés faits ici, puis inscription/fin.
 * Le compte n'existe qu'à partir d'ici. Erreur du serveur (pseudo_pris, étape échue…) :
 * l'inscription reste en cours.
 */
export async function terminerInscription(): Promise<void> {
  const c = creee;
  if (!c) throw new Error("aucune_etape");
  const h = c.h;
  c.enVol = true;
  const { aR, vR, kekR } = await recupCle.derivees(c.r);
  try {
    const cles = await clesDuCompte(c.kCompte);
    const env = c.prf ? await enveloppePrf(c.prf, h, c.c.credId, c.kCompte) : null;
    const envR = await enveloppeRecup(kekR, h, c.kCompte);
    const blobProfil = await sceller("profil", cles.profil, h, 1, profilEnJson(c.profil));
    // La clé vient d'être notée (un groupe retapé) : le compte à rebours des 6 mois part d'ici.
    const premierPrive: CoffrePrive = { ...priveVide(), cleVerifiee: moisDe(deps.maintenant()) };
    const blobPrive = await sceller("prive", cles.prive, h, 1, priveEnJson(premierPrive));
    const credEtiquette = await etiquette(cles.etiquette, h, lienPasskey(c.c.credId));
    const appareil = await signerAppareil(deps.idb(), unb64u(c.etape));
    const r = await sansIssue(c, () =>
      api.inscriptionFin(deps.net, {
        etape: c.etape,
        credential: c.c.credential,
        pCanon: c.pCanon,
        pseudo: c.affiche,
        env,
        vR,
        envR,
        blobProfil,
        blobPrive,
        persistante: true,
        etiquette: null, // posée après la création : son sid n'existe pas encore (CETQ2)
        credEtiquette,
        appareil,
      }),
    );
    if (r.h.some((x, i) => x !== h[i])) throw new Error("reponse_invalide");
    const kCompte = c.kCompte;
    const avecPrf = c.prf !== null;
    c.r.fill(0);
    c.prf?.fill(0);
    creee = null;
    inscription = null;
    await ouvrirSession({ jeton: r.session, h, kCompte, credId: c.c.credId, recupere: false, cleLocale: !avecPrf, profil: { blob: blobProfil, gen: 1 }, prive: { valeur: premierPrive, gen: 1 } });
    // Nom de la session, lié à son sid (CETQ2) : posé maintenant qu'elle existe.
    if (ouverte) await nommerSession(ouverte);
  } finally {
    aR.fill(0);
    kekR.fill(0);
    c.enVol = false;
    if (c.abandonnee && creee === c) await abandonnerInscription();
  }
}

/**
 * Inscription abandonnée après la création de la passkey (R11) : le gestionnaire l'oublie
 * (signalUnknownCredential) là où c'est possible ; vrai si c'est fait, faux si l'écran doit dire
 * de la supprimer à la main.
 */
export async function abandonnerInscription(): Promise<boolean> {
  const c = creee;
  if (c?.enVol) {
    c.abandonnee = true;
    return false;
  }
  oublierEtapes();
  if (!c) return true;
  if (c.incertaine) return false; // peut-être enregistrée : jamais retirée du gestionnaire
  return signalerInconnue(c.c.rpId, c.c.credId);
}

/**
 * f, l'envoi d'une passkey au serveur (inscription/fin, passkeys/fin) : une fin sans réponse
 * lisible (coupure, 5xx, réponse invalide) laisse l'issue incertaine ; un refus explicite (4xx)
 * ne change rien.
 */
async function sansIssue<T>(o: { incertaine?: boolean }, f: () => Promise<T>): Promise<T> {
  const avant = o.incertaine;
  o.incertaine = true;
  try {
    return await f();
  } catch (e) {
    if (e instanceof api.CompteError && e.status < 500) o.incertaine = avant;
    throw e;
  }
}

function garderCle(o: Ouverte): Promise<void> {
  const idb = deps.idb();
  return ecrireAppareil(async () => {
    if (idb && ouverte === o) await sauverCle(idb, { h: o.h, kCompte: o.kCompte });
  });
}

// --- Connexion (§3.2, §3.3, §5.3) --------------------------------------------------------------

/** Charge la cérémonie de connexion avant le clic (à l'ouverture de la page). */
export async function preparerConnexion(): Promise<void> {
  const [c] = await Promise.all([api.connexionDebut(deps.net), ePrf()]);
  connexionPrete = { ...c, recue: deps.maintenant() };
}

/**
 * Geste « Se connecter avec une passkey » : navigator.credentials.get tout de suite (cérémonie
 * chargée d'avance ; sinon chargée maintenant, ce que Safari peut refuser). « ouvert » ; ou
 * « cle_requise » : la passkey a connecté le compte mais n'ouvre pas les données sur cet appareil
 * (pas de PRF, ou sortie PRF différente) et l'appareil n'en garde aucune clé : ouvrirAvecCle.
 * `parcours` (§19) : « hybride » sur ordinateur (passkey du téléphone, QR), « local », « defaut ».
 * `preuve` : la preuve anti-robot, demandée seulement APRÈS la cérémonie (calculée en tâche de
 * fond depuis l'ouverture de l'écran) et jointe à connexion/fin : rien entre le geste et
 * navigator.credentials.get.
 */
export async function seConnecter(parcours: Parcours, preuve: () => Promise<Preuve>): Promise<"ouvert" | "cle_requise" | "attente"> {
  let c = connexionPrete;
  connexionPrete = null;
  if (!fraiche(c)) c = { ...(await api.connexionDebut(deps.net)), recue: deps.maintenant() };
  const a = await obtenir(optionsAssertion(c.options, await ePrf(), parcours));
  let ouv: api.Ouverture | api.Attente;
  try {
    const appareil = await signerAppareil(deps.idb(), unb64u(c.etape));
    ouv = await api.connexionFin(deps.net, { etape: c.etape, credential: a.credential, persistante: true, etiquette: null, appareil }, await preuve());
  } catch (e) {
    a.prf?.fill(0);
    throw e;
  }
  if ("attente" in ouv) {
    attendreAccord({ jeton: ouv.jeton, sorte: "passkey", a: { prf: a.prf } }, ouv.fin);
    return "attente";
  }
  return finirConnexion(ouv, a);
}

async function finirConnexion(ouv: api.Ouverture, a: { prf: Bytes | null }): Promise<"ouvert" | "cle_requise"> {
  const parEnveloppe = a.prf ? await ouvrirEnveloppesPrf(a.prf, ouv.h, ouv.credId, ouv.enveloppes) : null;
  let kCompte: Bytes | null = parEnveloppe;
  const idb = deps.idb();
  if (!kCompte && idb) kCompte = await lireCle(idb, ouv.h);
  if (!kCompte) {
    cleAttendue?.prf?.fill(0);
    cleAttendue = { ouv, prf: a.prf };
    return "cle_requise";
  }
  try {
    await garde(() => ouvrirSession({ jeton: ouv.session, h: ouv.h, kCompte: kCompte!, credId: ouv.credId, recupere: false, cleLocale: parEnveloppe === null, profil: { blob: ouv.blobProfil, gen: ouv.genProfil }, prive: { blob: ouv.blobPrive, gen: ouv.genPrive } }));
  } catch (e) {
    kCompte.fill(0);
    a.prf?.fill(0);
    throw e;
  }
  const o = ouverte!;
  await nommerSession(o);
  // Clé locale, sortie PRF sans enveloppe qui s'ouvre : réparation (session liée et récente).
  if (parEnveloppe === null && a.prf) {
    const res = await reparer({ h: o.h, kCompte: o.kCompte, lien: { credId: ouv.credId, prf: a.prf, enveloppes: ouv.enveloppes }, poser: (env) => api.passkeysEnveloppe(deps.net, o.jeton, env) });
    if (res === "posee" || res === "deja") account.cleLocale = false;
  }
  a.prf?.fill(0);
  return "ouvert";
}

/** Une connexion par passkey attend la clé de récupération (raison dite à l'écran). */
export function cleRequise(): boolean {
  return cleAttendue !== null;
}

/** Renonce à la clé de récupération après une connexion par passkey : la session ouverte au serveur est fermée. */
export async function annulerCle(): Promise<void> {
  const c = cleAttendue;
  cleAttendue = null;
  c?.prf?.fill(0);
  if (c) await revoquer(c.ouv.session);
}

/**
 * Clé de récupération tapée (§3.3 c, §3.4, §5.4) : contrôle local (erreurs cle_recup_*, sans
 * requête), puis recup avec A_r seulement. Après une connexion par passkey dont les données ne
 * s'ouvraient pas : reparerParCle.
 */
export async function ouvrirAvecCle(saisie: string, preuve: () => Promise<Preuve>): Promise<Resultat | "recup" | "attente"> {
  const r = await recupCle.lire(saisie);
  if (cleAttendue) return reparerParCle(cleAttendue, r);
  // Preuve anti-robot de recup, demandée après le contrôle local de la clé (une clé mal recopiée
  // ne consomme pas de défi).
  let p: Preuve;
  try {
    p = await preuve();
  } catch (e) {
    r.fill(0);
    throw e;
  }
  const { aR, kekR, vR } = await recupCle.derivees(r);
  r.fill(0);
  vR.fill(0);
  let o: api.OuvertureRecup | api.Attente;
  try {
    const appareil = await signerAppareil(deps.idb(), await defiRecup(p.altcha));
    o = await api.recup(deps.net, { aR, persistante: true, etiquette: null, appareil }, p);
  } catch (e) {
    kekR.fill(0);
    throw e;
  } finally {
    aR.fill(0);
  }
  if ("attente" in o) {
    attendreAccord({ jeton: o.jeton, sorte: "cle", kekR }, o.fin);
    return "attente";
  }
  return finirRecup(o, kekR);
}

async function finirRecup(o: api.OuvertureRecup, kekR: Bytes): Promise<"recup"> {
  let kCompte: Bytes;
  try {
    kCompte = await ouvrirRecup(kekR, o.h, o.envR);
  } catch (e) {
    void revoquer(o.session);
    throw e;
  } finally {
    kekR.fill(0);
  }
  try {
    await garde(() => ouvrirSession({ jeton: o.session, h: o.h, kCompte, credId: null, recupere: true, cleLocale: false, profil: { blob: o.blobProfil, gen: o.genProfil }, prive: { blob: o.blobPrive, gen: o.genPrive } }));
  } catch (e) {
    kCompte.fill(0);
    throw e;
  }
  await nommerSession(ouverte!);
  // La clé vient de servir : elle est donc en main (rappel des 6 mois).
  void noterCleVerifiee({ differe: false }).catch(() => undefined);
  return "recup";
}

// --- Nouvel appareil (D42-119 ; conception du compte par passkey §3.7) ---------------------------

function attendreAccord(e: NonNullable<typeof enAttente>, fin: number): void {
  annulerAttente();
  enAttente = e;
  account.attente = { fin };
}

/**
 * Nouvel appareil en attente : device/wait (l'écran l'appelle toutes les 5 s). « attente » ;
 * sinon la connexion se finit comme seConnecter ou ouvrirAvecCle. Refusée (appareil_refuse) :
 * l'attente est oubliée et l'erreur remonte.
 */
export async function verifierAttente(): Promise<"attente" | "ouvert" | "cle_requise" | "recup"> {
  const e = enAttente;
  if (!e) throw new Error("aucune_etape");
  let r: api.Ouverture | api.OuvertureRecup | api.Attente;
  try {
    r = e.sorte === "passkey" ? await api.attendre(deps.net, e.jeton, "passkey") : await api.attendre(deps.net, e.jeton, "cle");
  } catch (x) {
    if (x instanceof api.CompteError && x.code === "appareil_refuse") annulerAttente();
    throw x;
  }
  if (enAttente !== e) throw new Error("aucune_etape");
  if ("attente" in r) {
    account.attente = { fin: r.fin };
    return "attente";
  }
  enAttente = null;
  account.attente = null;
  if (e.sorte === "passkey") return finirConnexion(r as api.Ouverture, e.a);
  return finirRecup(r as api.OuvertureRecup, e.kekR);
}

let lectureDemande = false;
/** Appareil connu : demande d'un nouvel appareil relue (au démarrage, au retour dans l'app, puis toutes les 20 s, onglet visible). */
export async function lireDemande(): Promise<void> {
  if (!ouverte || lectureDemande) return;
  lectureDemande = true;
  await etatCompte().catch(() => undefined);
  lectureDemande = false;
}

/** Renonce à attendre ici (la demande reste au serveur : la même connexion refaite la retrouve). */
export function annulerAttente(): void {
  if (enAttente?.sorte === "passkey") enAttente.a.prf?.fill(0);
  if (enAttente?.sorte === "cle") enAttente.kekR.fill(0);
  enAttente = null;
  account.attente = null;
}

/**
 * Appareil connu : accepter ou refuser la demande d'un nouvel appareil. Accepter passe toujours
 * par un geste de passkey (Face ID, empreinte ou code du téléphone), même verrou d'ouverture
 * désactivé : le serveur exige une reauth de moins de 2 min, consommée par l'accord ; appeler
 * `preparerReauth` avant le geste. Refusée (sans geste) : cet appareil-là ne peut plus demander,
 * et aucune demande n'est reçue pendant 2 à 3 jours.
 */
export async function repondreDemande(accepter: boolean): Promise<void> {
  const o = ouverteOuErreur();
  if (accepter) await confirmerParPasskey();
  await garde(() => api.repondre(deps.net, o.jeton, accepter));
  account.demande = null;
}

/**
 * Clé retapée après une connexion par passkey dont les données ne s'ouvraient pas : Env_r est lue
 * par la session de la passkey et ouverte sur l'appareil (une autre clé : cle_autre_compte). Pas de
 * recup : un seul appareil par compte (13 décembre), la session qu'elle ouvrirait fermerait celle
 * de la passkey, seule à pouvoir poser l'enveloppe. L'enveloppe est réparée par cette session
 * (liée et récente), qui reste la session gardée ; si aucune enveloppe ne marche après, la clé
 * reste gardée sur l'appareil (§5.5). Pas d'alerte « Votre clé de récupération a servi »
 * (COMPTE-14).
 */
async function reparerParCle(att: { ouv: api.Ouverture; prf: Bytes | null }, r: Bytes): Promise<Resultat> {
  let envR: Bytes;
  try {
    envR = await garde(() => api.recupEnveloppe(deps.net, att.ouv.session));
  } catch (e) {
    r.fill(0);
    throw e;
  }
  const { aR, kekR, vR } = await recupCle.derivees(r);
  r.fill(0);
  aR.fill(0);
  vR.fill(0);
  let kCompte: Bytes;
  try {
    kCompte = await ouvrirRecup(kekR, att.ouv.h, envR);
  } catch {
    throw new Error("cle_autre_compte");
  } finally {
    kekR.fill(0);
  }
  cleAttendue = null;
  const res = await reparer({ h: att.ouv.h, kCompte, lien: { credId: att.ouv.credId, prf: att.prf, enveloppes: att.ouv.enveloppes }, poser: (env) => api.passkeysEnveloppe(deps.net, att.ouv.session, env) });
  att.prf?.fill(0);
  const cleLocale = res !== "posee" && res !== "deja";
  try {
    await garde(() => ouvrirSession({ jeton: att.ouv.session, h: att.ouv.h, kCompte, credId: att.ouv.credId, recupere: false, cleLocale, profil: { blob: att.ouv.blobProfil, gen: att.ouv.genProfil }, prive: { blob: att.ouv.blobPrive, gen: att.ouv.genPrive } }));
  } catch (e) {
    kCompte.fill(0);
    throw e;
  }
  await nommerSession(ouverte!);
  void noterCleVerifiee({ differe: false }).catch(() => undefined);
  return res;
}

// --- Réauthentification (session récente, 5 min) --------------------------------------------------

// Le serveur compte 5 min ; moins ici, pour que l'action commencée ait le temps de finir.
const RECENTE_MS = 180_000;
let recenteDepuis: number | null = null;
/** Connexion ou geste de passkey de moins de 3 min : une action sensible peut commencer sans autre geste. */
export const sessionRecente = (): boolean => recenteDepuis !== null && deps.maintenant() - recenteDepuis < RECENTE_MS;

/** Charge la cérémonie de réauthentification avant le clic (écran qui en aura besoin). */
export async function preparerReauth(): Promise<void> {
  const o = ouverteOuErreur();
  const [c] = await Promise.all([garde(() => api.reauthDebut(deps.net, o.jeton, "compte")), ePrf()]);
  reauthPrete = { ...c, recue: deps.maintenant() };
}

/** Assertion de réauthentification ; rend la passkey qui a signé (la session lui est liée). */
async function reauthLien(o: Ouverte): Promise<Lien> {
  let c = reauthPrete;
  reauthPrete = null;
  if (!fraiche(c)) c = { ...(await garde(() => api.reauthDebut(deps.net, o.jeton, "compte"))), recue: deps.maintenant() };
  const a = await obtenir(optionsAssertion(c.options, await ePrf()));
  const envs = await garde(() => api.reauthFin(deps.net, o.jeton, "compte", c.etape, a.credential));
  if (ouverte === o) {
    o.credId = a.credId;
    recenteDepuis = deps.maintenant();
  }
  return { credId: a.credId, prf: a.prf, enveloppes: envs };
}

/**
 * Geste « Confirmer avec une passkey » : la session devient récente (5 min) et liée à la passkey
 * qui a signé ; au passage, son enveloppe PRF est réparée si besoin.
 */
export async function confirmerParPasskey(): Promise<void> {
  const o = ouverteOuErreur();
  const l = await reauthLien(o);
  try {
    const res = await reparer({ h: o.h, kCompte: o.kCompte, lien: l, poser: (env) => api.passkeysEnveloppe(deps.net, o.jeton, env) });
    if (res === "posee" || res === "deja") account.cleLocale = false;
  } finally {
    l.prf?.fill(0);
  }
}

// --- Confirmation de la liste de « Salons » (décision du propriétaire du 6 décembre) ----------------
//
// Code d'accès retiré, confirmation par passkey sur Salons (conception du compte §5.7) : la
// cérémonie de réauthentification existante (reauth/begin chargée AVANT le geste, reauth/finish
// après), avec les passkeys du compte, mais l'entrée PRF est le sel propre à la liste
// (storage/salons-cle.ts), jamais E_prf : la sortie rendue ne peut rien ouvrir du compte. But
// « salons » (décision du propriétaire du 6 décembre, campagne d'essais) : le serveur vérifie
// l'assertion, mais la session ne devient PAS récente et n'est pas liée à cette passkey (seul le
// but « compte » ouvre les actions sensibles) ; il ne reçoit ni ne garde rien de plus (ni sel, ni
// sortie PRF). Sert aussi à un salon rechargé avant la confirmation (salon/salon.svelte.ts).


/** Charge la cérémonie avant le geste (carte « Confirmez que c'est vous » affichée). */
export async function preparerConfirmationSalons(): Promise<void> {
  const o = ouverteOuErreur();
  const c = await garde(() => api.reauthDebut(deps.net, o.jeton, "salons"));
  if (ouverte === o) salonsPrete = { ...c, recue: deps.maintenant() };
}

/** Cérémonie chargée et encore valable (sinon la carte la recharge avant d'activer le bouton). */
export const confirmationSalonsPrete = (): boolean => fraiche(salonsPrete);

/**
 * Geste « Confirmer avec ma passkey » : navigator.credentials.get (par webauthn.ts) appelé sans
 * aucune requête avant ; `sel` évalué en PRF. Assertion vérifiée par le serveur. Rend la passkey
 * qui a signé et la sortie PRF (32 octets, ou null sans PRF), que l'appelant efface.
 * Error("pas_prete") : cérémonie absente ou trop vieille (rechargée par la carte).
 */
export async function confirmerSalons(sel: Uint8Array): Promise<{ credId: Bytes; prf: Bytes | null }> {
  const o = ouverteOuErreur();
  const c = salonsPrete;
  salonsPrete = null;
  if (!fraiche(c)) throw new Error("pas_prete");
  const a = await obtenir(optionsAssertion(c.options, sel));
  try {
    await garde(() => api.reauthFin(deps.net, o.jeton, "salons", c.etape, a.credential));
  } catch (e) {
    a.prf?.fill(0);
    throw e;
  }
  // But « salons » : le serveur ne lie pas la session à cette passkey ; o.credId reste celui de
  // la dernière assertion de but « compte » (ou de la connexion), comme côté serveur.
  return { credId: a.credId, prf: a.prf };
}

/**
 * Après la confirmation : « Partages » de l'appareil de nouveau fusionnés avec le coffre privé
 * tenu par la session (les salons sans retour ici reprennent celui du coffre, sync.ts), sans
 * requête de plus.
 */
export async function refaireSalonsDepuisCoffre(): Promise<void> {
  if (ouverte) await fusionnerAvecCoffre(ouverte);
}

// --- Passkeys du compte (§3.5) ----------------------------------------------------------------------

/** Une passkey vue par l'écran : libellé déchiffré ICI (null : aucun ou illisible). */
export type PasskeyVue = { id: string; ajoutee: string; nom: string | null; synchronisable: boolean; ouvre: boolean; courante: boolean };

export async function listePasskeys(): Promise<PasskeyVue[]> {
  const o = ouverteOuErreur();
  const l = await garde(() => api.passkeys(deps.net, o.jeton));
  const courante = o.credId ? b64u(o.credId) : "";
  return Promise.all(
    l.map(async (p) => ({ id: b64u(p.credId), ajoutee: p.ajoutee, nom: p.etiquette ? await ouvrirEtiquette(o.cles.etiquette, o.h, lienPasskey(p.credId), p.etiquette) : null, synchronisable: p.be, ouvre: p.prf, courante: b64u(p.credId) === courante })),
  );
}

/** Charge la cérémonie d'ajout (session récente) avant le clic ; « recent » : confirmerParPasskey d'abord. */
export async function preparerAjout(): Promise<"pret" | "recent"> {
  const o = ouverteOuErreur();
  try {
    const [c] = await Promise.all([garde(() => api.passkeysDebut(deps.net, o.jeton)), ePrf()]);
    ajoutPret = { ...c, recue: deps.maintenant() };
    return "pret";
  } catch (e) {
    if (e instanceof api.CompteError && e.status === 403 && e.code === "recent") return "recent";
    throw e;
  }
}

/**
 * Geste « Créer la passkey » (après preparerAjout) : « ajoutee », ou « second » (sortie PRF
 * annoncée mais pas rendue : finirAjout après un deuxième geste). Ajoutée sur cet appareil avec PRF :
 * elle ouvre les données ici (enveloppe téléversée). « Ajouter mon téléphone » (§18) : parcours
 * « hybride » (QR du navigateur) ; c'est le même ajout standard, aucun transfert de clé : la sortie
 * PRF de la passkey du téléphone, si elle revient par le QR, sert à poser son enveloppe ; sinon la
 * passkey est ajoutée sans enveloppe (repli §5.5 sur le téléphone) : « sans_prf ».
 */
export async function ajouterPasskey(nom: string, parcours: ParcoursCreation = "defaut"): Promise<"ajoutee" | "sans_prf" | "second"> {
  ouverteOuErreur();
  const p = ajoutPret;
  ajoutPret = null;
  if (!fraiche(p)) throw new Error("aucune_etape");
  const c = await creer(optionsCreation(p.options, account.profil?.pseudo ?? "", await ePrf(), parcours));
  ajoutEnCours = { etape: p.etape, c, nom, parcours };
  if (c.prf === null && c.prfAnnonce) return "second";
  const avec = c.prf !== null;
  await finirAjout(c.prf);
  return avec ? "ajoutee" : "sans_prf";
}

/** Fin de l'ajout ; `prf` : sortie obtenue (création ou deuxième geste), ou null. */
async function finirAjout(prf: Bytes | null): Promise<void> {
  const o = ouverteOuErreur();
  const a = ajoutEnCours;
  if (!a) throw new Error("aucune_etape");
  try {
    const env = prf ? await enveloppePrf(prf, o.h, a.c.credId, o.kCompte) : null;
    const nom = a.nom.trim() === "" ? nomAppareil(deps.agent()) : a.nom.trim();
    const et = await scellerEtiquette(o.cles.etiquette, o.h, lienPasskey(a.c.credId), nom);
    try {
      await sansIssue(a, () => garde(() => api.passkeysFin(deps.net, o.jeton, { etape: a.etape, credential: a.c.credential, env, etiquette: et })));
    } catch (e) {
      // Étape inconnue (redémarrage du serveur, délai passé) : la passkey vient d'être créée
      // mais n'est enregistrée nulle part ; le gestionnaire l'oublie là où c'est possible
      // (D42-32), sauf si un essai précédent a pu l'enregistrer.
      if (e instanceof api.CompteError && e.status === 404 && !a.incertaine) {
        ajoutEnCours = null;
        await signalerInconnue(a.c.rpId, a.c.credId);
      }
      throw e;
    }
    ajoutEnCours = null;
    // Session ouverte par la clé de récupération (aucune passkey liée) : une passkey créée sur CET
    // appareil devient « cette passkey » (essais du 28 novembre : l'ordinateur ne marquait aucune).
    if (o.credId === null && a.c.attachement === "platform" && ouverte === o) {
      o.credId = a.c.credId;
      await memoriser(o).catch(() => undefined);
    }
  } finally {
    prf?.fill(0);
  }
}

/** Deuxième geste de l'ajout ; sans sortie PRF (refus, gestionnaire) : la passkey est ajoutée sans enveloppe. */
export async function deuxiemeGesteAjout(): Promise<boolean> {
  const a = ajoutEnCours;
  if (!a) throw new Error("aucune_etape");
  let prf: Bytes | null = null;
  try {
    prf = await prfApresCreation(a.c.rpId, a.c.credId, await ePrf(), a.parcours);
  } catch (e) {
    if (!(e instanceof Error && e.message === "annule")) throw e;
  }
  const avec = prf !== null;
  await finirAjout(prf);
  return avec;
}

/** Ajout quitté avant le deuxième geste : la passkey créée n'est enregistrée nulle part, le gestionnaire l'oublie. */
export async function abandonnerAjout(): Promise<void> {
  const a = ajoutEnCours;
  ajoutEnCours = null;
  if (a && !a.incertaine) await signalerInconnue(a.c.rpId, a.c.credId);
}

export async function nommerPasskey(id: string, nom: string): Promise<void> {
  const o = ouverteOuErreur();
  const e = await scellerEtiquette(o.cles.etiquette, o.h, lienPasskey(unb64u(id)), nom.trim());
  await garde(() => api.passkeysNommer(deps.net, o.jeton, unb64u(id), e));
}

/** Retrait (session récente : 403 recent → confirmerParPasskey ; la dernière : 409 derniere). Vrai si le gestionnaire a été prévenu. */
export async function retirerPasskey(id: string): Promise<boolean> {
  const o = ouverteOuErreur();
  const credId = unb64u(id);
  await garde(() => api.passkeysRetirer(deps.net, o.jeton, credId));
  if (o.credId && b64u(o.credId) === id) o.credId = null;
  return signalerInconnue(deps.rpId(), credId);
}

// --- Nouvelle clé de récupération (§3.5, Q10) ------------------------------------------------------

/** Tire une nouvelle clé (montrée une fois) ; rien n'est envoyé avant enregistrerNouvelleCle. */
export async function preparerNouvelleCle(): Promise<string> {
  nouvelleCle?.r.fill(0);
  const r = recupCle.nouvelleCle();
  nouvelleCle = { r, texte: await recupCle.affichage(r) };
  return nouvelleCle.texte;
}

/** Enregistre la nouvelle clé (session récente : 403 recent → confirmerParPasskey) ; l'ancienne ne sert plus. */
export async function enregistrerNouvelleCle(): Promise<void> {
  const o = ouverteOuErreur();
  const n = nouvelleCle;
  if (!n) throw new Error("aucune_etape");
  const { aR, vR, kekR } = await recupCle.derivees(n.r);
  aR.fill(0);
  try {
    const envR = await enveloppeRecup(kekR, o.h, o.kCompte);
    await garde(() => api.recupRenouveler(deps.net, o.jeton, vR, envR));
  } finally {
    kekR.fill(0);
  }
  n.r.fill(0);
  nouvelleCle = null;
  account.recupere = false;
  await memoriser(o);
  await noterCleVerifiee({ differe: false }).catch(() => undefined);
}

// --- Rappel des 6 mois : la clé de récupération est-elle encore en main ? -----------------------

/** Mois entre deux rappels. */
export const RAPPEL_CLE_MOIS = 6;

/** Mois « AAAA-MM » (UTC) d'un instant en millisecondes. */
export function moisDe(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Rappel dû : 6 mois ou plus depuis le mois noté ; aucun mois noté : non (il est posé à l'ouverture). */
export function rappelCleDu(mois: string | undefined, maintenant: number): boolean {
  const m = mois === undefined ? null : /^(\d{4})-(\d{2})$/.exec(mois);
  if (!m) return false;
  const d = new Date(maintenant);
  const ecart = (d.getUTCFullYear() - Number(m[1])) * 12 + (d.getUTCMonth() + 1 - Number(m[2]));
  return ecart >= RAPPEL_CLE_MOIS;
}

/** Rappel dû pour le compte ouvert (lu dans un effet ou le gabarit). */
export const rappelCle = (): boolean => account.etat === "ouvert" && rappelCleDu(account.prive?.cleVerifiee, deps.maintenant());

/** Note le mois courant comme dernière preuve que la clé est en main (coffre privé). */
async function noterCleVerifiee(opts: { differe: boolean }): Promise<void> {
  const mois = moisDe(deps.maintenant());
  if (account.prive?.cleVerifiee === mois) return;
  await ecrirePrive((p) => ({ ...p, cleVerifiee: mois }), opts);
}

/**
 * Vérifie une clé retapée SUR L'APPAREIL : l'enveloppe Env_r du compte est lue (session ouverte),
 * puis ouverte par la clé saisie ; juste si elle rend K_compte. Rien de la clé n'est envoyé.
 * Saisie mal formée : erreurs cle_recup_* du moteur. Juste : mois noté dans le coffre privé.
 */
export async function verifierCle(saisie: string): Promise<boolean> {
  const o = ouverteOuErreur();
  const envR = await garde(() => api.recupEnveloppe(deps.net, o.jeton));
  const r = await recupCle.lire(saisie);
  const { aR, vR, kekR } = await recupCle.derivees(r);
  r.fill(0);
  aR.fill(0);
  vR.fill(0);
  let k: Uint8Array | null = null;
  try {
    k = await ouvrirRecup(kekR, o.h, envR);
  } catch {
    return false; // une autre clé : l'enveloppe ne s'ouvre pas
  } finally {
    kekR.fill(0);
  }
  let diff = k.length ^ o.kCompte.length;
  for (let i = 0; i < Math.min(k.length, o.kCompte.length); i++) diff |= k[i]! ^ o.kCompte[i]!;
  k.fill(0);
  if (diff !== 0) return false;
  await noterCleVerifiee({ differe: false });
  return true;
}

export { groupeAVerifier, groupeJuste, fichierTexte, jourLocal, nomFichierCle } from "./recup";

// --- État du compte ---------------------------------------------------------------------------

/** GET /api/account : palier, dates. */
export async function etatCompte(): Promise<api.EtatServeur> {
  const o = ouverteOuErreur();
  const e = await garde(() => api.etat(deps.net, o.jeton));
  if (ouverte === o) account.demande = e.demande;
  return e;
}

// --- Pseudo ----------------------------------------------------------------------------------

/** Pseudo libre parmi les comptes ? Réservé : false, sans requête. Règle non tenue : erreur pseudo_*. */
export async function pseudoLibre(p: string): Promise<boolean> {
  let canon: string, affiche: string;
  try {
    ({ pCanon: canon, affiche } = await pseudoCanon(p));
  } catch (e) {
    if (e instanceof Error && e.message === "pseudo_reserve") return false;
    throw e;
  }
  if (ouverte) {
    const jeton = ouverte.jeton;
    return garde(() => api.pseudoVerifier(deps.net, { jeton }, canon, affiche));
  }
  if (inscription) return api.pseudoVerifier(deps.net, { etape: inscription.etape }, canon, affiche);
  throw new Error("aucune_session");
}

/**
 * Pseudo pris pour un salon hors du compte (invité, ou compte sans « Proposer mon pseudo ») :
 * libre si aucun AUTRE compte ne l'a et qu'il n'est ni réservé ni interdit. Le sien est toujours permis. Requête sans session ni salon.
 */
export async function pseudoLibreSalon(p: string): Promise<boolean> {
  let canon: string, affiche: string;
  try {
    ({ pCanon: canon, affiche } = await pseudoCanon(p, "pseudoValide"));
  } catch (e) {
    if (e instanceof Error && e.message === "pseudo_reserve") return false;
    throw e;
  }
  const mien = ouverte ? account.profil?.pseudo : undefined;
  if (mien?.toLowerCase() === affiche.toLowerCase()) return true;
  try {
    return await api.pseudoLibreInvite(deps.net, canon, affiche);
  } catch (e) {
    // Serveur sans comptes ouverts (route absente) : aucun pseudo de compte à protéger.
    if (e instanceof api.CompteError && e.status === 404) return true;
    throw e;
  }
}

/**
 * Dernier pseudo pris comme invité dans un salon de cet onglet (mémoire seulement, jamais écrit) :
 * proposé comme pseudo du compte s'il en crée un (« il garde son pseudo s'il est libre »).
 */
let pseudoInvite: string | null = null;
export function retenirPseudoInvite(p: string): void {
  pseudoInvite = p;
}
export function pseudoInviteRetenu(): string | null {
  return pseudoInvite;
}

/** Change le pseudo (libre le premier jour, puis 3 fois sur 12 mois : serveur), puis l'écrit dans le coffre de profil. */
export async function changerPseudo(p: string): Promise<void> {
  const o = ouverteOuErreur();
  const { affiche, pCanon } = await pseudoCanon(p);
  await garde(() => api.changerPseudo(deps.net, o.jeton, pCanon, affiche));
  pseudoDu = affiche;
  await ecrirePseudo(o);
}
/** Pseudo accepté par le serveur, pas encore écrit dans le coffre de profil. */
let pseudoDu: string | null = null;
const PSEUDO_MS = 60_000;
/** Échec passager : le nouveau pseudo s'affiche déjà, l'écriture est refaite chaque minute. */
async function ecrirePseudo(o: Ouverte): Promise<void> {
  const pseudo = pseudoDu;
  if (pseudo === null || ouverte !== o) return;
  try {
    await ecrireProfil({ pseudo });
    if (pseudoDu === pseudo) pseudoDu = null;
  } catch (e) {
    if (!passager(e) || ouverte !== o) throw e;
    account.profil = { ...account.profil!, pseudo };
    deps.planifierPass(PSEUDO_MS, () => void ecrirePseudo(o).catch(() => undefined));
  }
}

// --- Salon ----------------------------------------------------------------------------------

/**
 * Crée un salon avec la session ouverte (conception §10.4) : en-têtes du salon (K_accès_s,
 * J_gestion, base64url) et corps faits par l'écran de création (salon/api.ts, CorpsCreation).
 * Sans session : Error("aucune_session").
 */
export async function creerSalon(entetes: { acces: string; gestion: string }, corps: Record<string, unknown>): Promise<{ expiresInS: number }> {
  const o = ouverteOuErreur();
  return garde(() => api.creerSalon(deps.net, o.jeton, entetes, corps));
}

/**
 * Pseudo et photo du compte à proposer à l'entrée d'un salon, ou null (aucune session). Toujours
 * proposés depuis le 2 décembre (D42-65 : plus de réglage « Proposer mon pseudo et ma photo ») ;
 * un ancien profil qui portait le réglage désactivé est lu sans effet.
 */
export function profilPourSalon(): { pseudo: string; photo: Uint8Array | null } | null {
  const p = account.profil;
  if (!ouverte || !p) return null;
  return { pseudo: p.pseudo, photo: p.photo };
}

// --- Coffres ---------------------------------------------------------------------------------

function ouverteOuErreur(): Ouverte {
  if (!ouverte) throw new Error("aucune_session");
  return ouverte;
}

export async function ecrireProfil(patch: Partial<Profil>): Promise<void> {
  const o = ouverteOuErreur();
  const v = await garde(() => o.profil.ecrire((v) => ({ ...v, ...patch })));
  if (ouverte !== o) return;
  account.profil = v;
  await memoriser(o);
}

/**
 * Thème du compte (UI §3.4), dans les réglages du coffre de profil : null = suivre le réglage de
 * l'appareil (champ retiré). Calculé depuis le coffre tel qu'il est écrit, pas depuis l'affichage.
 */
export async function ecrireTheme(theme: ThemeCompte | null): Promise<void> {
  const o = ouverteOuErreur();
  const v = await garde(() =>
    o.profil.ecrire((v) => ({ ...v, reglages: { ...v.reglages, theme: theme ?? undefined } })),
  );
  if (ouverte !== o) return;
  account.profil = v;
  await memoriser(o);
}

/** Thème du compte ouvert : undefined sans session ouverte, null (suivre l'appareil) ou un thème. */
export function themeDuCompte(): ThemeCompte | null | undefined {
  if (account.etat !== "ouvert" || !account.profil) return undefined;
  return account.profil.reglages.theme ?? null;
}

/**
 * Discussions créées aujourd'hui : celles du coffre et celles gardées sur cet appareil, que le
 * coffre ne reçoit que 2 à 12 min plus tard (liste lue par l'écran, lireListeGardee). null sans
 * session ouverte.
 */
export function salonsCreesAujourdhui(): number | null {
  if (!account.prive) return null;
  const crees = new Map(account.prive.salons.map((s) => [s.id, Number(s.cree)]));
  for (const p of mesPartages.liste) if (p.sorte === "salon") crees.set(p.id, p.creeLe);
  return salonsDuJour([...crees.values()]);
}

/** Délai d'une écriture différée : 2 à 12 min, tiré par crypto.getRandomValues. */
function delai(): number {
  const r = crypto.getRandomValues(new Uint32Array(1))[0]!;
  return 120_000 + Math.floor((r / 2 ** 32) * 600_001);
}

/**
 * Modifie le coffre privé. `differe` (ajout ou retrait dans « Mes partages ») : la modification
 * attend 2 à 12 min, pour que l'heure d'écriture du coffre ne date pas le partage (§37.11 A-G2) ;
 * celles qui arrivent entre-temps partent avec elle. Une écriture immédiate emporte aussi celles
 * qui attendaient. « Se déconnecter » avant l'échéance : écrites tout de suite (l'appareil efface
 * ensuite les listes du compte, D42-73) ; session échue ou fermée ailleurs : abandonnées.
 */
export async function ecrirePrive(patch: (p: CoffrePrive) => CoffrePrive, opts: { differe: boolean }): Promise<void> {
  const o = ouverteOuErreur();
  if (opts.differe) {
    if (attente) attente.patches.push(patch);
    else differer([patch]);
    return;
  }
  const ps = prendreAttente();
  await ecrireTout(o, [...ps, patch]).catch((e: unknown) => {
    remettre(o, ps, e);
    throw e;
  });
}
function prendreAttente(): ((p: CoffrePrive) => CoffrePrive)[] {
  const a = attente;
  attente = null;
  a?.annuler();
  return a?.patches ?? [];
}
async function vider(): Promise<void> {
  const o = ouverte;
  const ps = prendreAttente();
  if (o && ps.length > 0) await ecrireTout(o, ps).catch((e: unknown) => remettre(o, ps, e));
}
const passager = (e: unknown): boolean => (e instanceof api.CompteError ? e.status >= 500 || e.status === 429 || e.status === 409 : e instanceof Error && e.message === "reseau");
/** Écriture en échec passager (réseau, serveur, limite, conflit) : remise dans l'écriture différée, avant celles venues depuis. */
function remettre(o: Ouverte, ps: ((p: CoffrePrive) => CoffrePrive)[], e: unknown): void {
  if (ouverte !== o || !passager(e) || ps.length === 0) return;
  differer([...ps, ...prendreAttente()]);
}
function differer(patches: ((p: CoffrePrive) => CoffrePrive)[]): void {
  attente = { patches, annuler: deps.planifier(delai(), () => void vider().catch(() => undefined)) };
}

/** Pass connus : coffre privé du compte et appareil (offres.ts), lecture locale. */
async function passDuCompte(): Promise<PassGarde[]> {
  const idb = deps.idb();
  return passConnus(account.prive, idb ? await lirePasses(idb) : []);
}

/**
 * D42-81 : Go encore disponibles ce mois-ci pour l'offre `offre`, estimés sur cet appareil
 * (dernier état lu, lots obtenus depuis, jetons gardés) : aucune requête, comme offresDuCompte.
 */
export async function goDuCompte(offre: "plus" | "pro"): Promise<{ reste: number; recharge: string; prochaine: string | null } | null> {
  const idb = deps.idb();
  return idb ? jetonsRestantsLocal(idb, offre, new Date(deps.maintenant())) : null;
}

/** Envois en cours gardés sur l'appareil (écran de suppression du compte) : lecture locale. */
export async function partagesEnCoursDuCompte(): Promise<number> {
  return (await deps.partages.envoisEnCours?.().catch(() => 0)) ?? 0;
}

/**
 * Offres du compte (pass Plus ou Pro, accès offert ; coffre privé et appareil), pour la carte
 * « Votre compte » et la confirmation de la suppression : lecture locale seulement
 * (offres.ts), aucune requête.
 */
export async function offresDuCompte(): Promise<OffreCompte[]> {
  const idb = deps.idb();
  return offresDe(await passDuCompte(), (id) => (idb ? lireEtatGarde(idb, id) : Promise.resolve(null)), dateParis(new Date(deps.maintenant()).getTime()));
}

async function ecrireTout(o: Ouverte, ps: ((p: CoffrePrive) => CoffrePrive)[]): Promise<void> {
  const v = await garde(() => o.prive.ecrire((p) => ps.reduce((acc, f) => f(acc), p)));
  if (ouverte === o) account.prive = v;
  await retraitsEcrits(v);
  await memoriser(o);
}

/**
 * Commande d'une offre payante avec la session du compte (D42-65 : compte exigé ; le serveur
 * rattache le pass au compte dès la commande). Sans session : « compte ». Session échue au
 * serveur (401) : l'appareil l'oublie, comme toute session échue, et rend « compte ».
 */
export async function commanderOffre(pass: Uint8Array<ArrayBuffer>, d: paiementApi.Demande, preuve: paiementApi.Preuve): Promise<{ url: string } | { erreur: paiementApi.ErreurCommande }> {
  const o = ouverte;
  if (!o) return { erreur: "compte" };
  const r = await paiementApi.commander(pass, d, preuve, deps.net, api.enteteSession(o.jeton));
  if ("erreur" in r && r.erreur === "compte" && ouverte === o) await oublierAppareil();
  return r;
}

/**
 * Pass de l'appareil absents du coffre privé (accès offert rangé alors qu'une session est
 * ouverte : /pricing/gift) : écrits tout de suite, comme à l'ouverture d'une session
 * (synchroniser). true : session ouverte, ils y sont ; false : aucune session (ils partiront à la
 * prochaine connexion). Erreur du coffre : rendue à l'appelant.
 */
export async function rangerPassDansCompte(pass?: Uint8Array): Promise<boolean | "autre_compte"> {
  const o = ouverte;
  const idb = deps.idb();
  if (!o || !idb) return false;
  try {
    await rangerPass(o);
  } catch (e) {
    veillerPass(o, VEILLE_ECHEC_MS); // réessayé jusqu'à être rangé
    throw e;
  }
  // n° 14 : ce pass appartient à un autre compte (le serveur l'a refusé) : à dire à l'écran.
  if (pass !== undefined && passAutres.get(o)?.has(b64u(pass as Uint8Array<ArrayBuffer>))) return "autre_compte";
  return ouverte === o;
}

// --- Rechargement, déconnexion ----------------------------------------------------------------

// --- Clé de la liste de « Salons » gardée sur l'appareil (account/liste-gardee.ts) ------------------

function contexteListe(): listeGardee.Contexte | null {
  const idb = deps.idb();
  const o = ouverte;
  return idb && o ? { idb, h: o.h } : null;
}
/** Confirmation réussie : K_L (octets bruts, effacés par l'appelant) gardée chiffrée. */
export async function garderCleListe(kl: Uint8Array): Promise<void> {
  const x = contexteListe();
  if (x) await listeGardee.garder(x, kl);
}
/** Chargement : K_L gardée (aucune requête), ou null. */
export async function rouvrirCleListe(): Promise<Bytes | null> {
  const x = contexteListe();
  return x ? listeGardee.rouvrir(x) : null;
}
/**
 * Session ouverte : `restauree` vrai pour la session gardée rouverte au chargement, faux pour une
 * connexion ou une inscription (la passkey, ou la clé de récupération, vient de servir).
 */
const ouvertures = new Set<(restauree: boolean) => void>();
export function surSessionOuverte(f: (restauree: boolean) => void): () => void {
  ouvertures.add(f);
  return () => void ouvertures.delete(f);
}

// --- Verrou d'ouverture (décision du propriétaire du 16 décembre ; app/verrou.svelte.ts) ----------
// Le réglage suit la personne : rangé dans les réglages du coffre de profil. Une copie dans la base
// du compte (account/persist.ts) sert seulement à décider au chargement, avant la lecture du profil ;
// elle est remplacée à chaque lecture du profil.

function retenirReglage(idb: IDBFactory | null, h: Uint8Array, r: ReglageVerrou): void {
  account.verrou = r;
  if (!idb) return;
  const avant = oublis;
  void ecrireAppareil(async () => {
    if (avant === oublis) await ecrireReglageVerrouGarde(idb, h, r);
  });
}

/** Écrit le réglage dans le coffre de profil (puis dans la copie de l'appareil). */
export async function ecrireReglageVerrou(r: ReglageVerrou): Promise<void> {
  const o = ouverteOuErreur();
  const v = await garde(() => o.profil.ecrire((v) => ({ ...v, reglages: { ...v.reglages, verrou: r } })));
  if (ouverte !== o) return;
  account.profil = v;
  retenirReglage(deps.idb(), o.h, v.reglages.verrou ?? VERROU_DEFAUT);
  await memoriser(o);
}

/** Dernière restauration lancée (démarrage) : connecteApresRestauration l'attend. */
let derniereRestauration: Promise<unknown> = Promise.resolve();

/** Session ouverte, une fois finie la restauration du démarrage (sans en relancer une). */
export async function connecteApresRestauration(): Promise<boolean> {
  await derniereRestauration;
  return account.etat === "ouvert";
}

/** Au démarrage : rouvre la session gardée sur l'appareil ; sinon rien. Session échue : oubliée. */
export function restaurer(): Promise<void> {
  const p = restaurerSession();
  derniereRestauration = p.catch(() => undefined);
  return p;
}
async function restaurerSession(): Promise<void> {
  if (ouverte) return;
  const avant = oublis;
  const idb = deps.idb();
  const s = idb ? await lire(idb) : null;
  /** Déconnexion, ou connexion faite entre-temps : la restauration s'arrête là. */
  const depassee = () => avant !== oublis || ouverte !== null;
  if (depassee()) return void s?.kCompte.fill(0);
  // Aucune session gardée : rien d'un compte ne reste dans « Partages » ni « Salons » de
  // l'appareil (base du compte effacée, restes des versions précédentes compris, D42-73).
  if (!s) {
    // De même, les pass rangés dans le compte suivent le compte : ils reviennent à la connexion.
    if (idb) await retirerPassDuCompte(idb).catch(() => 0);
    return void (await deps.partages.sansCompte().catch(() => undefined));
  }
  // Réouverture en cours, posée AVANT la liste du compte : « Salons » ne montre pas un instant la
  // carte « Confirmez que c'est vous » alors que la clé gardée va peut-être rouvrir la
  // liste (routes/ConfirmationSalons.svelte).
  account.etat = "verrouille";
  account.sessionGardee = true;
  const reglage = idb ? await lireReglageVerrou(idb, s.h).catch(() => VERROU_DEFAUT) : VERROU_DEFAUT;
  if (depassee()) return void s.kCompte.fill(0);
  account.verrou = reglage;
  // Barre du haut pendant la réouverture (point 2 du 4 décembre, même règle que les pages
  // d'information) : une session gardée → « Mon compte », jamais « Se connecter » un instant.
  // Session échue : oublierAppareil remet faux.
  deps.signalerOuvert(true);
  // Session gardée : la liste du compte (cache du coffre) se lit tout de suite, même sans réseau.
  await deps.partages.auCompte().catch(() => undefined);
  const local = idb ? await lireCle(idb, s.h) : null;
  const cleLocale = local !== null;
  local?.fill(0);
  if (depassee()) return void s.kCompte.fill(0);
  try {
    await ouvrirSession({ jeton: s.jeton, h: s.h as Bytes, kCompte: s.kCompte as Bytes, credId: s.credId as Bytes | null, recupere: s.parRecup, cleLocale, restauree: true, profil: { relire: s.genProfil }, prive: { relire: s.genPrive } });
  } catch (e) {
    s.kCompte.fill(0);
    if (depassee()) return;
    // Session échue ou fermée ailleurs : cas attendu, l'appareil oublie la session sans erreur.
    if (e instanceof api.CompteError && e.status === 401) return oublierFermee();
    if (e instanceof Error && illisibles.has(e.message)) marquer(e);
    account.etat = "absent"; // réseau : la session gardée reste, un prochain restaurer() réessaie
    throw e;
  }
}

/** Attente au plus de l'écriture du coffre avant l'effacement (« Se déconnecter »). */
const VIDER_MAX_MS = 5_000;
/**
 * Déconnexion : l'appareil oublie tout (clé locale comprise : la clé de récupération sera
 * redemandée là où la passkey n'ouvre pas les données), même si le serveur ne répond pas ; les
 * autres onglets du site aussi (BroadcastChannel). Sans réseau, la révocation de la session est
 * réessayée trois fois dans la minute ; le jeton n'est jamais réécrit sur l'appareil pour cela.
 */
export async function seDeconnecter(): Promise<void> {
  const jeton = ouverte?.jeton ?? (await jetonGarde());
  const enAttente = cleAttendue?.ouv.session;
  // Partages et salons ajoutés ou changés pendant la session et pas encore écrits dans le coffre
  // (écriture différée de 2 à 12 min, §37.11 A-G2) : écrits maintenant, car l'appareil les efface
  // (D42-73) ; sans cela ils seraient perdus. Sans réseau : perdus (dit dans la conception) ;
  // réseau figé : de même après VIDER_MAX_MS, l'effacement a toujours lieu.
  let t: ReturnType<typeof setTimeout> | undefined;
  const o = ouverte;
  const ecrire = async () => {
    if (o) await Promise.all([ajouterReste(o).catch(() => undefined), ecrirePseudo(o).catch(() => undefined)]);
    await vider();
  };
  await Promise.race([ecrire().catch(() => undefined), new Promise((r) => (t = setTimeout(r, VIDER_MAX_MS)))]);
  clearTimeout(t);
  await oublierAppareil();
  annoncerDeconnexion();
  for (const j of [jeton, enAttente]) if (j !== undefined) await revoquer(j);
}
/** Jeton de la session gardée, pas encore rouverte (réseau absent au démarrage). */
async function jetonGarde(): Promise<string | undefined> {
  const idb = deps.idb();
  const s = idb ? await lire(idb).catch(() => null) : null;
  s?.kCompte.fill(0);
  return s?.jeton;
}
/** Vrai si la révocation est faite ou inutile (refus du serveur) ; faux sans réseau (réessayée en arrière-plan). */
async function revoquer(jeton: string): Promise<boolean> {
  try {
    await api.deconnexion(deps.net, jeton);
    return true;
  } catch (e) {
    if (!(e instanceof api.CompteError)) void reessayerRevocation(jeton);
    return e instanceof api.CompteError;
  }
}
async function reessayerRevocation(jeton: string): Promise<void> {
  for (let essai = 1; essai <= 3; essai++) {
    await new Promise((r) => setTimeout(r, 5_000 * essai));
    try {
      await api.deconnexion(deps.net, jeton);
      return;
    } catch (e) {
      if (e instanceof api.CompteError) return;
    }
  }
}

// Autres onglets : une déconnexion ici efface la mémoire du compte partout sur ce site ; aucun
// secret ne passe sur le canal (un simple signal).
const CANAL = "shh-compte-onglets";
function canal(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(CANAL) : null;
  } catch {
    return null;
  }
}
function annoncerDeconnexion(): void {
  const c = canal();
  c?.postMessage("deconnexion");
  c?.close();
}
/**
 * Session écrite par cet onglet pendant la déconnexion faite dans l'autre : effacée après la
 * dernière écriture ; une session ouverte depuis (autre jeton) reste.
 */
async function effacerEcrite(jeton: string): Promise<void> {
  await ecritures;
  const idb = deps.idb();
  if (idb && (await jetonGarde()) === jeton) await effacer(idb).catch(() => undefined);
}
/** Écoute les déconnexions faites dans un autre onglet ; rend l'arrêt. */
export function ecouterAutresOnglets(): () => void {
  const c = canal();
  if (!c) return () => undefined;
  c.onmessage = (e) => {
    if (e.data !== "deconnexion") return;
    const jeton = ouverte?.jeton;
    oublis++;
    if (ouverte || account.etat === "verrouille") oublierMemoire();
    account.sessionGardee = false;
    clearOpenGrant();
    void deps.partages.quitterCompte().catch(() => undefined);
    if (jeton !== undefined) void effacerEcrite(jeton);
  };
  return () => c.close();
}
/** Relecture du coffre au retour sur l'onglet : au plus une fois par minute. */
const RELECTURE_COFFRE_MS = 60_000;
let coffreRelu = 0;
/**
 * Retour sur l'onglet ou du réseau : une session gardée que le réseau a empêché d'ouvrir est
 * rouverte ; une session fermée ailleurs ou échue est vue tout de suite (401). Puis
 * (PG-9, campagne d'essais du 6 décembre) le coffre privé est relu et fusionné avec « Partages » :
 * un envoi fait sur un autre appareil apparaît sans recharger, dès que cet appareil l'a écrit
 * (écriture différée de 2 à 12 min, §37.11 A-G2, gardée et dite à l'écran). Le profil aussi : pseudo,
 * photo ou réglages changés ailleurs.
 */
export async function verifierAuRetour(): Promise<void> {
  if (!ouverte) {
    if (account.sessionGardee && account.etat === "absent" && !account.erreur) await restaurer().catch(() => undefined);
    return;
  }
  await etatCompte().catch(() => undefined);
  const o = ouverte;
  if (!o || deps.maintenant() - coffreRelu < RELECTURE_COFFRE_MS) return;
  coffreRelu = deps.maintenant();
  try {
    const gen = o.profil.gen;
    const [relu] = await garde(() => Promise.all([o.prive.relire(), o.profil.relire()]));
    if (ouverte !== o) return;
    account.prive = relu;
    if (o.profil.gen !== gen) {
      account.profil = o.profil.valeur;
      retenirReglage(deps.idb(), o.h, o.profil.valeur.reglages.verrou ?? VERROU_DEFAUT);
    }
    await fusionnerAvecCoffre(o);
  } catch {
    // Réseau ou coffre illisible : le prochain retour réessaie.
  }
}

// --- Appareils, export ----------------------------------------------------------------------

/** Nom proposé pour une passkey créée ici : navigateur et système (device.ts), jamais envoyé en clair. */
export function nomAppareilIci(): string {
  return nomAppareil(deps.agent());
}

/** Un appareil connecté (§8.5) : nom déchiffré ICI (null : aucun, ou illisible). */
export type Appareil = { sid: string; ajoutee: string; nom: string | null; courante: boolean; persistante: boolean; parRecup: boolean };

export async function appareils(): Promise<Appareil[]> {
  const o = ouverteOuErreur();
  const l = await garde(() => api.sessions(deps.net, o.jeton));
  return Promise.all(l.map(async (s) => ({ sid: s.sid, ajoutee: s.ajoutee, nom: s.etiquette ? await ouvrirEtiquette(o.cles.etiquette, o.h, lienSession(unb64u(s.sid)), s.etiquette) : null, courante: s.courante, persistante: s.persistante, parRecup: s.parRecup })));
}

export async function deconnecterAppareil(sid: string): Promise<void> {
  const o = ouverteOuErreur();
  await garde(() => api.fermerSession(deps.net, o.jeton, { sid }));
}

export async function deconnecterAutres(): Promise<void> {
  const o = ouverteOuErreur();
  await garde(() => api.fermerSession(deps.net, o.jeton, { autres: true }));
}

// --- Suppression totale (suppression.ts) ----------------------------------------------------------

/**
 * Supprime le compte (§21.12, §3.6) : après confirmerParPasskey (session récente). Progression
 * pour l'écran ; à la fin, chaque passkey du compte est signalée inconnue au gestionnaire là où
 * l'API existe. `partages` (case « Supprimer aussi mes N partages en cours », cochée par défaut,
 * décision du propriétaire du 6 décembre, n° 10) : les envois en cours sont détruits d'abord,
 * depuis l'appareil, par leurs liens de gestion gardés ; le coffre relu est d'abord fusionné, pour
 * que les envois rangés depuis un autre appareil le soient aussi.
 */
export function supprimerTout(opts: { partages: boolean } = { partages: true }): AsyncGenerator<Progres> {
  const o = ouverteOuErreur();
  let ids: Bytes[] = [];
  let passes: PassGarde[] = [];
  const detruire = deps.partages.detruireEnCours;
  const oublierCompte = async () => {
    account.supprime = true; // avant que la session disparaisse : l'écran de fin reste monté
    await oublierAppareil();
    annoncerDeconnexion();
    for (const id of ids) await signalerInconnue(deps.rpId(), id);
  };
  const oublierPass = async (pass: readonly string[]) => {
    const idb = deps.idb();
    if (idb) await oublierPassEtJetons(idb, pass);
  };
  return suppression({
    avant: async () => {
      ids = (await garde(() => api.passkeys(deps.net, o.jeton))).map((p) => p.credId);
      // Coffre privé relu : un pass rangé depuis un autre appareil pendant la session est révoqué aussi.
      const relu = await garde(() => o.prive.relire());
      if (ouverte === o) account.prive = relu;
      if (opts.partages && ouverte === o) await fusionnerAvecCoffre(o);
    },
    ...(opts.partages && detruire ? { detruirePartages: () => detruire() } : {}),
    passes: async () => (passes = await passDuCompte()),
    revoquer: (p) => deps.paiement.revoquer(p),
    supprimerIdentites: async () => {
      for (const x of (account.prive?.inconnus?.identites ?? []) as { boite: string }[]) await api.supprimerIdentite(deps.net, x.boite);
    },
    supprimerCompte: async () => {
      try {
        return (await garde(() => api.supprimer(deps.net, o.jeton))).salonsFermes;
      } catch (e) {
        if (ouverte === o && (!(e instanceof api.CompteError) || e.status >= 500))
          suppressionEnvoyee = async () => {
            await oublierCompte();
            await oublierPass(passes.map((g) => g.id)).catch(() => undefined);
            await deps.effacerAppareil();
          };
        throw e;
      }
    },
    oublierCompte,
    oublierPass,
    effacerAppareil: () => deps.effacerAppareil(),
  });
}
