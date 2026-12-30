// Le compte sur cet appareil (conception 2026-11-22-compte-passkey-design.md §3, §5, §9 ;
// conception du compte §9, §10, §21.2 pour ce qu'elle ne remplace pas). Seul
// détenteur du jeton de session et de K_compte (règle de §37.3, source-rules.test.ts) ; les
// écrans n'importent que ce module.
// - Passkey : navigator.credentials seulement dans navigateur.ts (via webauthn.ts), avec des options chargées AVANT
//   le clic (preparerConnexion, preparerReauth, preparerAjout : Safari annule
//   une cérémonie précédée d'une requête). Ni la sortie PRF, ni la clé de récupération R, ni
//   K_compte ne partent : seulement les enveloppes (60 octets), A_r (route recup), v_r.
// - K_compte s'ouvre par une enveloppe PRF de la passkey (toutes essayées), sinon par la clé
//   locale de l'appareil (persist.ts), sinon par la clé de récupération, demandée une fois avec
//   la raison à l'écran (jamais de repli silencieux, §5.5). Obtenue autrement que par une
//   enveloppe alors qu'une sortie PRF existe : enveloppe réparée (reparation.ts) ; sinon la clé
//   reste gardée sur l'appareil (persist.ts).
// - Session toujours gardée sur l'appareil (persist.ts, chiffrée), jusqu'à « Se déconnecter »
//   (décision du propriétaire du 2 décembre, D42-65 : plus de case « Rester connecté »).
// - Coffre de profil (vaults.ts : pseudo, photo, langue, réglages), chiffré par une clé tirée de
//   K_compte. Le coffre privé, secrets de la messagerie, est à l'app : le serveur ne le donne au site que juste après
//   un geste de passkey, pour supprimer le compte avec ses identités ajoutées (supprimerTout).
// - Pseudo : règle et p_canon du moteur (engine/index.ts, moteurPseudo).
// - Déconnexion : le serveur oublie la session (au mieux) ; l'appareil efface la base de
//   persist.ts (session gardée ET clé locale), K_compte et le clair des coffres.
import * as api from "./api";
import { netParDefaut, type Ceremonie, type Net, type Preuve } from "./api";
import { clesDuCompte, enveloppePrf, enveloppeRecup, ouvrirEnveloppesPrf, ouvrirRecup, type ClesCompte } from "./keys";
import { creerCoffre, ouvrir, priveDeJson, profilDeJson, profilEnJson, type Coffre, type Profil, type ThemeCompte } from "./vaults";
import { lienPasskey, nomAppareil, ouvrirEtiquette, scellerEtiquette } from "./device";
import { effacer, idbDuNavigateur, lire, lireCle, lireGen, retirerAnciens, sauver, sauverCle, sauverGen } from "./persist";
import { reparer, type Lien, type Resultat } from "./reparation";
import * as recupCle from "./recup";
import { creer, obtenir, optionsAssertion, optionsCreation, passkeysDisponibles, prfApresCreation, signalerInconnue, type Creation, type Parcours } from "./webauthn";
import { b64u, unb64u } from "../engine/pure";
import { entreePrf, moteurPseudo, type MoteurPseudo } from "../engine/index";
import { accountFlag } from "../app/account-flag.svelte";
export { CompteError, type Demande, type EtatServeur, type Geste } from "./api";
export { passkeysDisponibles };
export { estMobile } from "./device";
export type { Parcours };

type Bytes = Uint8Array<ArrayBuffer>;

type Deps = {
  net: Net;
  idb: () => IDBFactory | null;
  agent: () => string;
  pseudo: () => Promise<MoteurPseudo>;
  /** E_prf du moteur (32 octets). */
  ePrf: () => Promise<Uint8Array>;
  /** Compte ouvert ici, vu par la coque (en-tête, menu, onglets ; app/account-flag.svelte.ts). */
  signalerOuvert: (ouvert: boolean) => void;
  /** Lance `f` dans `ms`. */
  planifier: (ms: number, f: () => void) => void;
  maintenant: () => number;
  /** RP ID des passkeys (hôte du site) : signalUnknownCredential. */
  rpId: () => string;
};

const defaut = (): Deps => ({
  net: netParDefaut(),
  idb: idbDuNavigateur,
  agent: () => globalThis.navigator?.userAgent ?? "",
  pseudo: moteurPseudo,
  ePrf: entreePrf,
  signalerOuvert: (v) => void (accountFlag.connected = v),
  planifier: (ms, f) => void setTimeout(f, ms),
  maintenant: () => Date.now(),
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
  /**
   * Bandeau de §12.4 : coffre illisible, ou plus ancien que celui déjà vu sur cet appareil (« coffre_recule »,
   * D42-43 ; décision du propriétaire du 6 décembre, campagne d'essais, n° 12 : bloqué et expliqué,
   * rien n'est effacé ni fusionné, sortie par « Se déconnecter »).
   */
  erreur = $state.raw<"coffre_illisible" | "coffre_recule" | undefined>(undefined);
  /**
   * Session fermée par le serveur (401 : connexion ailleurs, échéance,
   * bannissement) : la page de connexion le dit (campagne d'essais du 6 décembre, COMPTE-7 et 22).
   * En mémoire seulement ; remis à faux à l'ouverture suivante.
   */
  sessionFermee = $state(false);
  /** Session ouverte par la clé de récupération, pas encore renouvelée (Q10 : bandeau). */
  recupere = $state(false);
  /** Les données s'ouvrent ici grâce à une clé gardée sur l'appareil (§5.5 : dit à l'écran). */
  cleLocale = $state(false);
  /** Le compte vient d'être supprimé depuis cette page : l'écran de fin reste affiché. */
  supprime = $state(false);
  /** Session gardée sur l'appareil, même si sa réouverture a échoué faute de réseau. Faux après oubli ou déconnexion. */
  sessionGardee = $state(false);
  /** Geste grave demandé, en attente du téléphone ou accordé (demander, etatCompte). */
  demande = $state.raw<api.Demande | null>(null);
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
let connexionPrete: Prete | null = null;
let reauthPrete: Prete | null = null;
let ajoutPret: Prete | null = null;
let ePrfCache: Uint8Array | null = null;

/** Ajout de passkey en cours (deuxième geste attendu pour la sortie PRF). */
let ajoutEnCours: { etape: string; c: Creation; nom: string; parcours: Parcours; incertaine?: boolean } | null = null;
/** Connexion par passkey dont les données ne s'ouvrent pas ici : clé de récupération attendue. */
let cleAttendue: { ouv: api.Ouverture; prf: Bytes | null } | null = null;
/** Nouvelle clé de récupération montrée, pas encore enregistrée. */
let nouvelleCle: { r: Bytes; texte: string } | null = null;
/** Suppression du compte envoyée, réponse perdue : un 401 dit alors qu'elle est faite, et ceci vide l'appareil. */
let suppressionEnvoyee: (() => Promise<void>) | null = null;

const fraiche = (p: Prete | null): p is Prete => p !== null && deps.maintenant() - p.recue < VALIDITE_MS;

function oublierEtapes(): void {
  cleAttendue?.prf?.fill(0);
  nouvelleCle?.r.fill(0);
  cleAttendue = nouvelleCle = ajoutEnCours = null;
  connexionPrete = reauthPrete = ajoutPret = null;
}

/** Efface tout ce que la page tient du compte (ce que fait aussi un rechargement). */
function oublierMemoire(): void {
  ouverte?.kCompte.fill(0);
  ouverte = suppressionEnvoyee = null;
  oublierEtapes();
  account.etat = "absent";
  // La coque (« Mon compte », « Déconnexion ») suit l'état, par tous les chemins : déconnexion
  // ici ou dans un autre onglet (ecouterAutresOnglets n'appelait que oublierMemoire), session échue.
  deps.signalerOuvert(false);
  account.profil = account.erreur = undefined;
  account.recupere = false;
  account.cleLocale = false;
  account.sessionGardee = false;
  account.demande = null;
  cleDepuis = null;
  pseudoDu = null;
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

/**
 * Session fermée par le serveur : oubliée sur l'appareil, et dite sur la page de connexion. Rouverte
 * depuis dans un autre onglet (autre jeton gardé) : reprise ici, jamais effacée.
 */
async function oublierFermee(jeton = ouverte?.jeton): Promise<void> {
  oublis++;
  oublierMemoire();
  await ecritures;
  const restant = await jetonGarde();
  if (restant !== undefined && restant !== jeton) return restaurer().catch(() => undefined);
  const idb = deps.idb();
  if (idb) await effacer(idb).catch(() => undefined);
  account.sessionFermee = true;
}

async function oublierAppareil(): Promise<void> {
  oublis++;
  oublierMemoire();
  const idb = deps.idb();
  // Une écriture en cours ne revient pas après l'effacement.
  await ecritures;
  if (idb) await effacer(idb).catch(() => undefined);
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
  // Plus grand gen vu (D42-43) : retour en arrière refusé à la connexion suivante.
  await sauverGen(idb, o.h, o.profil.gen).catch(() => undefined);
  if (ouverte !== o) return;
  await sauver(idb, { jeton: o.jeton, h: o.h, kCompte: o.kCompte, credId: o.credId, parRecup: account.recupere, genProfil: o.profil.gen }).catch(() => undefined);
}

type Source = { blob: Uint8Array; gen: number } | { relire: number };

/** Ouvre la session : coffre de profil déjà lu, ou à relire (`relire`). */
async function ouvrirSession(s: { jeton: string; h: Bytes; kCompte: Bytes; credId: Bytes | null; recupere: boolean; cleLocale: boolean; restauree?: boolean; profil: Source }): Promise<void> {
  const avant = oublis;
  const cles = await clesDuCompte(s.kCompte);
  // Coffre donné par le serveur à la connexion : jamais plus ancien que le dernier vu sur cet appareil
  // pour ce compte (D42-43 ; sans base, ou autre compte : aucun contrôle).
  const idb = deps.idb();
  const dejaVu = (idb ? await lireGen(idb, s.h).catch(() => null) : null) ?? 0;
  const src = s.profil;
  let profil: Coffre<Profil>;
  try {
    // Session gardée (« relire ») : son gen n'est réécrit qu'à memoriser ; le plus grand gen vu
    // compte aussi (COMPTE-1 et 2).
    const gen = "relire" in src ? Math.max(src.relire, dejaVu) : src.gen;
    if (gen < dejaVu) throw new Error("coffre_recule");
    profil = creerCoffre<Profil>({
      sorte: "profil",
      cle: cles.profil,
      h: s.h,
      transport: { lire: () => api.lireCoffre(deps.net, s.jeton, "profil"), ecrire: (ifGen, blob) => api.ecrireProfil(deps.net, s.jeton, ifGen, blob) },
      versJson: profilEnJson,
      deJson: profilDeJson,
      valeur: "blob" in src ? profilDeJson(await ouvrir("profil", cles.profil, s.h, src.blob, src.gen)) : (undefined as unknown as Profil),
      gen,
      // Chaque gen authentifié plus grand est retenu tout de suite (D42-43), sauf si la session est oubliée depuis.
      surGen: idb ? (g) => ecrireAppareil(async () => (avant === oublis ? sauverGen(idb, s.h, g) : undefined)) : undefined,
    });
    if ("relire" in src) await profil.relire();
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
  ouverte = { jeton: s.jeton, h: s.h, kCompte: s.kCompte, cles, credId: s.credId, profil };
  recenteDepuis = s.restauree ? null : deps.maintenant();
  account.profil = profil.valeur;
  account.etat = "ouvert";
  deps.signalerOuvert(true); // avec l'état, ni avant ni après (la barre du bas suit l'état)
  account.supprime = false;
  account.recupere = s.recupere;
  cleDepuis = s.recupere && !s.restauree ? deps.maintenant() : null;
  account.cleLocale = s.cleLocale;
  const o = ouverte;
  await memoriser(o);
  // Passkey qui n'ouvre pas les données ici : l'appareil garde K_compte (§5.5).
  if (s.cleLocale && !s.restauree) await garderCle(o);
  if (ouverte !== o) throw new Error("session_oubliee");
  // Aucun mois connu : le compte à rebours des 6 mois part d'ici.
  if (o.profil.valeur.cleVerifiee === undefined) void noterCleVerifiee().catch(() => undefined);
}

async function ePrf(): Promise<Uint8Array> {
  return (ePrfCache ??= await deps.ePrf());
}

/** Pseudo affiché et p_canon ; réservé : Error("pseudo_reserve"). */
async function pseudoCanon(p: string): Promise<{ affiche: string; pCanon: string }> {
  const s = await deps.pseudo();
  const affiche = s.pseudoNouveau(p);
  const pCanon = s.pseudoCanon(affiche);
  if (s.pseudoReserve(pCanon)) throw new Error("pseudo_reserve");
  return { affiche, pCanon };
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

/**
 * f, l'envoi d'une passkey au serveur (passkeys/fin) : une fin sans réponse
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
export async function seConnecter(parcours: Parcours, preuve: () => Promise<Preuve>): Promise<"ouvert" | "cle_requise"> {
  let c = connexionPrete;
  connexionPrete = null;
  if (!fraiche(c)) c = { ...(await api.connexionDebut(deps.net)), recue: deps.maintenant() };
  const a = await obtenir(optionsAssertion(c.options, await ePrf(), parcours));
  let ouv: api.Ouverture;
  try {
    ouv = await api.connexionFin(deps.net, { etape: c.etape, credential: a.credential, persistante: true }, await preuve());
  } catch (e) {
    a.prf?.fill(0);
    throw e;
  }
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
    await garde(() => ouvrirSession({ jeton: ouv.session, h: ouv.h, kCompte: kCompte!, credId: ouv.credId, recupere: false, cleLocale: parEnveloppe === null, profil: { blob: ouv.blobProfil, gen: ouv.genProfil } }));
  } catch (e) {
    kCompte.fill(0);
    a.prf?.fill(0);
    throw e;
  }
  const o = ouverte!;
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
export async function ouvrirAvecCle(saisie: string, preuve: () => Promise<Preuve>): Promise<Resultat | "recup"> {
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
  let o: api.OuvertureRecup;
  try {
    o = await api.recup(deps.net, { aR, persistante: true }, p);
  } catch (e) {
    kekR.fill(0);
    throw e;
  } finally {
    aR.fill(0);
  }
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
    await garde(() => ouvrirSession({ jeton: o.session, h: o.h, kCompte, credId: null, recupere: true, cleLocale: false, profil: { blob: o.blobProfil, gen: o.genProfil } }));
  } catch (e) {
    kCompte.fill(0);
    throw e;
  }
  // La clé vient de servir : elle est donc en main (rappel des 6 mois).
  void noterCleVerifiee().catch(() => undefined);
  return "recup";
}

/**
 * Clé retapée après une connexion par passkey dont les données ne s'ouvraient pas : Env_r est lue
 * par la session de la passkey et ouverte sur l'appareil (une autre clé : cle_autre_compte). Pas de
 * recup : une seule session du site par compte, celle qu'elle ouvrirait fermerait celle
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
    await garde(() => ouvrirSession({ jeton: att.ouv.session, h: att.ouv.h, kCompte, credId: att.ouv.credId, recupere: false, cleLocale, profil: { blob: att.ouv.blobProfil, gen: att.ouv.genProfil } }));
  } catch (e) {
    kCompte.fill(0);
    throw e;
  }
  void noterCleVerifiee().catch(() => undefined);
  return res;
}

// --- Réauthentification (session récente, 5 min) --------------------------------------------------

// Le serveur compte 5 min ; moins ici, pour que l'action commencée ait le temps de finir.
const RECENTE_MS = 180_000;
let recenteDepuis: number | null = null;
// Le serveur compte 15 min pour qu'une preuve s'ajoute à l'autre ; moins ici, pour la même raison.
const PREUVE_MS = 780_000;
let cleDepuis: number | null = null;
/** Clé de récupération prouvée au serveur, encore assez récente pour s'ajouter à une passkey. */
export const cleProuvee = (): boolean => cleDepuis !== null && deps.maintenant() - cleDepuis < PREUVE_MS;
/** Connexion ou geste de passkey de moins de 3 min : une action sensible peut commencer sans autre geste. */
export const sessionRecente = (): boolean => recenteDepuis !== null && deps.maintenant() - recenteDepuis < RECENTE_MS;

/** Charge la cérémonie de réauthentification avant le clic (écran qui en aura besoin). */
export async function preparerReauth(): Promise<void> {
  const o = ouverteOuErreur();
  const [c] = await Promise.all([garde(() => api.reauthDebut(deps.net, o.jeton)), ePrf()]);
  reauthPrete = { ...c, recue: deps.maintenant() };
}

/** Assertion de réauthentification ; rend la passkey qui a signé (la session lui est liée). */
async function reauthLien(o: Ouverte): Promise<Lien> {
  let c = reauthPrete;
  reauthPrete = null;
  if (!fraiche(c)) c = { ...(await garde(() => api.reauthDebut(deps.net, o.jeton))), recue: deps.maintenant() };
  const a = await obtenir(optionsAssertion(c.options, await ePrf()));
  const envs = await garde(() => api.reauthFin(deps.net, o.jeton, c.etape, a.credential));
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

// --- Gestes graves (D42-225 ; conception du compte par passkey §3.8) ------------------------------

/** Le geste grave peut-il se faire ? Sinon la demande part au téléphone (account.demande). Session récente. */
export async function demander(geste: api.Geste): Promise<boolean> {
  const o = ouverteOuErreur();
  account.demande = await garde(() => api.demander(deps.net, o.jeton, geste));
  return account.demande === null || account.demande.accord;
}

export async function annulerDemande(): Promise<void> {
  const o = ouverteOuErreur();
  await garde(() => api.annulerDemande(deps.net, o.jeton));
  account.demande = null;
}

/** La clé tapée confirme que c'est la personne (session récente) ; avec une passkey : plus d'attente. R ne part pas. */
export async function confirmerParCle(saisie: string): Promise<void> {
  const o = ouverteOuErreur();
  const r = await recupCle.lire(saisie);
  const { aR, kekR, vR } = await recupCle.derivees(r);
  for (const x of [r, kekR, vR]) x.fill(0);
  try {
    await garde(() => api.reauthCle(deps.net, o.jeton, aR));
  } finally {
    aR.fill(0);
  }
  if (ouverte !== o) return;
  recenteDepuis = cleDepuis = deps.maintenant();
}

// --- Téléphone (30 décembre 2026 ; conception du compte par passkey §3.7) --------------------------

/** Code à taper sur un téléphone pour le connecter (session récente) ; en connecter un déconnecte l'autre. */
export async function codeTelephone(): Promise<{ code: string; fin: number }> {
  const o = ouverteOuErreur();
  return garde(() => api.codeTelephone(deps.net, o.jeton));
}

/** Déconnecte le téléphone (session récente) ; `passkey` : retire aussi la passkey qui l'a connecté (409 derniere). */
export async function fermerTelephone(passkey: boolean): Promise<void> {
  const o = ouverteOuErreur();
  await garde(() => api.fermerTelephone(deps.net, o.jeton, passkey));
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

/** Charge la cérémonie d'ajout (session récente) avant le clic ; « recent » : confirmerParPasskey d'abord ; « attente » : demander d'abord. */
export async function preparerAjout(): Promise<"pret" | "recent" | "attente"> {
  const o = ouverteOuErreur();
  try {
    const [c] = await Promise.all([garde(() => api.passkeysDebut(deps.net, o.jeton)), ePrf()]);
    ajoutPret = { ...c, recue: deps.maintenant() };
    return "pret";
  } catch (e) {
    if (e instanceof api.CompteError && e.status === 403 && (e.code === "recent" || e.code === "attente")) return e.code;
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
export async function ajouterPasskey(nom: string, parcours: Parcours = "defaut"): Promise<"ajoutee" | "sans_prf" | "second"> {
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
  await noterCleVerifiee().catch(() => undefined);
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
export const rappelCle = (): boolean => account.etat === "ouvert" && rappelCleDu(account.profil?.cleVerifiee, deps.maintenant());

/** Note le mois courant comme dernière preuve que la clé est en main (coffre de profil). */
async function noterCleVerifiee(): Promise<void> {
  const mois = moisDe(deps.maintenant());
  if (account.profil?.cleVerifiee === mois) return;
  await ecrireProfil({ cleVerifiee: mois });
}

/**
 * Vérifie une clé retapée SUR L'APPAREIL : l'enveloppe Env_r du compte est lue (session ouverte),
 * puis ouverte par la clé saisie ; juste si elle rend K_compte. Rien de la clé n'est envoyé.
 * Saisie mal formée : erreurs cle_recup_* du moteur. Juste : mois noté dans le coffre de profil.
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
  await noterCleVerifiee();
  return true;
}

export { groupeAVerifier, groupeJuste, fichierTexte, jourLocal, nomFichierCle } from "./recup";

// --- État du compte ---------------------------------------------------------------------------

/** GET /api/account : date de création, téléphone connecté. */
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
  const o = ouverteOuErreur();
  return garde(() => api.pseudoVerifier(deps.net, o.jeton, canon, affiche));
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
    deps.planifier(PSEUDO_MS, () => void ecrirePseudo(o).catch(() => undefined));
  }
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

const passager = (e: unknown): boolean => (e instanceof api.CompteError ? e.status >= 500 || e.status === 429 || e.status === 409 : e instanceof Error && e.message === "reseau");
// --- Rechargement, déconnexion ----------------------------------------------------------------

/** Au démarrage : rouvre la session gardée sur l'appareil ; sinon rien. Session échue : oubliée. */
export async function restaurer(): Promise<void> {
  if (ouverte) return;
  const avant = oublis;
  const idb = deps.idb();
  if (idb) await retirerAnciens(idb).catch(() => undefined);
  const s = idb ? await lire(idb) : null;
  /** Déconnexion, ou connexion faite entre-temps : la restauration s'arrête là. */
  const depassee = () => avant !== oublis || ouverte !== null;
  if (depassee()) return void s?.kCompte.fill(0);
  if (!s) return;
  account.etat = "verrouille";
  account.sessionGardee = true;
  // Barre du haut pendant la réouverture (point 2 du 4 décembre, même règle que les pages
  // d'information) : une session gardée → « Mon compte », jamais « Se connecter » un instant.
  // Session échue : oublierAppareil remet faux.
  deps.signalerOuvert(true);
  const local = idb ? await lireCle(idb, s.h) : null;
  const cleLocale = local !== null;
  local?.fill(0);
  if (depassee()) return void s.kCompte.fill(0);
  try {
    await ouvrirSession({ jeton: s.jeton, h: s.h as Bytes, kCompte: s.kCompte as Bytes, credId: s.credId as Bytes | null, recupere: s.parRecup, cleLocale, restauree: true, profil: { relire: s.genProfil } });
  } catch (e) {
    s.kCompte.fill(0);
    if (depassee()) return;
    // Session échue ou fermée ailleurs : cas attendu, l'appareil oublie la session sans erreur.
    if (e instanceof api.CompteError && e.status === 401) return oublierFermee(s.jeton);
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
  // Pseudo changé et pas encore écrit dans le coffre : écrit maintenant ; réseau figé : perdu après
  // VIDER_MAX_MS, l'effacement a toujours lieu.
  let t: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([ouverte ? ecrirePseudo(ouverte).catch(() => undefined) : undefined, new Promise((r) => (t = setTimeout(r, VIDER_MAX_MS)))]);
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
    if (jeton !== undefined) void effacerEcrite(jeton);
  };
  return () => c.close();
}
/** Relecture du coffre au retour sur l'onglet : au plus une fois par minute. */
const RELECTURE_COFFRE_MS = 60_000;
let coffreRelu = 0;
/**
 * Retour sur l'onglet ou du réseau : une session gardée que le réseau a empêché d'ouvrir est
 * rouverte ; une session fermée ailleurs ou échue est vue tout de suite (401). Puis le coffre de profil
 * est relu : pseudo, photo ou réglages changés ailleurs.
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
    const profil = await garde(() => o.profil.relire());
    if (ouverte === o) account.profil = profil;
  } catch {
    // Réseau ou coffre illisible : le prochain retour réessaie.
  }
}

// --- Appareil ----------------------------------------------------------------------

/** Nom proposé pour une passkey créée ici : navigateur et système (device.ts), jamais envoyé en clair. */
export function nomAppareilIci(): string {
  return nomAppareil(deps.agent());
}

// --- Suppression du compte -------------------------------------------------------------------------

/**
 * Supprime le compte (§21.12, §3.6), après confirmerParPasskey (session récente). D'abord les
 * identités ajoutées par une app, par leur s_boite lu dans le coffre privé, sans session
 * (décision du propriétaire, 26 décembre 2026) ; un échec arrête tout avant la suppression du compte.
 * Puis le compte ; l'appareil l'oublie, et chaque passkey est signalée inconnue au gestionnaire là où
 * l'API existe.
 */
export async function supprimerTout(): Promise<void> {
  const o = ouverteOuErreur();
  const ids = (await garde(() => api.passkeys(deps.net, o.jeton))).map((p) => p.credId);
  const prive = await garde(async () => {
    const { blob, gen } = await api.lireCoffre(deps.net, o.jeton, "prive");
    return priveDeJson(await ouvrir("prive", o.cles.prive, o.h, blob, gen));
  });
  for (const x of (prive.inconnus?.identites ?? []) as { boite: string }[]) await api.supprimerIdentite(deps.net, x.boite);
  const oublier = async () => {
    account.supprime = true; // avant que la session disparaisse : l'écran de fin reste monté
    await oublierAppareil();
    annoncerDeconnexion();
    for (const id of ids) await signalerInconnue(deps.rpId(), id);
  };
  try {
    await garde(() => api.supprimer(deps.net, o.jeton));
  } catch (e) {
    if (ouverte === o && (!(e instanceof api.CompteError) || e.status >= 500)) suppressionEnvoyee = oublier;
    throw e;
  }
  await oublier();
}
