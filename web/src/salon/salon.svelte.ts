// État du salon pour les écrans : relie le client (client.ts), le fil
// (conversation.ts) et les étapes de l'interface (lien, mot de passe, explication, salon prêt,
// conversation, fin). Une seule session de salon par page, en mémoire seulement. Gardés sur
// l'appareil : la preuve de membre (preuve.ts) et, dans « Mes salons » (D42-69,
// storage/partages.svelte.ts), le retour d'un clic du salon où l'on est entré (jeton, siège,
// pseudonyme, couleur, K_maître_s courante : vaut le mot de passe pour ce salon ; avec un compte,
// toujours scellé par la clé de la liste, que seule une passkey du compte rend : décision du
// propriétaire du 6 décembre), jamais le mot de passe. Les secrets (K_lien, S_gestion, clés) sont
// effacés de la mémoire à `oublier` (fin, départ, exclusion, page quittée).
// Retour sur le même appareil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5) :
// l'état MLS du membre, le journal des messages déchiffrés encore en vie et les profils signés des
// autres sont gardés chiffrés (preuve.ts, `ecrireEtat`), réécrits environ 1 s après chaque
// changement et quand la page est cachée ; effacés à la fin du salon, à l'exclusion, à
// « Quitter ». Au retour (« Mes salons », preuve de membre), l'état relu reprend la même identité
// et le rattrapage relit le reste ; sinon une ligne dit que les messages d'avant ne sont pas
// lisibles sur cet appareil.
import { generatePassword, passwordKey } from "../engine/index";
import { loadSalonEngine, type ClesSalon, type ProfilSigne, type Regle, type SalonEngine } from "./engine";
import * as api from "./api";
import { SvelteSet } from "svelte/reactivity";
import { ClientSalon, type EnveloppeRecue, type EvClient, type Fin } from "./client";
import { Conversation, PLAFOND_LECTURE_MS, oublierDecoupes, type Bulle, type PieceInfo } from "./conversation";
import { Appel } from "./appel";
import { droitAppel, offresAppel, relaisGratuit } from "./appel-offre";
import { signalAppel, sonnerieAppel } from "./sons";
import { lotJetonsAcces } from "../paiement/appel";
import { AFFICHE_MAX, PHOTO_MAX, PIECE_MAX, causeLecture, envoyerPiece, lectureDefinitive, lirePiece } from "./pieces";
import { sorteDe, typeAffichage } from "./affichage";
import { FileEnvois, voieDe } from "./envois.svelte";
import { fermerVisionneuse } from "./visionneuse.svelte";
import { previewable } from "../media/dimensions";
import { stripMetadata } from "../media/strip";
import { clickDownload, REVOKE_AFTER_MS } from "../viewers/save";
import { preparer, oublier as oublierPreparation, type Duree } from "./creation";
import { lienGestionDans, lienSalon } from "./liens";
import { captcha as captchaDuServeur, ctx as transferCtx, type Captcha } from "../transfer/api";
import { isRiskyName } from "../transfer/safety";
import type { CaptchaProof } from "../index";
import { CAPTCHA_MIN_MS } from "../transfer/client";
import { solvePow } from "../captcha/pow";
import { b64u } from "../engine/pure";
import { lireFragment, garderPourOnglet, oublierLienOnglet } from "./liens";
import { exclure } from "./exclusion";
import * as preuve from "./preuve";
import { surHistoriqueEfface } from "./historique";
import { apresRenouvellement, apresRetrait, envoyesAvant, sansLePlusAncien, sansMessage, sansRepeterProfil } from "./journal";
import { cadenceEtat, type CadenceEtat } from "./cadence-etat";
import { enSilence, finSilence } from "./son";
import { MEME_FIN_MS, seuilAAfficher, type Averti } from "./fermeture";
import { SuiviAppel } from "./suivi-appel";
import { createZip, zipName, ZIP_BLOB_MAX_SMALL } from "../zip/store-zip";
import { cleMembreLocal, indexMembre } from "../engine/index";
import { KDF_CREATE } from "../engine/pure";

import { creerSalon as creerAvecSession, profilPourSalon, CompteError } from "../account/session.svelte";
import { finirSalon, memoriserSalon, retourPour, retourFermePour, gestionPour } from "../storage/partages.svelte";
import { surOuverture } from "../storage/cle-liste";
import { listeApresChargement, verrouillee } from "./confirmation.svelte";
import { brancherAppel } from "../app/arriere-plan";
import { surDeverrouillage } from "../app/verrou.svelte";
import type { Partage } from "../storage/partages";
import { unb64u } from "../engine/pure";
import { maintenance, rafraichir as rafraichirEtat } from "../maintenance/etat.svelte";

export type Etape = "vide" | "chargement" | "motdepasse" | "explication" | "pret" | "conversation" | "fin" | "gestion";
export type ErreurEntree = { code: "bad_password"; essais: number } | { code: "introuvable" | "invitation_changee" | "modere" | "complet" | "limite" | "debit" | "reseau" | "serveur" | "indisponible"; retryS?: number };

/** Ce que les écrans lisent (réactif). `rev` change à chaque événement du fil. */
export const vue = $state({
  etape: "vide" as Etape,
  rev: 0,
  erreur: null as ErreurEntree | null,
  /** Échéance du salon (ms, horloge de l'appareil). */
  finMs: 0,
  places: 0,
  /**
   * Salon complet, dit par `meta` dès l'ouverture du lien (SALON-ACCES-24) : le mot de passe
   * n'est pas demandé tant qu'il l'est.
   */
  complet: false,
  /**
   * Connexion bloquée pour ce salon après des mots de passe faux (décision n° 7 du 6 décembre) :
   * heure (ms, horloge de l'appareil) où « Continuer » redevient possible ; 0 sinon.
   */
  bloqueJusqua: 0,
  /** Étape du bouton « Continuer » ou « Entrer » (SALON-ACCES-25) : affichée pendant l'attente. */
  etapeEntree: null as null | "mdp" | "robot" | "entree",
  /**
   * Salon rechargé avant la confirmation (décision du propriétaire du 6 décembre, campagne
   * d'essais) : ce salon est gardé dans « Salons », mais la liste est fermée dans cette page ; la
   * page du mot de passe propose d'abord la confirmation par passkey (reprendreApresConfirmation).
   * Le mot de passe reste le repli.
   */
  retourFerme: false,
  createur: false,
  /** Nom du salon (contexte du groupe MLS, chiffré, D42-69), ou null : « Salon » est affiché. */
  nom: null as string | null,
  /**
   * Renommage demandé ici (créateur) : en attente de l'écho de son Commit, accepté (le nom est
   * celui du groupe), ou refusé après coup ; null : rien en cours. Le succès n'est dit qu'à l'écho.
   */
  renommage: null as null | { etat: "attente" | "accepte" | "refuse"; nom: string; raison?: "ancienne_version" | "abandon" },
  /**
   * Salon prêt (créateur) : lien d'invitation, mot de passe, lien de gestion (affichés, jamais
   * gardés : le lien de gestion est montré d'emblée, pour être gardé à la main).
   */
  pret: null as { lien: string; mdp: string; gestion: string } | null,
  /** Créateur, après une exclusion ou « Nouveau lien d'invitation » : la nouvelle invitation (affichée, jamais gardée en clair). */
  /** `sansColis` (D42-113) : sièges à qui donner le nouveau lien (aucune clé de retour valable). */
  nouvelleInvitation: null as { lien: string; mdp: string; sansColis: number[] } | null,
  /** Lien de gestion ouvert seul (« #s… ») : sièges occupés, ou null. */
  gestionSeule: null as { present: number } | null,
  monPseudo: null as string | null,
  /** Silencieux (v3 §14.4) : 0 = son actif, -1 = toujours, sinon échéance (ms). Gardé dans la preuve de membre chiffrée. */
  silence: 0,
  connexion: "connexion" as "connexion" | "ouvert" | "coupe",
  dansLeGroupe: false,
  /** Envoi retenu par le moteur depuis cet instant, ou null. */
  attenteDepuis: null as number | null,
  /** Pourquoi l'envoi attend (SALON-ACCES-11) : départ reçu, mise à jour des clés, hors du groupe. */
  attenteRaison: null as null | "retrait" | "cles" | "groupe",
  /** Limite de trames du serveur (0x0B) : heure où l'envoi en attente repart (affichage seulement). */
  ralentiJusqua: null as number | null,
  fin: null as Fin | null,
  /** Heure (ms, horloge de l'appareil) où cette page a vu le salon se terminer, ou null : affichage seulement. */
  finLe: null as number | null,
  /** Créateur délogé : « Reprendre la main ici » est proposé (le lien lui-même n'est pas dans cet état : reprendreLaMain). */
  reprise: false,
  /** Le serveur offre les appels audio et vidéo (relais TURN configuré ; gratuits 2 min, D42-66). */
  appels: false,
  /**
   * Un pass Plus ou Pro payé est gardé sur cet appareil (lecture locale, salon/appel-offre.ts) :
   * appels sans limite ; les boutons restent actifs pendant l'attente des appels gratuits.
   */
  offreAppel: false,
  /**
   * Un pass Plus ou Pro payé est gardé sur cet appareil (lecture locale) : « Renouveler le salon »
   * est proposé au créateur (D42-64 ; le serveur exige un jeton anonyme de ces offres).
   */
  offrePayante: false,
  /**
   * Meilleure offre gardée sur cet appareil (même lecture) : durées proposées au renouvellement
   * (3 jours : Plus ; 7 jours : Pro ; décision du propriétaire du 6 décembre).
   */
  offreSalon: "free" as "free" | "plus" | "pro",
  /**
   * Lien de gestion collé dans la conversation (32), jamais envoyé : « proposee »
   * (membre : retrouver les droits ?), « deja » (déjà créateur), « autre » (pas ce salon),
   * « horsligne », « fait », ou null. Le secret lui-même n'est jamais dans cet état.
   */
  gestionCollee: null as "proposee" | "deja" | "autre" | "horsligne" | "erreur" | "fait" | null,
  /**
   * Créateur délogé (écran de fin) : « possible » si le lien de gestion est encore sur l'appareil
   * (historique local, ou lien de gestion ouvert dans cet onglet) ; « lien » sinon (il faut
   * rouvrir le lien de gestion) ; null hors de ce cas.
   */
  detruireFin: null as "possible" | "lien" | null,
  /** Alerte de fin en cours (minutes restantes), aussi montrée dans l'appel ; null sinon. */
  alerteFin: null as number | null,
});

/**
 * Créateur délogé : lien d'invitation pour reprendre la main. Hors de l'état réactif (app/link.ts :
 * une clé de lien n'y va jamais) ; oublié avec le salon (oublier).
 */
let lienReprise: string | null = null;
/**
 * S_gestion encore dans cet onglet : lien de gestion ouvert seul (« #s », gardé en mémoire).
 * Copie à mettre à zéro, ou undefined.
 */
function gestionLocale(): Uint8Array<ArrayBuffer> | undefined {
  return gestionColle?.slice();
}

/**
 * Créateur délogé (35) : « Détruire le salon » depuis l'écran de fin, avec le lien de
 * gestion encore sur l'appareil (relu à la demande, jamais gardé pour cela) ; seul J_gestion part.
 * Rend vrai si le salon est détruit.
 */
export async function detruireApresDelogement(): Promise<boolean> {
  const f = lienReprise ? lireFragment(lienReprise.slice(lienReprise.lastIndexOf("#"))) : null;
  if (!f) return false;
  const g = gestionLocale();
  f.cle.fill(0);
  if (!g) {
    vue.detruireFin = "lien";
    return false;
  }
  const eng = s?.eng ?? (await loadSalonEngine().catch(() => null));
  if (!eng) {
    g.fill(0);
    return false;
  }
  const j = eng.jetonGestion(g);
  const gestion = lienSalon(location.origin, "s", g, import.meta.env.BASE_URL);
  g.fill(0);
  try {
    await api.detruire(net(), j);
    // « Salons » : l'entrée passe tout de suite dans « Terminés » (ROBUSTESSE-1).
    void finirSalon({ gestion, invitation: "" }, "detruit");
    vue.fin = "detruit";
    vue.finLe = Date.now();
    vue.reprise = false;
    vue.detruireFin = null;
    lienReprise = null;
    oublierLienOnglet();
    return true;
  } catch {
    return false;
  } finally {
    j.fill(0);
  }
}

/**
 * « Reprendre la main ici » : rouvre le lien d'invitation (mot de passe redemandé), sur la
 * page, sans le remettre dans l'adresse ni l'historique du navigateur (audit du 5 décembre).
 */
export function reprendreLaMain(): void {
  const l = lienReprise;
  lienReprise = null;
  const f = l ? lireFragment(l.slice(l.lastIndexOf("#"))) : null;
  if (f?.sorte === "c") void ouvrirInvitation(f.cle).finally(() => f.cle.fill(0));
}

type Session = {
  eng: SalonEngine;
  kLien: Uint8Array<ArrayBuffer>;
  cles?: ClesSalon;
  meta?: api.Meta;
  client?: ClientSalon;
  conv?: Conversation;
  /** Appel audio ou vidéo du salon (un seul à la fois). */
  appel?: Appel;
  sGestion?: Uint8Array<ArrayBuffer>;
  /** S_gestion venu d'un lien de gestion collé (pas de l'historique) : abandonné si le serveur le refuse. */
  gestionColle?: boolean;
  /** K_lien de l'invitation d'origine, gardé après une rotation pour la preuve de membre. */
  lienOrigine?: Uint8Array<ArrayBuffer>;
  couleur?: number;
  /** Notre photo pour ce salon (pièce chiffrée, v3 §7.2), annoncée dans notre profil. */
  avatar?: { r: Uint8Array; piece: Uint8Array; palier: number } | null;
  /** Ses octets (JPEG ré-encodé), en mémoire de l'onglet seulement : aperçu pour la changer. */
  photo?: Uint8Array | null;
  /** Numéro du dernier choix de photo : seul le dernier compte. */
  choixPhoto?: number;
  /** Preuve de membre (D41-26) : index et clé locale (non extractible), tirés de l'invitation d'origine. */
  preuve?: { index: Uint8Array<ArrayBuffer>; cle: CryptoKey | null; sel: Uint8Array<ArrayBuffer> | null };
  /** K_maître_s courante (réécrite à chaque rotation) : seulement pour la preuve de membre. */
  kMaitre?: Uint8Array<ArrayBuffer>;
  /** graine_retour gardée (retour de « Salons » ou preuve de membre ; D42-113). SECRET. */
  graine?: Uint8Array<ArrayBuffer>;
  /** Mot de passe courant du salon, créateur seulement (D42-113) : gardé scellé dans « Salons ». SECRET. */
  mdp?: string;
  /** Dernière alerte de fin affichée (gardée dans la preuve de membre : pas de doublon au rechargement). */
  averti?: Averti | null;
  /** Heure où l'alerte de fin quitte l'appel (ms). */
  alerteJusqua?: number;
  /** Arrête la minuterie des alertes de fin. */
  arretAlerte?: () => void;
  /** Dernière entrée écrite dans « Mes salons » (D42-69) : rien n'est réécrit si rien n'a changé. */
  memorise?: string;
  /** État gardé sur l'appareil (campagne d'essais, n° 5). */
  garde?: Garde;
  stop: (() => void)[];
};

/** État du salon gardé sur l'appareil : index, journal, carnet, écriture en cours. */
type Garde = {
  index?: Uint8Array<ArrayBuffer>;
  /** Messages déchiffrés encore en vie (enveloppes encodées), en ordre de rang. */
  journal: preuve.EntreeJournal[];
  /** Profils signés des autres sièges (message `carnet`), relayés à qui l'on fait entrer. */
  carnet: Map<number, ProfilSigne>;
  /** Cadence des écritures : la première tout de suite, puis au plus une par seconde. */
  cadence: CadenceEtat;
  ecriture: Promise<void>;
  /** Plus d'écriture planifiée (page quittée, salon fini). */
  arrete: boolean;
  /** Effacement demandé : aucune écriture ne passe plus. */
  efface: boolean;
  /** Notre profil signé n'a pas encore pu partir (hors du groupe). */
  carnetEnAttente: boolean;
  /** Ligne « messages d'avant illisibles » à montrer à la première liste où d'autres sont là. */
  historique: "arrivee" | null;
};
/** Messages gardés au plus dans le journal (les plus anciens partent d'abord). */
const JOURNAL_MAX = 500;
/** Écriture de l'état gardé, au plus une fois par seconde (la première d'une rafale sans attendre). */
const ETAT_DIFFERE_MS = 1_000;
let s: Session | undefined;

const net = (): api.Net => api.netParDefaut();
const ouvrirWS = (url: string) => new WebSocket(url) as unknown as import("./client").WsLike;

/** Le fil courant (null avant l'entrée). */
export function conversation(): Conversation | null {
  return s?.conv ?? null;
}
/** Appel du salon (état lu après `vue.rev`), ou null hors d'un salon. */
export function appel(): Appel | null {
  return s?.appel ?? null;
}
// En appel (micro demandé ou appel en cours), l'app n'est jamais verrouillée (app/verrou.svelte.ts).
brancherAppel(() => s?.appel?.etat === "dans" || s?.appel?.etat === "entree");

// Lignes système des appels (conception du 9 décembre, §3), une suite par session, locale.
const suivis = new WeakMap<Session, SuiviAppel>();
function suivreAppel(x: Session): void {
  const a = x.appel;
  if (!a || !x.conv || !x.client) return;
  let suivi = suivis.get(x);
  if (!suivi) suivis.set(x, (suivi = new SuiviAppel(x.client.siege, () => performance.now())));
  for (const e of suivi.suivre({ etat: a.etat, sonnerie: a.sonnerie, manque: a.manque, camera: a.camera, debut: a.debut })) x.conv.appel(e.sorte, e.siege, e.video, e.dureeS);
}
/** « Refuser » l'appel qui sonne : la ligne du fil dit « refusé », pas « manqué ». */
export function refuserAppel(): void {
  if (s) suivis.get(s)?.refuse();
  s?.appel?.refuser();
}
export function moteur(): SalonEngine | null {
  return s?.eng ?? null;
}

/** Change à chaque salon ouvert, créé ou quitté : une ouverture encore en attente s'arrête d'elle-même. */
let ouverture = 0;

/** Oublie tout (secrets mis à zéro, WebSocket fermé). */
export function oublier(): void {
  ouverture++;
  Object.assign(vue, { etape: "vide", erreur: null });
  if (!s) return;
  for (const f of s.stop) f();
  s.appel?.fermer();
  // Page quittée (salon encore ouvert) : l'état est gardé une dernière fois pour un retour.
  garderEtat(s);
  arreterEtat(s);
  s.client?.fermer();
  if (!s.client) s.cles?.free();
  s.kLien.fill(0);
  s.sGestion?.fill(0);
  s.graine?.fill(0);
  s.mdp = undefined;
  s.kMaitre?.fill(0);
  s = undefined;
  masques.clear();
  profilsEnVol.clear();
  oublierPieces();
  oublierDecoupes();
  Object.assign(vue, { pret: null, nouvelleInvitation: null, renommage: null, gestionSeule: null, monPseudo: null, nom: null, silence: 0, dansLeGroupe: false, attenteDepuis: null, attenteRaison: null, ralentiJusqua: null, createur: false, reprise: false, appels: false, offreAppel: false, offrePayante: false, offreSalon: "free", gestionCollee: null, detruireFin: null, alerteFin: null, complet: false, bloqueJusqua: 0, etapeEntree: null, retourFerme: false, places: 0 });
  lienReprise = null;
  oublierGestionCollee();
  // Sortie du salon : le lien gardé pour l'onglet part aussi (décision n° 4 du 6 décembre).
  oublierLienOnglet();
}

// --- Invité : lien, mot de passe -----------------------------------------------------------------

/** Lien « #c… » lu : secondes restantes et paramètres du mot de passe (meta), sans rien révéler de plus. */
export async function ouvrirInvitation(kLien: Uint8Array<ArrayBuffer>): Promise<void> {
  oublier();
  vue.etape = "chargement";
  const n = ouverture;
  const eng = await loadSalonEngine().catch(() => null);
  if (n !== ouverture) return; // autre lien ouvert, ou page quittée, pendant le chargement
  if (!eng) {
    vue.erreur = { code: "reseau" };
    vue.etape = "vide";
    return;
  }
  const x: Session = { eng, kLien: kLien.slice(), stop: [] };
  s = x;
  // Lien gardé pour l'onglet : un rechargement rouvre ce salon (décision n° 4 du 6 décembre).
  void garderPourOnglet("#c" + b64u(kLien));
  // Salon gardé dans « Mes salons » avec son retour (D42-69 ; scellé tant que la liste n'est pas
  // confirmée par la passkey dans cette page, décision du propriétaire du 6 décembre) : la place est reprise sans mot de passe, sans `meta` (après un
  // changement d'invitation, l'ancien lien n'y donne plus rien, le jeton si).
  const invitation = lienSalon(location.origin, "c", kLien, import.meta.env.BASE_URL);
  // Liste peut-être rouverte sans passkey (clé gardée sur l'appareil) : attendue avant de chercher
  // le retour d'un clic.
  await listeApresChargement().catch(() => undefined);
  const garde = await retourPour(invitation).catch(() => null);
  // Verrou d'ouverture posé (onglet rechargé) : pas de retour d'un clic sans passkey.
  const verrouille = verrouillee();
  if (s !== x) return;
  if (garde && !verrouille && (await reprendreParLeRetour(x, garde))) return;
  // Retour gardé mais liste fermée dans cette page (onglet rechargé avant la confirmation, ou
  // appareil sans clé de la liste, verrou posé ou non), ou verrou posé : la confirmation par
  // passkey est proposée avant le mot de passe (décision du 6 décembre).
  const ferme = (verrouille && garde !== null) || (await retourFermePour(invitation).catch(() => false));
  if (s !== x) return;
  const acces = eng.cleAcces(kLien);
  try {
    // 429 court (requêtes par minute de la connexion) : attendu une fois, sans rien essayer.
    const m = await api.metaPatient(net(), acces.k);
    if (s !== x) return;
    x.meta = m;
    // Lien de gestion ouvert juste avant dans cet onglet (« #s » seul, 32).
    if (gestionColle) {
      x.sGestion = gestionColle.slice();
      x.gestionColle = true;
    } else {
      // Créateur qui ouvre sa propre invitation sur cet appareil (point 20) : son lien de gestion
      // gardé dans « Salons » lui rend le siège du créateur (une seule personne, pas deux).
      // Traité comme un lien collé : refusé (autre salon), on entre comme simple membre.
      const g = await gestionPour(lienSalon(location.origin, "c", kLien, import.meta.env.BASE_URL)).catch(() => null);
      const f = g ? lireFragment(g) : null;
      if (s !== x) return;
      if (f?.sorte === "s") {
        x.sGestion = f.cle;
        x.gestionColle = true;
      }
    }
    const index = await indexMembre(kLien);
    const sel = await preuve.lireSel(index);
    if (s !== x) return;
    x.preuve = { index, cle: null, sel };
    vue.finMs = Date.now() + m.expiresInS * 1000;
    if (m.maxMembers > 0) vue.places = m.maxMembers;
    // Complet dès l'ouverture (SALON-ACCES-24) ; un membre qui revient (preuve sur l'appareil) a
    // déjà sa place : le mot de passe lui est demandé quand même.
    vue.complet = m.complet && !sel;
    vue.retourFerme = ferme;
    vue.etape = "motdepasse";
  } catch (e) {
    let erreur = erreurEntree(e);
    // Lien d'un salon où cet appareil a une place (preuve de membre), mais que le serveur ne
    // connaît plus : l'invitation a changé (exclusion, « Nouveau lien d'invitation »), le salon
    // vit peut-être encore (SALON-ACCES-1, B).
    if (erreur.code === "introuvable") {
      const sel = await indexMembre(kLien)
        .then((i) => preuve.lireSel(i))
        .catch(() => null);
      if (sel) erreur = { code: "invitation_changee" };
    }
    if (s !== x) return;
    vue.erreur = erreur;
    if (erreur.code === "introuvable" || erreur.code === "modere" || erreur.code === "invitation_changee") oublierLienOnglet();
    vue.etape = "vide";
  } finally {
    acces.k.fill(0);
    acces.v.fill(0);
  }
}

function erreurEntree(e: unknown): ErreurEntree {
  if (e instanceof api.SalonError) {
    if (e.code === "bad_password") return { code: "bad_password", essais: e.attemptsLeft ?? 0 };
    if (e.code === "moderated") return { code: "modere" }; // D42-77 : supprimé par l'administration
    if (e.code === "not_found") return { code: "introuvable" };
    if (e.code === "full") return { code: "complet" };
    if (e.code === "limit") return { code: "limite", retryS: e.retryS };
    if (e.code === "rate") return { code: "debit", retryS: e.retryS }; // limite générale des requêtes (7 décembre)
    return { code: e.status >= 500 ? "serveur" : "indisponible" };
  }
  return { code: "reseau" };
}

/**
 * Retour d'un clic depuis « Mes salons » (D42-69) : K_maître_s gardée redonne les clés du salon,
 * le jeton gardé reprend la place (même siège, même pseudonyme) ; créateur : S_gestion vient du
 * lien de gestion gardé. Rend faux si l'entrée est illisible.
 */
async function reprendreParLeRetour(x: Session, p: Partage): Promise<boolean> {
  const r = p.retour;
  if (!r) return false;
  let kMaitre: Uint8Array<ArrayBuffer>;
  try {
    kMaitre = unb64u(r.kMaitre) as Uint8Array<ArrayBuffer>;
  } catch {
    return false;
  }
  if (kMaitre.length !== 32) return false;
  if (p.sorte === "salon") {
    const g = lireFragment(p.gestion.slice(p.gestion.lastIndexOf("#")));
    if (g?.sorte !== "s") {
      kMaitre.fill(0);
      return false;
    }
    x.sGestion = g.cle;
  }
  // Entrée « rejoint » : sa clé est le lien d'origine (celui par lequel on est entré).
  if (p.sorte === "rejoint") x.lienOrigine = x.kLien.slice();
  x.kMaitre = kMaitre;
  x.couleur = r.couleur;
  x.graine = graineDe(r.graineRetour);
  if (p.sorte === "salon" && r.mdp) x.mdp = r.mdp;
  // État gardé sur cet appareil (campagne d'essais, n° 5) : lu avant de prendre les clés.
  const lu = await lireEtatGarde(r.jeton, r.siege);
  if (s !== x) {
    lu.etat?.etat.fill(0);
    return true; // autre salon ouvert pendant la lecture
  }
  const cles = x.eng.clesDepuisMaitre(kMaitre);
  x.cles?.free();
  x.cles = cles;
  vue.finMs = p.echeance;
  if (p.nom) vue.nom = p.nom;
  const { client, etat } = clientDeRetour(x, cles, r.jeton, r.siege, lu, p.nom);
  // Appels offerts par ce serveur : la reprise d'un clic ne passe pas par `rejoindre` (qui le
  // dit) ; « false » en dur cachait les appels à qui revenait par « Salons » (point 23 du
  // 4 décembre). GET /api/status (public, rien du salon) le dit ; lu s'il ne l'est pas encore.
  // Places : celles de l'état gardé ; 0 (inconnu, masqué à l'écran) jusqu'au prochain 0x10.
  demarrer(x, client, { jeton: r.jeton, siege: r.siege, seq: 0, nonce: new Uint8Array(16), expiresInS: Math.max(0, (p.echeance - Date.now()) / 1000), maxMembers: etat?.places || x.meta?.maxMembers || vue.places, budgetLeft: 0, appels: appelsDuServeur() ?? false });
  apresRetour(x, etat);
  if (appelsDuServeur() === null) void rafraichirEtat().then(() => void (s === x && (vue.appels = appelsDuServeur() ?? false)));
  if (p.nom && !client.nom) vue.nom = p.nom;
  vue.monPseudo = r.pseudo;
  envoyerProfil(x);
  vue.etape = "conversation";
  x.memorise = undefined;
  memoriser(x);
  return true;
}

/**
 * Salon rechargé avant la confirmation (décision du propriétaire du 6 décembre, campagne
 * d'essais) : après « Confirmer avec ma passkey » sur la page du mot de passe (la liste de
 * « Salons » est alors ouverte dans cette page : salon/confirmation.svelte.ts), le retour gardé
 * reprend la place, comme depuis « Salons ». Faux si aucun retour n'est revenu (salon absent de la
 * liste ou du coffre, retour jamais écrit) ou si la personne a déjà tapé le mot de passe : le mot
 * de passe reste le repli. Un seul essai à la fois (carte et écran verrouillé, même geste).
 */
let reprise: Promise<boolean> | null = null;
export function reprendreApresConfirmation(): Promise<boolean> {
  return (reprise ??= reprendre().finally(() => (reprise = null)));
}
// Écran verrouillé levé : la place d'un salon rechargé est reprise sans second geste.
if (__COMPTES__) surDeverrouillage(() => void (vue.retourFerme && reprendreApresConfirmation()));
async function reprendre(): Promise<boolean> {
  const x = s;
  if (!x || vue.etape !== "motdepasse" || vue.etapeEntree !== null) return false;
  const garde = await retourPour(lienSalon(location.origin, "c", x.kLien, import.meta.env.BASE_URL)).catch(() => null);
  if (s !== x || vue.etape !== "motdepasse" || vue.etapeEntree !== null) return false;
  vue.retourFerme = false;
  if (!garde || !(await reprendreParLeRetour(x, garde))) return false;
  vue.complet = false;
  vue.erreur = null;
  return true;
}

// Liste de « Salons » ouverte par la passkey (décision du propriétaire du 6 décembre) : le salon
// ouvert, gardé sans retour tant qu'elle était fermée, réécrit son entrée.
surOuverture(() => {
  if (!s) return;
  s.memorise = undefined;
  memoriser(s);
});

/** Appels offerts par ce serveur selon GET /api/status ; null : pas encore lu. */
function appelsDuServeur(): boolean | null {
  return maintenance.services ? maintenance.services.appels !== "ferme" : null;
}

/** Lien d'invitation par lequel on est entré (clé d'une entrée « rejoint »). */
function lienEntree(x: Session): string {
  return lienSalon(location.origin, "c", origineLien(x), import.meta.env.BASE_URL);
}

/**
 * Garde ou met à jour le salon dans « Mes salons » (D42-69) : seulement une fois entré (pseudonyme
 * accepté), avec le retour d'un clic ; créateur : son entrée « salon » (lien de gestion), avec
 * l'invitation courante. `aLEntree` : appelé par `entrer` juste AVANT d'afficher la conversation
 * (place prise, pseudonyme accepté), pour que l'entrée soit écrite avant ; rend l'écriture.
 */
function memoriser(x: Session, aLEntree = false): Promise<void> {
  const c = x.client;
  if (s !== x || !c || !vue.monPseudo || !x.kMaitre || (vue.etape !== "conversation" && !aLEntree)) return Promise.resolve();
  const g = c.graineRetour();
  const retour = {
    jeton: c.jeton,
    siege: c.siege,
    kMaitre: b64u(x.kMaitre),
    pseudo: vue.monPseudo,
    couleur: x.couleur ?? 0,
    graineRetour: b64u(g),
    // Mot de passe gardé (D42-113) : salon créé seulement, scellé avec le retour.
    ...(x.mdp && x.sGestion && vue.createur ? { mdp: x.mdp } : {}),
  };
  g.fill(0);
  const o = {
    ...(x.sGestion && vue.createur ? { gestion: lienSalon(location.origin, "s", x.sGestion, import.meta.env.BASE_URL), invitationActuelle: lienSalon(location.origin, "c", x.kLien, import.meta.env.BASE_URL) } : {}),
    invitation: lienEntree(x),
    nom: vue.nom ?? "",
    retour,
    echeance: Math.round(vue.finMs / 60_000) * 60_000,
  };
  const sig = JSON.stringify(o);
  if (sig === x.memorise) return Promise.resolve();
  x.memorise = sig;
  return memoriserSalon(o).catch(() => undefined);
}

/**
 * Plafond de l'attente de l'écriture de l'entrée dans « Salons » avant d'afficher la conversation :
 * l'écriture est locale (quelques millisecondes) ; un stockage bloqué ne retient jamais l'entrée.
 */
export const ENTREE_GARDEE_MAX_MS = 2_000;

/**
 * Mot de passe tapé : Argon2id, puis vérification par le serveur SANS prendre de place
 * (décision du propriétaire du 6 décembre, campagne d'essais, n° 6) ; puis la page d'explication.
 * La place n'est prise qu'au clic « Entrer dans le salon » (`entrer`). Un membre qui revient
 * (preuve de membre sur l'appareil) reprend sa place tout de suite, comme avant.
 */
export async function deverrouiller(mdp: string): Promise<boolean> {
  const x = s;
  if (!x?.meta) return false;
  vue.erreur = null;
  if (vue.bloqueJusqua > Date.now()) return false;
  let kMdp: Uint8Array | undefined;
  try {
    vue.etapeEntree = "mdp";
    kMdp = await passwordKey(mdp.normalize("NFC"), x.meta.salt, { ops: x.meta.kdfOps, mem: x.meta.kdfMem });
    if (s !== x) return false;
    x.cles?.free();
    x.cles = x.eng.clesSalon(x.kLien, kMdp);
    const d = deps(x.eng);
    // Preuve de membre (D41-26) : même place, même pseudonyme, sans `rejoindre`.
    if (x.preuve?.sel && (await reprendreParLaPreuve(x, mdp, x.preuve.sel))) return true;
    if (s !== x) return false;
    x.kMaitre = x.eng.cleMaitre(x.kLien, kMdp) as Uint8Array<ArrayBuffer>;
    if (x.meta.robot) vue.etapeEntree = "robot";
    const o = { kLien: x.kLien, cles: x.cles, sGestion: x.sGestion, robot: x.meta.robot };
    try {
      await ClientSalon.verifier(d, o);
    } catch (e) {
      // Lien de gestion collé d'un AUTRE salon : refusé (400) ; on entrera comme simple membre.
      if (!x.gestionColle || !(e instanceof api.SalonError) || e.code !== "bad_request") throw e;
      x.sGestion?.fill(0);
      x.sGestion = o.sGestion = undefined;
      x.gestionColle = false;
      await ClientSalon.verifier(d, o);
    }
    if (s !== x) return false;
    vue.etape = "explication";
    // Preuve illisible avec le bon mot de passe (paquet abîmé) : effacée ; une neuve est préparée
    // (écrite à l'entrée, quand le pseudonyme est choisi).
    if (x.preuve) {
      if (x.preuve.sel) await preuve.effacer(x.preuve.index);
      void preparerPreuve(x, mdp);
    }
    return true;
  } catch (e) {
    if (s !== x) return false;
    vue.erreur = erreurEntree(e);
    noterBlocage(vue.erreur);
    if (vue.erreur.code === "introuvable" || vue.erreur.code === "modere") {
      oublierLienOnglet();
      vue.etape = "vide";
    }
    if (vue.erreur.code === "complet") vue.complet = true;
    return false;
  } finally {
    kMdp?.fill(0);
    if (s === x) vue.etapeEntree = null;
  }
}

/** Blocage dit par le serveur (429 limit) : « Continuer » attend jusqu'à l'heure dite (décision n° 7). */
function noterBlocage(e: ErreurEntree): void {
  if ((e.code === "limite" || e.code === "debit") && e.retryS) vue.bloqueJusqua = Date.now() + e.retryS * 1000;
}

/**
 * Entrée proprement dite (décision n° 6 du 6 décembre) : `rejoindre` (une place est prise), état
 * MLS et WebSocket. Créateur revenu (32) : siège 0 avec J_gestion, rôle rendu dès le Commit qui
 * l'ajoute ; il ne fonde pas de groupe (les membres en ligne l'ajoutent ; sinon, groupe orphelin).
 */
async function prendrePlace(x: Session): Promise<boolean> {
  if (x.client) return true;
  if (!x.cles) return false;
  const d = deps(x.eng, x);
  const o = { kLien: x.kLien, cles: x.cles, sGestion: x.sGestion };
  vue.erreur = null;
  vue.etapeEntree = x.meta?.robot ? "robot" : "entree";
  try {
    let entree;
    try {
      entree = await ClientSalon.rejoindre(d, o);
    } catch (e) {
      if (!x.gestionColle || !(e instanceof api.SalonError) || e.code !== "bad_request") throw e;
      x.sGestion?.fill(0);
      x.sGestion = o.sGestion = undefined;
      x.gestionColle = false;
      entree = await ClientSalon.rejoindre(d, o);
    }
    if (s !== x) return false;
    demarrer(x, ClientSalon.ouvrir(d, o, entree), entree);
    garde(x).historique = "arrivee";
    return true;
  } catch (e) {
    if (s !== x) return false;
    vue.erreur = erreurEntree(e);
    noterBlocage(vue.erreur);
    if (vue.erreur.code === "introuvable" || vue.erreur.code === "modere") {
      oublierLienOnglet();
      vue.etape = "vide";
    }
    return false;
  } finally {
    if (s === x) vue.etapeEntree = null;
  }
}

// --- Lien de gestion seul (« #s… », 32) ------------------------------------------------

/** S_gestion d'un lien de gestion ouvert seul, gardé en mémoire pour l'invitation ouverte ensuite. */
let gestionColle: Uint8Array<ArrayBuffer> | undefined;

/**
 * Lien de gestion ouvert seul : il ne fait entrer personne (spec v3 §15.2). La page dit l'état du
 * salon (sièges occupés, échéance), propose de le détruire, et garde S_gestion EN MÉMOIRE pour
 * l'invitation ouverte ensuite dans cet onglet (le créateur y retrouve son rôle).
 */
export async function ouvrirGestion(sG: Uint8Array<ArrayBuffer>): Promise<void> {
  oublier();
  vue.etape = "chargement";
  const eng = await loadSalonEngine().catch(() => null);
  if (!eng) {
    vue.erreur = { code: "reseau" };
    vue.etape = "vide";
    return;
  }
  const j = eng.jetonGestion(sG);
  try {
    const g = await api.gestion(net(), j);
    oublierGestion();
    gestionColle = sG.slice();
    vue.gestionSeule = { present: g.present };
    vue.finMs = Date.now() + g.expiresInS * 1000;
    vue.etape = "gestion";
  } catch (e) {
    vue.erreur = erreurEntree(e);
    vue.etape = "vide";
  } finally {
    j.fill(0);
  }
}

/** « Détruire le salon » depuis le lien de gestion seul. */
export async function detruireParGestion(): Promise<boolean> {
  if (!gestionColle) return false;
  const eng = await loadSalonEngine().catch(() => null);
  if (!eng) return false;
  const j = eng.jetonGestion(gestionColle);
  const gestion = lienSalon(location.origin, "s", gestionColle, import.meta.env.BASE_URL);
  try {
    await api.detruire(net(), j);
    // « Salons » : l'entrée passe tout de suite dans « Terminés » (ROBUSTESSE-1).
    void finirSalon({ gestion, invitation: "" }, "detruit");
    oublierGestion();
    vue.gestionSeule = null;
    vue.fin = "detruit";
    vue.finLe = Date.now();
    vue.etape = "fin";
    return true;
  } catch {
    return false;
  } finally {
    j.fill(0);
  }
}

/** Page quittée : le lien de gestion collé est oublié (mis à zéro). */
export function oublierGestion(): void {
  gestionColle?.fill(0);
  gestionColle = undefined;
}

function deps(eng: SalonEngine, x?: Session) {
  return { net: net(), eng, ouvrirWS, preuveRobot, ...(x ? { carnet: () => carnetDe(x) } : {}) };
}

/**
 * Profils signés mis dans la description déposée (entrée libre, D42-113) : ceux du carnet et le
 * nôtre (s'il peut être signé maintenant) ; le moteur écarte ceux qui ne valent plus.
 */
function carnetDe(x: Session): ProfilSigne[] {
  const c = x.client;
  const l = [...garde(x).carnet.values()].filter((p) => !c || p.siege !== c.siege);
  if (c && vue.monPseudo) {
    const couleur = x.couleur ?? 0;
    const sig = c.signerProfil(vue.monPseudo, couleur);
    if (sig) l.push({ siege: c.siege, pseudo: vue.monPseudo, couleur, sig });
  }
  return l;
}

/** graine_retour d'un retour gardé (base64url), ou undefined (le client en tire une neuve). */
function graineDe(g: string | undefined): Uint8Array<ArrayBuffer> | undefined {
  if (!g) return undefined;
  try {
    const b = unb64u(g) as Uint8Array<ArrayBuffer>;
    return b.length === 32 ? b : undefined;
  } catch {
    return undefined;
  }
}

/** Preuve anti-robot d'une entrée (même calcul qu'une création, au moins 3 s après le défi). */
async function preuveRobot(): Promise<api.PreuveRobot> {
  const cap = await captchaDuServeur(transferCtx(location.origin));
  const p = await solvePow(cap.challenge);
  await new Promise((r) => setTimeout(r, Math.max(0, cap.receivedAt + CAPTCHA_MIN_MS - performance.now())));
  if (p.kind !== "pow" || typeof p.payload !== "string") throw new Error("robot");
  return { altcha: p.payload, hp: "", shown_at: cap.shownAt };
}

// --- Créateur -------------------------------------------------------------------------------------

export type ErreurCreation =
  | { code: "palier"; salons: number; places: number; heures: number }
  | { code: "compte_requis" | "limite" | "jour" | "debit" | "reseau" | "serveur" | "occupe" | "plein" | "robot" | "maintenance" | "nom" | "nom_vide"; retryS?: number };

/**
 * Preuve anti-robot de la création, lancée dès l'ouverture du formulaire (audit visuel M8 : 9 à
 * 13 s d'attente au clic). Prise au clic si le défi vaut encore 15 s, sinon refaite.
 */
type PreuveCreation = { cap: Captcha; preuve: CaptchaProof };
let preuveAvance: { p: Promise<PreuveCreation | null>; arret: AbortController } | null = null;
const MARGE_DEFI_MS = 15_000;

async function preuveCreation(signal?: AbortSignal): Promise<PreuveCreation> {
  const cap = await captchaDuServeur(transferCtx(location.origin));
  return { cap, preuve: await solvePow(cap.challenge, signal) };
}

/** Formulaire ouvert : calcule la preuve d'avance ; rend l'arrêt (formulaire quitté sans créer). */
export function preparerPreuveCreation(): () => void {
  const arret = new AbortController();
  const a = { p: preuveCreation(arret.signal).catch(() => null), arret };
  preuveAvance?.arret.abort();
  preuveAvance = a;
  return () => {
    if (preuveAvance !== a) return;
    preuveAvance = null;
    arret.abort();
  };
}

/**
 * Crée le salon (compte exigé, conception §10.4) : clés et mot de passe tirés ici, preuve
 * anti-robot, création avec la session, entrée comme créateur (siège 0, il fonde le groupe),
 * puis « Salon prêt » (lien d'invitation, mot de passe et lien de gestion montrés, jamais gardés).
 * Rend l'erreur, ou null.
 */
export async function creer(o: { ttlHours: Duree; maxMembers: number; nom?: string; onEtape?: (e: "cles" | "robot" | "envoi") => void }): Promise<ErreurCreation | null> {
  oublier();
  const n = ouverture;
  const eng = await loadSalonEngine().catch(() => null);
  if (!eng) return { code: "reseau" };
  // Nom facultatif (D42-69) : nettoyé ici ; il n'est jamais envoyé au serveur, seulement mis dans
  // le groupe MLS fondé par le créateur (chiffré pour les membres).
  let nom: string | undefined;
  if (o.nom) {
    // Nom fait seulement d'espaces ou d'invisibles : refusé comme au renommage (SALON-ACCES-16),
    // plus jamais accepté en silence ; trop long : « 40 caractères au plus ».
    try {
      nom = eng.nettoyerNomSalon(o.nom);
    } catch {
      return { code: [...o.nom.trim()].length > 40 ? "nom" : "nom_vide" };
    }
  }
  const mdp = generatePassword();
  o.onEtape?.("cles");
  let p: Awaited<ReturnType<typeof preparer>> | undefined;
  try {
    p = await preparer(eng, mdp, o);
    o.onEtape?.("robot");
    const origin = location.origin;
    const avance = preuveAvance && (await preuveAvance.p);
    preuveAvance = null;
    const { cap, preuve } = avance && performance.now() < avance.cap.expiresAt - MARGE_DEFI_MS ? avance : await preuveCreation();
    // Le serveur refuse une création moins de 3 s après le défi (même règle que les partages).
    // (receivedAt : horloge monotone de la page, comme la validité du défi, transfer/api.ts).
    await new Promise((r) => setTimeout(r, Math.max(0, cap.receivedAt + CAPTCHA_MIN_MS - performance.now())));
    o.onEtape?.("envoi");
    if (preuve.kind !== "pow") return { code: "robot" };
    if (n !== ouverture) return { code: "reseau" }; // autre salon ouvert pendant la préparation
    const r = await creerAvecSession(p.entetes, { ...p.corps, altcha: preuve.payload, hp: "", shown_at: cap.shownAt });
    const acces = { kLien: p.kLien, cles: p.cles, sGestion: p.sGestion };
    const lien = lienSalon(origin, "c", p.kLien, import.meta.env.BASE_URL);
    const gestion = lienSalon(origin, "s", p.sGestion, import.meta.env.BASE_URL);
    s = { eng, kLien: p.kLien, cles: p.cles, sGestion: p.sGestion, kMaitre: p.kMaitre, mdp, preuve: { index: await indexMembre(p.kLien), cle: null, sel: null }, stop: [] };
    void garderPourOnglet("#c" + b64u(p.kLien)); // décision n° 4 du 6 décembre
    void preparerPreuve(s, mdp);
    p = undefined; // la session tient les secrets : `oublier` les efface
    const x = s;
    const d = deps(eng, x);
    const entree = await ClientSalon.rejoindre(d, acces).catch(async () => {
      await new Promise((r) => setTimeout(r, REENTRER_MS));
      return s === x ? ClientSalon.rejoindre(d, acces) : null;
    }).catch(async (e: unknown) => {
      if (s !== x) throw e;
      // Son lien n'a jamais été montré : détruit plutôt que laissé orphelin (il compte dans les salons du jour).
      const j = eng.jetonGestion(x.sGestion!);
      oublier();
      await api.detruire(net(), j).catch(() => undefined).finally(() => j.fill(0));
      throw e;
    });
    if (!entree || s !== x) return { code: "reseau" };
    const client = ClientSalon.ouvrir(d, { ...acces, creerGroupe: true, nom }, entree);
    demarrer(x, client, entree);
    // Entrée libre (D42-113, §7.1) : « Salon prêt » après le dépôt de la description et de la clé
    // de retour (personne n'a besoin du créateur en ligne ensuite). Au-delà de PRET_MAX_MS, la page
    // s'affiche quand même : le client redépose à chaque reconnexion tant que ce n'est pas fait.
    await attendrePret(client);
    if (s !== x) return { code: "reseau" };
    vue.pret = { lien, mdp, gestion };
    vue.etape = "pret";
    return null;
  } catch (e) {
    if (p && !s) oublierPreparation(p);
    if (e instanceof CompteError) {
      if (e.code === "palier" && e.palier) return { code: "palier", ...e.palier };
      if (e.code === "compte_requis" || e.code === "aucune_session") return { code: "compte_requis" };
      if (e.code === "limit") return { code: "limite", retryS: e.retryAfterS };
      // Salons créés du jour d'un compte gratuit (D42-109) : message propre, offres proposées.
      if (e.code === "salon_jour") return { code: "jour", retryS: e.retryAfterS };
      if (e.code === "rate") return { code: "debit", retryS: e.retryAfterS }; // limite générale des requêtes (7 décembre)
      if (e.code === "busy") return { code: "occupe", retryS: e.retryAfterS };
      // Plus de place sur le disque pour un salon (ROBUSTESSE-6) : pas « très demandé ».
      if (e.code === "plein") return { code: "plein" };
      if (e.code === "maintenance") return { code: "maintenance" };
      if (e.code === "bad_request") return { code: "robot" };
      return { code: e.status >= 500 ? "serveur" : "reseau" };
    }
    if (e instanceof Error && e.message === "aucune_session") return { code: "compte_requis" };
    return { code: "reseau" };
  }
}

/** Entrée du créateur ratée : attente avant le seul nouvel essai. */
const REENTRER_MS = 1_000;
/** Attente au plus de la description déposée à la création (`attendrePret`). */
const PRET_MAX_MS = 20_000;
function attendrePret(c: ClientSalon): Promise<void> {
  if (c.pret) return Promise.resolve();
  return new Promise((ok) => {
    const t = setTimeout(fin, PRET_MAX_MS);
    const stop = c.ecouter((e) => {
      if (e.k === "pret" || e.k === "fin") fin();
    });
    function fin() {
      clearTimeout(t);
      stop();
      ok();
    }
  });
}

/**
 * « Entrer dans le salon » de « Salon prêt » : le créateur entre en un seul clic, droit dans la
 * conversation, avec le pseudo et la photo de son compte (décision du propriétaire du 6 décembre,
 * campagne d'essais, réponses finales, n° 2 ; les invités gardent la page d'explication). Il est
 * déjà dans le salon (siège 0, création) et seul : aucun pseudo ne peut y être déjà pris. Sans
 * pseudo de compte utilisable (coffre du profil pas ouvert) ou si l'entrée échoue, la page
 * d'explication prend le relais (champ du pseudo, erreur dite). Le mot de passe n'est jamais retapé.
 */
export async function entrerCreateur(): Promise<void> {
  if (vue.etape !== "pret") return;
  const pseudo = pseudoPropose();
  const photo = photoProposee();
  if ("ok" in verifierPseudo(pseudo) && (await entrer(pseudo, "pret"))) {
    if (photo) void choisirAvatar(photo).catch(() => undefined); // non envoyée : l’initiale reste, à changer dans « Vous »
    return;
  }
  if (vue.etape === "pret") vue.etape = "explication";
}

/** Pseudonyme proposé (compte : réglage « Proposer mon pseudo et ma photo »). */
/** Photo du compte proposée pour ce salon (même réglage), ou null. */
export function photoProposee(): Uint8Array | null {
  return (__COMPTES__ && profilPourSalon()?.photo) || null;
}

export function pseudoPropose(): string {
  return (__COMPTES__ && profilPourSalon()?.pseudo) || "";
}

// --- Conversation -------------------------------------------------------------------------------

function demarrer(x: Session, c: ClientSalon, e: api.Entree): void {
  x.client = c;
  x.conv = new Conversation(c.siege, (p) => x.eng.cleUnicite(p));
  x.conv.surChangement(() => vue.rev++);
  vue.finMs = Date.now() + e.expiresInS * 1000;
  vue.places = e.maxMembers;
  vue.createur = c.createur;
  // Nom déjà dans le groupe (fondé à la création) : lu ici, l'événement `nom` étant parti avant l'écoute.
  vue.nom = c.nom ?? null;
  vue.fin = null;
  vue.finLe = null;
  vue.appels = e.appels;
  // Lecture locale seulement (aucune requête) : un pass payé est-il gardé sur cet appareil ?
  // (appels si le serveur les offre ; renouvellement du salon pour le créateur)
  void offresAppel()
    .then((l) => {
      if (s !== x) return;
      vue.offrePayante = l.length > 0;
      vue.offreSalon = l.includes("pro") ? "pro" : l.includes("plus") ? "plus" : "free";
      if (e.appels) vue.offreAppel = l.length > 0;
      if (x.appel) x.appel.offre = vue.offreAppel;
    })
    .catch(() => undefined);
  x.appel?.fermer();
  x.appel = nouvelAppel(x, c);
  x.appel.offre = vue.offreAppel;
  x.stop.push(c.ecouter((ev) => surEvenement(x, ev)));
  x.arretAlerte?.();
  const minuterie = setInterval(() => alerteFin(x), 1000);
  x.arretAlerte = () => clearInterval(minuterie);
  x.stop.push(x.arretAlerte);
  alerteFin(x);
}

/** Durée de l'alerte de fin dans l'appel (elle reste dans la conversation). */
const ALERTE_APPEL_MS = 60_000;

/**
 * Alerte avant la fin (30, 15, 5 et 1 min) : ligne du salon dans la conversation et rappel dans
 * l'appel, calculés sur l'appareil (aucune trame).
 */
function alerteFin(x: Session): void {
  if (s !== x || !x.client || !x.conv) return;
  const maintenant = Date.now();
  if (vue.alerteFin !== null && (maintenant >= (x.alerteJusqua ?? 0) || !x.averti || Math.abs(x.averti.finMs - vue.finMs) > MEME_FIN_MS)) vue.alerteFin = null;
  const m = seuilAAfficher(vue.finMs, maintenant, x.averti ?? null);
  if (m === null) return;
  x.averti = { finMs: Math.round(vue.finMs), seuil: m };
  x.alerteJusqua = maintenant + ALERTE_APPEL_MS;
  vue.alerteFin = m;
  x.conv.fermeture(m);
  ecrirePreuve(x);
}

/**
 * « Appel audio » ou « Appel vidéo » (aucun appel en cours) : droit payant du siège, pris au
 * besoin avec un jeton d'un pass Plus ou Pro de cet appareil, sinon appel gratuit (2 min, puis
 * 30 min d'attente, comptés par le serveur : appel-offre.ts).
 */
export async function lancerAppel(video: boolean, pour: number[] = []): Promise<void> {
  await s?.appel?.rejoindre(video, pour);
}

// Onglet fermé ou quitté (aussi vers le cache de retour arrière) : on raccroche en le disant,
// au lieu de laisser les autres attendre 40 s qu'on soit compté absent.
if (typeof addEventListener === "function") addEventListener("pagehide", () => s?.appel?.quitter());

// Recharger ou fermer l'onglet pendant un appel : le navigateur demande confirmation (décision du
// propriétaire du 6 décembre, campagne d'essais n° 9, APPELS-19). Seulement dans l'appel.
if (typeof addEventListener === "function")
  addEventListener("beforeunload", (e) => {
    const etat = s?.appel?.etat;
    if (etat !== "dans" && etat !== "entree") return;
    e.preventDefault();
  });

/** Écran tenu en hauteur (téléphone droit) : orientation de l'écran, sinon forme de la fenêtre. */
function debout(): boolean {
  const o = typeof screen !== "undefined" ? screen.orientation?.type : undefined;
  return o !== undefined ? o.startsWith("portrait") : matchMedia("(orientation: portrait)").matches;
}

/** Appel branché sur ce client : messages chiffrés par le salon, média par le relais seulement (appel.ts). */
function nouvelAppel(x: Session, c: ClientSalon): Appel {
  return new Appel({
    moi: c.siege,
    envoyer: (m) => x.client?.appel(m) ?? false,
    droit: () =>
      droitAppel(
        (o) => api.relaisAppel(net(), c.jeton, o),
        () => api.sondeAppel(net(), c.jeton),
      ),
    relaisGratuit: () => relaisGratuit((o) => api.relaisAppel(net(), c.jeton, o)),
    media: (o) =>
      navigator.mediaDevices.getUserMedia({
        audio: o.audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
        // Image dans le sens de l'écran : téléphone tenu droit, en hauteur (360 × 640). Demander une
        // image en largeur à une caméra qui filme en hauteur la fait découper en carré au milieu,
        // tête et menton coupés (bogue du 11 décembre).
        video: o.video ? { ...(debout() ? { width: { ideal: 360 }, height: { ideal: 640 } } : { width: { ideal: 640 }, height: { ideal: 360 } }), frameRate: { ideal: 24, max: 30 }, facingMode: o.face } : false,
      }),
    pair: (cfg) => new RTCPeerConnection(cfg),
    // Codecs que l'appareil sait recevoir : Opus avec redondance préféré quand il est connu (appel.ts).
    codecsAudio: () => (typeof RTCRtpReceiver !== "undefined" ? (RTCRtpReceiver.getCapabilities?.("audio")?.codecs ?? null) : null),
    flux: () => new MediaStream(),
    alea: () => crypto.getRandomValues(new Uint8Array(16)),
    // Horloge monotone : changer l'heure de l'appareil ne change ni la durée ni l'attente.
    maintenant: () => performance.now(),
    plusTard: (ms, f) => {
      const t = setTimeout(f, ms);
      return () => clearTimeout(t);
    },
    change: () => {
      vue.rev++;
      suivreAppel(x);
    },
    liberer: (pistes) => {
      for (const el of document.querySelectorAll<HTMLMediaElement>("audio, video"))
        if (el.srcObject instanceof MediaStream && el.srcObject.getTracks().some((t) => pistes.includes(t))) el.srcObject = null;
    },
    annonce: (a) => signalAppel(a),
    // Mode silencieux : la carte d'appel s'affiche, sans son ni vibration (APPELS-11).
    sonnerie: (m) => sonnerieAppel(m === "entrant" && enSilence(vue.silence, Date.now()) ? null : m),
  });
}

function surEvenement(x: Session, ev: EvClient): void {
  const c = x.client!;
  const conv = x.conv!;
  switch (ev.k) {
    case "liste":
      // Début d'un accueil : le compte des messages expirés repart de zéro (0x11, expires).
      conv.accueil(ev.seq);
      conv.liste(
        ev.annonces.map((a) => a.siege),
        ev.createur,
      );
      if (garde(x).historique && ev.annonces.some((a) => a.siege !== c.siege)) {
        if (!conv.premierInvite()) conv.historique(garde(x).historique!);
        garde(x).historique = null;
      }
      for (const a of ev.annonces) if (a.derniereMin > 0) conv.presenceDe(a.siege, { enLigne: false, derniereMin: a.derniereMin });
      break;
    case "arrivee":
      conv.arrivee(ev.siege);
      // Nouvelle arrivée sur le siège : son ancien profil signé n'est plus valable.
      garde(x).carnet.delete(ev.siege);
      break;
    case "reprise":
      conv.arrivee(ev.siege);
      // Place reprise depuis un autre onglet ou appareil : l'ancienne connexion est fermée, son
      // appel aussi ; on ne l'attend pas 40 s en « connexion perdue » (APPELS-21).
      x.appel?.parti(ev.siege);
      // Nouvelle arrivée sur le siège : son ancien profil signé n'est plus valable.
      garde(x).carnet.delete(ev.siege);
      break;
    case "depart":
      garde(x).carnet.delete(ev.siege);
      conv.depart(ev.siege);
      // Place rendue : sa photo et son masquage ne passent jamais à qui la reprendra.
      oublierAvatar(ev.siege);
      masques.delete(ev.siege);
      x.appel?.parti(ev.siege);
      break;
    case "exclusion":
      if (ev.siege !== undefined) {
        garde(x).carnet.delete(ev.siege);
        conv.depart(ev.siege, true);
        oublierAvatar(ev.siege);
        masques.delete(ev.siege);
        // Exclu : sa connexion d'appel est coupée aussitôt.
        x.appel?.parti(ev.siege);
      }
      break;
    case "presence":
      conv.presenceDe(ev.siege, { enLigne: ev.enLigne, derniereMin: ev.derniereMin });
      break;
    case "membres":
      conv.groupe(ev);
      vue.dansLeGroupe = c.dansLeGroupe();
      for (const p of [...garde(x).carnet.keys()]) if (!ev.membres.includes(p) || ev.retires.includes(p)) garde(x).carnet.delete(p);
      // Les nouveaux venus ne lisent rien d'avant leur arrivée : chacun leur redit son profil ;
      // qui les a fait entrer leur relaie aussi les profils signés des autres (SALON-ACCES-5).
      if (vue.monPseudo && ev.ajoutes.some((s2) => s2 !== c.siege)) envoyerProfil(x);
      if (ev.parMoi) relayerCarnet(x, ev.ajoutes, ev.membres);
      if (garde(x).carnetEnAttente && c.dansLeGroupe()) envoyerMonCarnet(x);
      break;
    case "groupe":
      vue.dansLeGroupe = ev.dansLeGroupe;
      // Hors du groupe (reprise, nouvelle entrée) : notre signature ne vaudra plus, à refaire.
      if (!ev.dansLeGroupe && vue.monPseudo) garde(x).carnetEnAttente = true;
      break;
    case "message": {
      const m = ev.enveloppe.message;
      if (m.k === "appel_present" || m.k === "appel_fin" || m.k === "appel_signal" || m.k === "appel_sonne" || m.k === "appel_refus") {
        x.appel?.recu(ev.siege, m);
        break;
      }
      const r = conv.message(ev.seq, ev.siege, ev.epoque, ev.enveloppe);
      if (r) c.accuser("recu", [r.recu]);
      // Réaction, modification ou retrait d'un autre, des règles 1 à 3 : lu dès qu'il est appliqué
      // (sinon le serveur l'attendrait jusqu'à l'effacement à 24 h et le compterait dans le « N
      // messages ont expiré avant votre retour » de chacun, 0x11).
      if ((m.k === "reaction" || m.k === "modif" || m.k === "retrait") && ev.enveloppe.regle !== 0 && ev.siege !== c.siege) c.lu(ev.seq);
      if (m.k === "carnet" && !noterCarnet(x, m.p)) break; // déjà connu : rien de neuf à garder
      if (m.k === "retrait") oublierRetire(x, m.cible, ev.siege);
      // Réaction ou modification d'un message déjà retiré (arrivée après le retrait) : jamais gardée.
      if ((m.k === "reaction" || m.k === "modif") && conv.estRetire(hexDe(m.cible))) break;
      noterMessage(x, ev.seq, ev.siege, ev.epoque, ev.enveloppe);
      // Notre pseudonyme pris par un siège arrivé avant : retour au champ.
      if (conv.pseudoRefuse && vue.etape === "conversation") {
        vue.monPseudo = null;
        vue.etape = "explication";
      }
      break;
    }
    case "expires":
      conv.expires(ev.n);
      break;
    case "efface":
      effacerMessage(x, conv, ev.cible);
      break;
    case "rattrape":
      // Absence de plus de 24 h : un retrait fait entre-temps n'arrive plus (sa trame est effacée).
      for (const seq of envoyesAvant(garde(x).journal, Date.now() - PLAFOND_LECTURE_MS, (o) => x.eng.decoder(o))) effacerMessage(x, conv, seq);
      break;
    case "chiffre":
      conv.chiffre(ev.local, ev.id);
      break;
    case "accepte": {
      conv.accepte(ev.local, ev.seq);
      // Notre message, tel qu'il est parti : relu de l'état gardé au retour (MLS ne nous le
      // redéchiffre pas). Gardé tout de suite, sans la fenêtre d'une seconde : envoyer puis revenir
      // en arrière aussitôt (autre page du site) perdait le message au retour (défaut du 10 décembre).
      const m = ev.enveloppe?.message;
      if (m && (m.k === "reaction" || m.k === "modif") && conv.estRetire(hexDe(m.cible))) {
        // Partie avant le retrait, acceptée après : jamais gardée, et son texte quitte le serveur.
        if (m.k === "modif") c.retirerTrames([ev.seq]);
      } else if (ev.enveloppe) {
        noterMessage(x, ev.seq, c.siege, 0, ev.enveloppe);
        garderEtat(x);
      }
      const p = profilsEnVol.get(ev.local);
      if (p) {
        profilsEnVol.delete(ev.local);
        conv.monProfil(p.pseudo, p.couleur, ev.seq);
      }
      break;
    }
    case "echec":
      conv.echec(ev.local, ev.code);
      break;
    case "attente":
      vue.attenteDepuis = ev.depuisMs;
      vue.attenteRaison = ev.depuisMs === null ? null : (ev.raison ?? null);
      break;
    case "ralenti":
      vue.ralentiJusqua = Date.now() + ev.secondes * 1000;
      break;
    case "connexion":
      vue.connexion = ev.etat;
      break;
    case "reglages":
      vue.finMs = Date.now() + ev.secondes * 1000;
      vue.places = ev.places;
      ecrirePreuve(x);
      break;
    case "nom":
      // Renommé pendant la conversation : une ligne chez tous (CONV-13) ; pas le nom reçu à l'entrée.
      if (ev.change && vue.nom !== ev.nom) conv.renomme(ev.nom);
      vue.nom = ev.nom;
      if (vue.renommage?.etat === "attente" && vue.renommage.nom === ev.nom) vue.renommage = { etat: "accepte", nom: ev.nom };
      memoriser(x);
      break;
    case "nomRefuse":
      if (vue.renommage?.etat === "attente") vue.renommage = { etat: "refuse", nom: vue.renommage.nom, raison: ev.raison };
      break;
    case "rotation":
      conv.invitationChangee();
      void preuveRotation(x, ev.kMaitre).finally(() => ev.kMaitre.fill(0));
      break;
    case "renouvellement":
      for (const cle of conv.renouveler(ev.depart)) liberer(cle);
      fichiersOuverts.clear();
      garde(x).journal = apresRenouvellement(garde(x).journal, ev.depart, (o) => x.eng.decoder(o));
      // Groupe v4 : gardé au renouvellement (D42-113), les profils signés restent valables.
      if (!c.v4) garde(x).carnet.clear();
      break;
    case "carnet":
      // Entrée par la description : profils signés (vérifiés par le moteur) des membres présents.
      conv.carnet(ev.seq, ev.profils);
      noterCarnet(x, ev.profils);
      break;
    case "restauration":
      // État gardé inutilisable (siège repris ailleurs, retard sur le groupe) : nouvelle identité,
      // les messages d'avant restent à l'écran mais aucun autre d'avant ne sera relu.
      if (!ev.ok) conv.historique("retour");
      break;
    case "nouvelleEntree":
      conv.changerDeSiege(ev.siege);
      // Nouveau siège : l'appel en cours est quitté (les paires sont nommées par siège).
      x.appel?.fermer();
      suivis.delete(x);
      x.appel = nouvelAppel(x, c);
      ecrirePreuve(x);
      if (vue.monPseudo) envoyerProfil(x);
      break;
    case "fin":
      vue.fin = ev.raison;
      vue.finLe = Date.now();
      vue.etape = "fin";
      x.appel?.fermer();
      // Créateur délogé (35) : pas de reconnexion d'elle-même ; « Reprendre la main ici »
      // rouvre le lien d'invitation (mot de passe redemandé). S_gestion reste EN MÉMOIRE de cet
      // onglet, comme un lien de gestion collé (gestionColle), pour reprendre la main ou détruire
      // le salon ; jamais écrit (plus d'historique local des liens, spec §33).
      // Invité délogé par son propre autre onglet (SALON-ACCES-20) : « Revenir ici » rouvre de même
      // le lien par lequel il est entré (preuve de membre, ou retour d'un clic).
      lienReprise = ev.raison === "remplace" ? lienSalon(location.origin, "c", x.sGestion ? x.kLien : origineLien(x), import.meta.env.BASE_URL) : null;
      vue.reprise = lienReprise !== null;
      if (lienReprise && x.sGestion) {
        gestionColle?.fill(0);
        gestionColle = x.sGestion.slice();
      }
      // « Détruire le salon » proposé (créateur) si le lien de gestion est encore dans l'onglet.
      vue.detruireFin = null;
      if (lienReprise && x.sGestion && vue.createur) {
        const g = gestionLocale();
        vue.detruireFin = g ? "possible" : "lien";
        g?.fill(0);
      }
      // « Mes salons » (D42-69) : détruit ou échu → « Terminé », retour oublié ; exclu ou parti →
      // l'entrée d'un salon rejoint part (un salon créé reste, sans retour).
      if (ev.raison !== "remplace" && ev.raison !== "interrompu" && ev.raison !== "entree_refusee" && ev.raison !== "complet" && ev.raison !== "deconnecte") {
        const ref = x.sGestion && vue.createur ? { gestion: lienSalon(location.origin, "s", x.sGestion, import.meta.env.BASE_URL), invitation: lienEntree(x) } : { invitation: lienEntree(x) };
        void finirSalon(ref, ev.raison === "expire" ? "expire" : ev.raison === "detruit" || ev.raison === "introuvable" || ev.raison === "modere" ? "detruit" : "parti");
      }
      // Secrets effacés tout de suite ; ce qui est à l'écran reste jusqu'à ce que la personne parte
      // (sauf exclusion : tout disparaît, spec §39.13.1b).
      x.client = undefined;
      // Place perdue pour de bon (délogé ou interrompu : la place existe encore) : preuve effacée.
      if (ev.raison !== "remplace" && ev.raison !== "interrompu" && ev.raison !== "entree_refusee" && ev.raison !== "complet" && x.preuve) void preuve.effacer(x.preuve.index);
      // Lien de l'onglet oublié à la fin (décision n° 4) ; délogé ou interrompu : un rechargement
      // peut encore servir.
      if (ev.raison !== "remplace" && ev.raison !== "interrompu" && ev.raison !== "entree_refusee" && ev.raison !== "complet") oublierLienOnglet();
      // État gardé : effacé (fin, exclusion, départ) ; délogé, l'autre onglet ou appareil le tient.
      if (ev.raison !== "remplace") effacerEtatGarde(x);
      else arreterEtat(x);
      x.kMaitre?.fill(0);
      x.kLien.fill(0);
      x.sGestion?.fill(0);
      x.graine?.fill(0);
      x.mdp = undefined;
      if (ev.raison === "exclu" || ev.raison === "deconnecte") {
        x.conv = new Conversation(0, () => "");
      }
      break;
  }
  if (ev.k !== "fin" && ev.k !== "presence" && ev.k !== "connexion" && ev.k !== "chiffre" && ev.k !== "attente" && ev.k !== "ralenti") planifierEtat(x);
  vue.rev++;
}

// --- État gardé sur l'appareil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5) ---

function garde(x: Session): Garde {
  return (x.garde ??= { journal: [], carnet: new Map(), cadence: cadenceEtat(() => ecrireEtatGarde(x), ETAT_DIFFERE_MS), ecriture: Promise.resolve(), arrete: false, efface: false, carnetEnAttente: false, historique: null });
}

/** Lit l'état gardé pour ce jeton et ce siège (null s'il n'y en a pas, ou s'il est d'une autre place). */
async function lireEtatGarde(jeton: string, siege: number): Promise<{ index: Uint8Array<ArrayBuffer> | null; etat: preuve.EtatGarde | null }> {
  const index = await preuve.indexEtat(jeton).catch(() => null);
  const e = index ? await preuve.lireEtat(index).catch(() => null) : null;
  if (e && (e.jeton !== jeton || e.siege !== siege)) {
    e.etat.fill(0);
    return { index, etat: null };
  }
  return { index, etat: e };
}

/**
 * Client d'un retour : l'état gardé s'il se relit (même identité, rattrapage), sinon une reprise
 * (nouvelle identité). L'état MLS déchiffré est mis à zéro ici.
 */
function clientDeRetour(x: Session, cles: ClesSalon, jeton: string, siege: number, lu: { index: Uint8Array<ArrayBuffer> | null; etat: preuve.EtatGarde | null }, nom?: string): { client: ClientSalon; etat: preuve.EtatGarde | null } {
  const g = garde(x);
  g.index = lu.index ?? undefined;
  const e = lu.etat;
  if (e) {
    try {
      const client = ClientSalon.restaurer(deps(x.eng, x), { kLien: x.kLien, cles, jeton, siege, sGestion: x.sGestion, etat: e.etat, dernierSeq: e.dernierSeq, depart: e.depart, dernierR: e.dernierR, nonce: e.nonce, graineRetour: x.graine });
      return { client, etat: e };
    } catch {
      // etat_illisible (autres clés après une rotation, version) : reprise.
      if (lu.index) void preuve.effacerEtat(lu.index);
    } finally {
      e.etat.fill(0);
    }
  }
  // Créateur sans état gardé (page quittée tôt, autre appareil, état illisible) : s'il est seul, il
  // refonde le groupe ; le nom gardé dans « Salons » y est remis (nettoyé comme à la création ;
  // un nom refusé par le moteur n'est pas repris), sinon les arrivants suivants ne le recevraient pas.
  let n: string | undefined;
  try {
    n = x.sGestion && nom ? x.eng.nettoyerNomSalon(nom) : undefined;
  } catch {
    n = undefined;
  }
  return { client: ClientSalon.reprendre(deps(x.eng, x), { kLien: x.kLien, cles, jeton, siege, sGestion: x.sGestion, nom: n, graineRetour: x.graine }), etat: null };
}

/** Après `demarrer` d'un retour : messages gardés remis au fil, ou la ligne « messages d'avant illisibles ». */
function apresRetour(x: Session, e: preuve.EtatGarde | null): void {
  const g = garde(x);
  const conv = x.conv!;
  if (!e) {
    conv.historique("retour");
    return;
  }
  // Même groupe qu'avant : membres et état du groupe tout de suite (aucun « a rejoint » ni bandeau d'attente).
  const c = x.client!;
  conv.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: c.membres() });
  vue.dansLeGroupe = c.dansLeGroupe();
  for (const p of e.carnet) g.carnet.set(p.siege, p);
  vue.silence = e.silence;
  x.averti = e.averti;
  g.journal = e.journal.slice();
  for (const j of g.journal) {
    let env: EnveloppeRecue;
    try {
      env = x.eng.decoder(j.env);
    } catch {
      continue;
    }
    conv.message(j.seq, j.siege, j.epoque, env);
    if (j.accuses) conv.remettreAccuses(j.seq, j.accuses);
  }
  x.avatar = conv.avatars.get(c.siege) ?? null; // sinon notre profil, renvoyé au retour, effacerait notre photo
  // Déjà lus avant de partir : pas « nouveaux », et leur compte à rebours local garde son départ.
  const vus = new Map(g.journal.flatMap((j) => (j.vuMs != null ? [[j.seq, j.vuMs] as const] : [])));
  for (const el of conv.elements) if (el.k === "bulle" && el.seq !== null && vus.has(el.seq)) conv.marquerVu(el.cle, vus.get(el.seq)!);
  // Nos messages dont le compte à rebours n'était pas parti : un « vu » envoyé pendant l'absence est
  // perdu (accusés volatils). Dans le doute, plus tôt, jamais plus tard : il part de l'heure
  // d'envoi (rien ne prolonge l'échéance d'avant le rechargement).
  conv.departsApresRechargement();
}

/** Message effacé : sa pièce quitte la mémoire de la page (v3 §5), et ses annexes l'appareil. */
function effacerMessage(x: Session, conv: Conversation, seq: number): void {
  const b = conv.elements.find((e) => e.k === "bulle" && e.seq === seq);
  if (b?.k === "bulle") liberer(b.cle);
  conv.efface(seq);
  garde(x).journal = sansMessage(garde(x).journal, seq, (o) => x.eng.decoder(o));
}

/** Instant de lecture de chaque message du fil (par rang), gardé avec le journal. */
function vusParSeq(x: Session): Map<number, number> {
  const m = new Map<number, number>();
  const conv = x.conv;
  if (!conv) return m;
  for (const el of conv.elements) {
    if (el.k !== "bulle" || el.seq === null) continue;
    const v = conv.vuLe.get(el.cle);
    if (v !== undefined) m.set(el.seq, v);
  }
  return m;
}

/** Profils signés des autres, gardés pour les relayer ; vrai si l'un d'eux est nouveau ou changé. */
function noterCarnet(x: Session, profils: readonly ProfilSigne[]): boolean {
  const { carnet } = garde(x);
  let neuf = false;
  for (const p of profils) {
    const avant = carnet.get(p.siege);
    if (p.siege === x.client?.siege || (avant && memes(avant.sig, p.sig))) continue;
    carnet.set(p.siege, p);
    neuf = true;
  }
  return neuf;
}

/** Message déchiffré (ou notre message accepté) ajouté au journal ; jamais un volatil. */
function noterMessage(x: Session, seq: number, siege: number, epoque: number, env: EnveloppeRecue): void {
  const g = garde(x);
  if (g.efface) return;
  let octets: Uint8Array;
  try {
    const m = env.message;
    if (x.eng.estVolatile(m) || m.k === "rotation" || (m.k === "carnet" && siege === x.client?.siege)) return;
    // Sorte d'une version plus récente : le moteur ne la réécrit pas, son texte de secours est gardé.
    octets = x.eng.encoder(m.k === "inconnu" && m.x !== undefined ? { ...env, message: { k: "texte", x: m.x } } : env);
  } catch {
    return;
  }
  if (g.journal.some((j) => j.seq === seq)) return;
  g.journal.push({ seq, siege, epoque, env: octets });
  if (g.journal.length > 1 && g.journal[g.journal.length - 2]!.seq > seq) g.journal.sort((a, b) => a.seq - b.seq);
  const dec = (o: Uint8Array) => x.eng.decoder(o);
  if (env.message.k === "profil") g.journal = sansRepeterProfil(g.journal, siege, dec);
  while (g.journal.length > JOURNAL_MAX) g.journal = sansLePlusAncien(g.journal, dec);
}

/**
 * Un changement à garder : écrit tout de suite s'il n'y a pas eu d'écriture depuis une seconde,
 * sinon à la fin de cette seconde (cadence-etat.ts). Plus jamais seulement une seconde après le
 * premier changement : la page quittée avant ne gardait rien (défaut du 6 décembre).
 */
function planifierEtat(x: Session): void {
  const g = garde(x);
  if (g.arrete || g.efface || s !== x) return;
  g.cadence.demander();
}

/** Écrit l'état gardé maintenant (page cachée ou quittée, notre message accepté), sans attendre la cadence. */
function garderEtat(x: Session): void {
  garde(x).cadence.maintenant();
}

/**
 * Écrit l'état gardé (s'il y en a un sûr : dans le groupe, rien en vol) ; vrai s'il est parti. Les
 * écritures passent l'une après l'autre ; l'état exporté (secret) est mis à zéro après.
 */
function ecrireEtatGarde(x: Session): boolean {
  const g = garde(x);
  const c = x.client;
  if (g.arrete || g.efface || !c || c.fini || vue.etape !== "conversation") return false;
  const e = c.exporterEtat();
  if (!e) return false;
  const vus = vusParSeq(x);
  const journal = g.journal.map((j) => ({ ...j, vuMs: vus.get(j.seq) ?? j.vuMs ?? null, accuses: x.conv?.accuses(j.seq) ?? null }));
  const contenu: preuve.EtatGarde = { ...e, places: vue.places, journal, carnet: [...g.carnet.values()], silence: vue.silence, averti: x.averti ?? null };
  const finMs = vue.finMs;
  g.ecriture = g.ecriture
    .then(async () => {
      if (g.efface) return;
      const index = await preuve.indexEtat(e.jeton);
      if (g.efface) return;
      // Jeton changé (nouvelle entrée, droits retrouvés) : l'ancienne entrée part.
      if (g.index && !memes(g.index, index)) await preuve.effacerEtat(g.index);
      g.index = index;
      await preuve.ecrireEtat(index, contenu, finMs);
    })
    .catch(() => undefined)
    .finally(() => e.etat.fill(0));
  derniereEcriture = g.ecriture;
  return true;
}

/** Dernière écriture d'un état, même d'un salon déjà quitté dans cette page. */
let derniereEcriture: Promise<void> = Promise.resolve();

function arreterEtat(x: Session): void {
  const g = garde(x);
  g.arrete = true;
  g.cadence.arreter();
}

/** Fin du salon, exclusion, départ : l'état gardé est effacé (après une écriture en cours). */
function effacerEtatGarde(x: Session): void {
  const g = garde(x);
  arreterEtat(x);
  g.efface = true;
  g.journal = [];
  g.carnet.clear();
  g.ecriture = g.ecriture.then(async () => {
    if (g.index) await preuve.effacerEtat(g.index);
  }).catch(() => undefined);
  derniereEcriture = g.ecriture;
}

const memes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

// Page cachée ou quittée : l'état est gardé tout de suite. Écriture asynchrone (WebCrypto,
// IndexedDB) qu'une page remplacée peut abandonner : la première écriture est donc faite sans
// attendre (planifierEtat) ; celle-ci n'apporte que les derniers changements.
if (typeof addEventListener === "function") addEventListener("pagehide", () => s && garderEtat(s));
// « Effacer l'historique » de « Salons » dans un autre onglet (décision du propriétaire du
// 6 décembre) : le journal gardé de ce salon est vidé aussi en mémoire, puis réécrit vide (sinon
// la prochaine écriture remettrait les messages sur l'appareil). L'état MLS reste : on reste dans
// le salon. Ce qui est à l'écran ici ne change pas (conversation en cours).
surHistoriqueEfface(() => {
  const x = s;
  if (!x?.garde || x.garde.efface) return;
  x.garde.journal = [];
  planifierEtat(x);
});
// Déconnexion du compte, ici ou dans un autre onglet : le salon ouvert s'arrête et plus rien n'est
// réécrit sur l'appareil ; la place reste prise.
preuve.avantEffacerTout(async () => {
  s?.client?.arreter("deconnecte");
  await derniereEcriture;
});
if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && s) garderEtat(s);
  });

/** Notre profil signé (message `carnet`), pour que les membres puissent le relayer aux arrivants. */
function envoyerMonCarnet(x: Session): void {
  const c = x.client;
  if (!c || !vue.monPseudo) return;
  const g = garde(x);
  const couleur = x.couleur ?? 0;
  const sig = c.signerProfil(vue.monPseudo, couleur);
  if (!sig) {
    g.carnetEnAttente = true;
    return;
  }
  g.carnetEnAttente = false;
  c.envoyer({ k: "carnet", p: [{ siege: c.siege, pseudo: vue.monPseudo, couleur, sig }] }, 0);
}

/**
 * Qui a fait entrer (écho de notre Commit) relaie aux arrivants les profils signés des autres
 * membres, par lots de 8 (SALON-ACCES-5, proposition A) ; le moteur de chacun vérifie chaque
 * signature. Le nôtre part par `envoyerProfil`.
 */
function relayerCarnet(x: Session, ajoutes: number[], membres: number[]): void {
  const c = x.client;
  if (!c || !ajoutes.some((a) => a !== c.siege)) return;
  const profils = [...garde(x).carnet.values()].filter((p) => p.siege !== c.siege && membres.includes(p.siege) && !ajoutes.includes(p.siege)).sort((a, b) => a.siege - b.siege);
  for (let i = 0; i < profils.length; i += 8) c.envoyer({ k: "carnet", p: profils.slice(i, i + 8) }, 0);
}

function envoyerProfil(x: Session): void {
  if (!x.client || !x.conv || !vue.monPseudo) return;
  x.couleur ??= x.conv.couleurLibre();
  const pseudo = vue.monPseudo;
  const couleur = x.couleur;
  const avatar = x.avatar ?? null;
  x.client.envoyer({ k: "profil", pseudo, couleur, avatar }, 0, undefined, (local) => {
    profilsEnVol.set(local, { pseudo, couleur });
    x.conv!.monProfil(pseudo, couleur);
    x.conv!.avatars.set(x.client!.siege, avatar);
  });
  envoyerMonCarnet(x);
}
/** Nos messages `profil` en attente de leur rang (numéro local → contenu). */
const profilsEnVol = new Map<number, { pseudo: string; couleur: number }>();

/**
 * Erreur du pseudonyme (règles du moteur, noms réservés, unicité dans le salon), ou null s'il est
 * valable. Accents latins permis (décision du propriétaire du 6 décembre, campagne d'essais,
 * n° 27) ; « Chloé » et « Chloe » ont la même clé d'unicité. Noms réservés (SALON-ACCES-15) :
 * Shhgone, admin, Createur, System, ParticipantN… (moteur : `pseudoReserveSalon`).
 */
export function verifierPseudo(p: string): { code: "longueur" | "caracteres" | "pris" | "reserve" | "invalide" } | { ok: string } {
  const x = s;
  if (!x) return { code: "invalide" };
  let net2: string;
  try {
    net2 = x.eng.pseudoSalonValide(p);
  } catch (e) {
    const m = (e as Error).message;
    return { code: m === "pseudo_longueur" ? "longueur" : m === "pseudo_caracteres" ? "caracteres" : "invalide" };
  }
  try {
    if (x.eng.pseudoReserveSalon(x.eng.cleUnicite(net2))) return { code: "reserve" };
  } catch {
    return { code: "invalide" };
  }
  if (x.conv?.pseudoPris(net2)) return { code: "pris" };
  return { ok: net2 };
}

/**
 * Forme du pseudonyme comparée aux pseudos de compte (A-Z, a-z, 0-9, `-`, `_`) : sans ses
 * accents (« Chloé » → « Chloe », même clé). Pseudonyme invalide : rendu tel quel.
 */
export function pseudoPourCompte(p: string): string {
  const x = s;
  if (!x) return p;
  try {
    return x.eng.pseudoSansAccents(x.eng.pseudoSalonValide(p));
  } catch {
    return p;
  }
}

/** « Entrer dans le salon » : pseudonyme annoncé (chiffré) aux membres, puis la conversation. */
/** Clé locale de la preuve (un Argon2id de plus, sel neuf) ; écrite quand le pseudonyme est accepté. */
async function preparerPreuve(x: Session, mdp: string): Promise<void> {
  if (!x.preuve) return;
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const kArgon = await passwordKey(mdp.normalize("NFC"), sel, KDF_CREATE).catch(() => null);
  if (!kArgon || s !== x) {
    kArgon?.fill(0);
    return;
  }
  const cle = await preuve.importerCle(await cleMembreLocal(kArgon, origineLien(x)));
  kArgon.fill(0);
  x.preuve.cle = cle;
  x.preuve.sel = sel;
  ecrirePreuve(x);
}
/** K_lien de l'invitation d'origine (l'index et K_m en viennent, même après une rotation). */
function origineLien(x: Session): Uint8Array {
  return x.lienOrigine ?? x.kLien;
}
function ecrirePreuve(x: Session): void {
  // Mêmes moments (entrée, rotation, nouvelle place, droits retrouvés) : « Mes salons » aussi.
  memoriser(x);
  const c = x.client;
  if (!x.preuve?.cle || !x.preuve.sel || !c || !vue.monPseudo || !x.kMaitre) return;
  const g = c.graineRetour();
  void preuve.ecrire(x.preuve.index, x.preuve.cle, x.preuve.sel, { jeton: c.jeton, siege: c.siege, pseudo: vue.monPseudo, couleur: x.couleur ?? 0, kMaitre: x.kMaitre, sGestion: x.sGestion, silence: vue.silence, appels: vue.appels, averti: x.averti ?? null, graineRetour: g }, vue.finMs).finally(() => g.fill(0));
}

/** Mode silencieux (v3 §14.4) : « toujours », 1 h, 8 h, ou null pour réactiver le son. */
export function silencieux(choix: "toujours" | 1 | 8 | null): void {
  vue.silence = choix === null ? 0 : finSilence(choix, Date.now());
  if (!s) return;
  ecrirePreuve(s);
  garderEtat(s);
}
/** Rotation reçue (ou faite) : la preuve garde la NOUVELLE K_maître_s (spec §39.13.3). */
async function preuveRotation(x: Session, kMaitre: Uint8Array): Promise<void> {
  x.kMaitre?.fill(0);
  x.kMaitre = kMaitre.slice();
  ecrirePreuve(x);
}
async function reprendreParLaPreuve(x: Session, mdp: string, sel: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const kArgon = await passwordKey(mdp.normalize("NFC"), sel, KDF_CREATE);
  const cle = await preuve.importerCle(await cleMembreLocal(kArgon, x.kLien));
  kArgon.fill(0);
  const c = await preuve.ouvrir(x.preuve!.index, cle);
  if (!c) return false;
  x.preuve!.cle = cle;
  x.kMaitre = c.kMaitre as Uint8Array<ArrayBuffer>;
  x.couleur = c.couleur;
  if (c.graineRetour) x.graine = c.graineRetour as Uint8Array<ArrayBuffer>;
  if (c.sGestion) x.sGestion = c.sGestion as Uint8Array<ArrayBuffer>;
  const lu = await lireEtatGarde(c.jeton, c.siege);
  if (s !== x) {
    lu.etat?.etat.fill(0);
    return true;
  }
  const cles = x.eng.clesDepuisMaitre(c.kMaitre);
  x.cles?.free();
  x.cles = cles;
  const { client, etat } = clientDeRetour(x, cles, c.jeton, c.siege, lu);
  demarrer(x, client, { jeton: c.jeton, siege: c.siege, seq: 0, nonce: new Uint8Array(16), expiresInS: Math.max(0, (vue.finMs - Date.now()) / 1000), maxMembers: etat?.places || x.meta?.maxMembers || vue.places, budgetLeft: 0, appels: appelsDuServeur() ?? c.appels === true });
  apresRetour(x, etat);
  if (!etat) x.averti = c.averti ?? null;
  vue.monPseudo = c.pseudo;
  if (!etat) vue.silence = c.silence ?? 0;
  envoyerProfil(x);
  vue.etape = "conversation";
  memoriser(x);
  return true;
}

/**
 * Place prise au clic « Entrer » (décision n° 6) : on ne connaît les pseudonymes des présents
 * qu'une fois dans le groupe. Avant d'annoncer le nôtre, on attend (5 s au plus) d'être dans le
 * groupe et d'avoir le profil de chaque présent : sinon notre annonce, numérotée avant le profil
 * qu'un ancien nous renvoie, prendrait chez NOUS un pseudonyme déjà pris chez les autres (vues
 * divergentes). Délai dépassé : on annonce quand même (l'ordre des annonces tranche, comme avant).
 */
async function attendreProfils(x: Session, maxMs = 5000): Promise<void> {
  const fin = Date.now() + maxMs;
  const prets = () => {
    const c = x.conv;
    if (!c || !vue.dansLeGroupe) return false;
    for (const p of c.presents) if (p !== c.moi && !c.profils.has(p)) return false;
    return true;
  };
  while (s === x && !prets() && Date.now() < fin) await new Promise((r) => setTimeout(r, 100));
}

export async function entrer(pseudo: string, depuis: "explication" | "pret" = "explication"): Promise<boolean> {
  const x = s;
  const v = verifierPseudo(pseudo);
  if (!x || !("ok" in v)) return false;
  // La place n'est prise qu'ici (décision n° 6 du 6 décembre).
  if (!(await prendrePlace(x)) || s !== x) return false;
  await attendreProfils(x);
  if (s !== x || vue.etape !== depuis) return false;
  // Pseudonyme déjà pris par un présent : le champ le dit (« Déjà pris dans ce salon. »), la place
  // reste prise, rien n'est annoncé.
  if (x.conv?.pseudoPris(v.ok)) {
    vue.rev++;
    return false;
  }
  vue.monPseudo = v.ok;
  if (x.conv) x.conv.pseudoRefuse = false;
  envoyerProfil(x);
  // Entrée rangée dans « Salons » (nom et retour d'un clic, scellés par K_L si la liste est
  // ouverte) AVANT d'afficher la conversation : écrite après, elle était perdue par une page
  // rechargée ou quittée dans l'instant qui suit l'entrée (écriture IndexedDB abandonnée avec la
  // page ; salons-rejoints.spec.ts, 2 workers). Au plus ENTREE_GARDEE_MAX_MS d'attente.
  await Promise.race([memoriser(x, true), new Promise<void>((r) => setTimeout(r, ENTREE_GARDEE_MAX_MS))]);
  if (s !== x || vue.etape !== depuis) return false;
  vue.etape = "conversation";
  ecrirePreuve(x);
  // État du groupe gardé dès l'entrée (s'il est déjà sûr ; sinon à la fin du rattrapage).
  planifierEtat(x);
  return true;
}

/**
 * Changer de pseudonyme dans le salon (v3 §7.1 ; décision du propriétaire du 6 décembre,
 * campagne d'essais, n° 24) : mêmes règles qu'à l'entrée (moteur, unicité dans le salon) ; le
 * nouveau profil part chiffré dans le groupe, comme à l'entrée (jamais en clair au serveur) ;
 * chacun affiche « X s'appelle maintenant Y ». Rend l'erreur, ou null.
 */
export function changerPseudo(pseudo: string): "longueur" | "caracteres" | "pris" | "reserve" | "invalide" | "inchange" | null {
  const x = s;
  if (!x?.client || !x.conv || vue.etape !== "conversation") return "invalide";
  const v = verifierPseudo(pseudo);
  if (!("ok" in v)) return v.code;
  if (v.ok === vue.monPseudo) return "inchange";
  vue.monPseudo = v.ok;
  envoyerProfil(x);
  ecrirePreuve(x);
  vue.rev++;
  return null;
}

/**
 * Créateur : nomme ou renomme le salon (D42-69). « invalide » : nom vide ou trop long après
 * nettoyage (1 à 40 caractères) ; « impossible » : pas créateur, ou hors du groupe. Le nouveau nom
 * s'affiche à l'écho de son Commit (événement `nom`), comme chez tous les membres.
 */
export function renommerSalon(brut: string): "ok" | "deja" | "invalide" | "impossible" | "ancienne_version" {
  const x = s;
  if (!x?.client || !x.client.createur || !vue.dansLeGroupe) return "impossible";
  let nom: string;
  try {
    nom = x.eng.nettoyerNomSalon(brut);
  } catch {
    return "invalide";
  }
  const r = x.client.renommer(nom);
  if (r === "envoi") {
    vue.renommage = { etat: "attente", nom };
    return "ok";
  }
  return r;
}

/** Règle d'effacement des nouveaux messages (C-5 : réglable par tout participant ; 5 min par défaut). */
export function regleCourante(): Regle {
  return s?.conv?.regle ?? 2;
}

/** Tout participant change la règle d'effacement (v3 §5) : message chiffré `regle`, ligne chez tous. */
export function changerRegle(r: Regle): void {
  const x = s;
  if (!x?.client || !x.conv || r < 1) return;
  x.client.envoyer({ k: "regle", regle: r }, 0, undefined, (local) => x.conv!.regleLocale(local, r));
}

/** État d'effacement d'un message à l'écran (moteur : `etatEffacement`), compte à rebours local seulement. */
export function effacement(b: Bulle, maintenantMs: number): { etat: "visible" } | { etat: "rebours"; finMs: number } | { etat: "efface" } {
  const x = s;
  if (!x || b.regle === 0) return { etat: "visible" };
  // Notre message : compte à rebours seulement une fois vu de tous les lecteurs attendus (ou 24 h).
  const vuMs = b.moi ? (x.conv?.debutExpediteur(b, maintenantMs) ?? null) : (x.conv?.vuLe.get(b.cle) ?? null);
  try {
    return x.eng.etatEffacement({ regle: b.regle, maintenantMs, vuParMoiMs: vuMs, effaceParServeur: false });
  } catch {
    return { etat: "visible" };
  }
}

// --- Lien de gestion collé dans la conversation (32) -----------------------------------

/** Secret du lien de gestion collé, en attente du choix de la personne (mémoire seulement). */
let gestionEnAttente: Uint8Array<ArrayBuffer> | undefined;
function oublierGestionCollee(): void {
  gestionEnAttente?.fill(0);
  gestionEnAttente = undefined;
}

/**
 * Texte tapé ou collé dans la saisie : s'il contient un lien de gestion, rien ne part (ni message,
 * ni « écrit ») ; le secret reste en mémoire le temps que la personne choisisse, la saisie est
 * vidée par l'écran. Rend vrai si le texte a été intercepté. Jamais gardé ailleurs : ni historique,
 * ni stockage ; la preuve de membre ne le reçoit que si les droits sont rendus.
 */
export function intercepterLienGestion(texte: string): boolean {
  const cle = lienGestionDans(texte);
  if (!cle) return false;
  oublierGestionCollee();
  if (vue.createur || !s?.client) {
    cle.fill(0);
    vue.gestionCollee = "deja";
  } else {
    gestionEnAttente = cle;
    vue.gestionCollee = "proposee";
  }
  return true;
}

/** « Annuler » (ou fermeture) : le secret collé est mis à zéro. */
export function annulerGestionCollee(): void {
  oublierGestionCollee();
  vue.gestionCollee = null;
}

/**
 * « Retrouver mes droits de créateur » : siège 0 avec J_gestion (seul envoyé au serveur), ancienne
 * place rendue, rôle rendu dès le Commit qui l'ajoute (client.reprendreLeRole). Un lien d'un autre
 * salon (400) ne change rien.
 */
export async function reprendreDroits(): Promise<void> {
  const x = s;
  const cle = gestionEnAttente;
  gestionEnAttente = undefined;
  if (!x?.client || !cle) {
    cle?.fill(0);
    vue.gestionCollee = null;
    return;
  }
  try {
    await x.client.reprendreLeRole(cle);
    if (s !== x) return;
    x.sGestion?.fill(0);
    x.sGestion = cle.slice();
    x.gestionColle = true;
    vue.createur = true;
    vue.gestionCollee = "fait";
    ecrirePreuve(x);
  } catch (e) {
    vue.gestionCollee = e instanceof api.SalonError && e.code === "bad_request" ? "autre" : (e as Error).message === "hors_ligne" ? "horsligne" : "erreur";
  } finally {
    cle.fill(0);
  }
}

export function envoyerTexte(texte: string, cite: string | null): void {
  const x = s;
  if (!x?.client || !x.conv) return;
  // Exigence C-3 32 : un lien de gestion ne part jamais dans un message.
  if (lienGestionDans(texte)) throw new Error("lien_gestion");
  const t = x.eng.preparerTexte(texte); // blancs rognés autour (CONV-20)
  const regle = regleCourante();
  const message = cite ? { k: "reponse" as const, cible: hexOctets(cite), x: t } : { k: "texte" as const, x: t };
  x.client.envoyer(message, regle, undefined, (local) => x.conv!.envoye(local, { sorte: cite ? "reponse" : "texte", texte: t, cite }, regle));
}

export function modifier(b: Bulle, texte: string): void {
  const x = s;
  if (!x?.client || !x.conv || !b.id || !b.moi) return;
  if (lienGestionDans(texte)) throw new Error("lien_gestion");
  const t = x.eng.preparerTexte(texte); // blancs rognés autour (CONV-20)
  x.client.envoyer({ k: "modif", cible: hexOctets(b.id), x: t }, b.regle);
  x.conv.modifierLocal(b.id, t);
}

export function retirer(b: Bulle): void {
  const x = s;
  if (!x?.client || !x.conv || !b.id || !b.moi || b.seq === null) return;
  x.client.retirerPourTous(b.seq, hexOctets(b.id), b.regle);
  liberer(b.cle);
  x.conv.retirerLocal(b.id);
  oublierRetire(x, hexOctets(b.id), x.client.siege);
  planifierEtat(x);
}

/**
 * Message `cible` retiré pour tous par `auteur` (décision du propriétaire du 6 décembre) : il ne
 * reste dans la base de l'appareil qu'un talon « message retiré » ; ses réactions et ses
 * modifications en partent, et nos propres modifications de ce message sont retirées du
 * serveur (`0x02`). Un retrait d'un autre que l'auteur ne change rien (journal.ts).
 */
function oublierRetire(x: Session, cible: Uint8Array, auteur: number): void {
  const g = garde(x);
  const c = x.client;
  if (g.efface || !c) return;
  const r = apresRetrait(g.journal, cible, auteur, c.siege, (o) => x.eng.decoder(o), (e) => x.eng.encoder(e));
  g.journal = r.journal;
  if (r.aRetirer.length > 0) c.retirerTrames(r.aRetirer);
}

// --- Pièces -------------------------------------------------------------------------

/** Fichiers ouverts ou enregistrés ici (écran « Fichiers » : « Nouveau » sinon), en mémoire seulement. */
export const fichiersOuverts = new SvelteSet<string>();
/** Avatars masqués pour soi (v3 §7.2 : une photo peut être choquante), en mémoire seulement. */
export const masques = new SvelteSet<number>();
/** Adresses blob: des pièces affichées (clé de la bulle → URL), révoquées à l'effacement. */
export const pieces = $state({
  urls: {} as Record<string, string>,
  erreurs: {} as Record<string, string>,
  lecture: {} as Record<string, true>,
  /** Lecture en cours d'une grosse pièce (vidéo, photo de plus de 16 Mo) : fraction déchiffrée (SM-15). */
  avancement: {} as Record<string, number>,
  aConfirmer: [] as File[],
  /** Envoyés de la même sélection pendant que `aConfirmer` attend une réponse (SM-18). */
  partis: 0,
  /** Noms (nettoyés) des fichiers refusés pour leur taille, sans envoi (SM-23). */
  tropGros: [] as string[],
});
/**
 * Pièces déjà en clair en mémoire (clé de bulle) : nos fichiers d'origine et chaque pièce lue
 * (affichée ou enregistrée). « Enregistrer » et « Télécharger (N) » s'en servent sans relire le
 * serveur : chaque membre ne télécharge une pièce qu'une fois (429 budget au-delà, définitif).
 * Oubliées avec l'adresse blob: (`liberer`).
 */
const originaux = new Map<string, Blob>();
/** Lectures en cours (clé de bulle) : un second clic attend la même lecture au lieu d'en lancer une autre. */
const lectures = new Map<string, { l: Promise<Blob>; arret: AbortController }>();

/** Pièce en clair : déjà en mémoire, lecture en cours, ou lue du serveur (puis gardée). */
function lire(x: Session, b: Bulle, max: number): Promise<Blob> {
  const deja = originaux.get(b.cle);
  if (deja) return Promise.resolve(deja);
  const enCours = lectures.get(b.cle);
  if (enCours) return enCours.l;
  // Avancement montré pour les grosses pièces seulement (« Lecture… 34 % », SM-15).
  const suivre = b.piece!.taille > AFFICHE_MAX ? (f: number) => void (pieces.avancement[b.cle] = Math.floor(f * 100)) : undefined;
  const arret = new AbortController();
  const l: Promise<Blob> = lirePiece(net(), x.client!.jeton, b.piece!.ref!, max, suivre, arret.signal)
    .then((blob) => {
      // Pièce retirée ou effacée pendant la lecture (liberer) : rien n'est gardé.
      if (s === x && lectures.get(b.cle)?.l === l) {
        originaux.set(b.cle, blob);
        delete pieces.erreurs[b.cle];
      }
      return blob;
    })
    .finally(() => {
      delete pieces.avancement[b.cle];
      if (lectures.get(b.cle)?.l !== l) return;
      lectures.delete(b.cle);
      delete pieces.lecture[b.cle];
    });
  lectures.set(b.cle, { l, arret });
  pieces.lecture[b.cle] = true;
  return l;
}
let pieceLocale = 0;

/** Code d'échec d'un envoi de pièce, pour la bulle (Conversation.svelte, `echec`). */
export function codeEchecPiece(e: unknown): string {
  if (e instanceof api.SalonError) {
    if (e.code === "limit") return `limite:${e.retryS ?? 0}`;
    if (e.code === "rate") return `debit:${e.retryS ?? 0}`;
    if (e.code === "quota") return "quota";
    if (e.code === "budget" && e.reste !== undefined) return `budget:${e.reste}`;
    return e.code;
  }
  return e instanceof Error ? e.message : "erreur";
}

/**
 * File d'envoi de nos pièces (envois.svelte.ts) : deux voies (petites, grosses), attente des
 * refus temporaires, « Réessayer », « Annuler » (SM-3, SM-4, SM-6, SM-8).
 */
export const envois = new FileEnvois(codeEchecPiece);

const MIME = /^[a-z]+\/[a-z0-9][a-z0-9.+-]{0,80}$/;

function liberer(cle: string): void {
  const u = pieces.urls[cle];
  if (u) URL.revokeObjectURL(u);
  delete pieces.urls[cle];
  originaux.delete(cle);
  lectures.get(cle)?.arret.abort();
  lectures.delete(cle);
  delete pieces.lecture[cle];
  delete pieces.avancement[cle];
}
function oublierPieces(): void {
  envois.vider();
  fermerVisionneuse();
  for (const k of Object.keys(pieces.urls)) liberer(k);
  originaux.clear();
  for (const { arret } of lectures.values()) arret.abort();
  lectures.clear();
  pieces.lecture = {};
  pieces.avancement = {};
  accusesPiece.clear();
  pieces.aConfirmer = [];
  pieces.partis = 0;
  pieces.tropGros = [];
  pieces.erreurs = {};
}

/**
 * Fichiers choisis (sélecteur, glisser-déposer, coller) : nettoyés comme les partages
 * (stripMetadata), puis envoyés un par un, chacun dans son message. Ceux dont le nettoyage a
 * échoué (ou protégés) attendent « Envoyer tel quel » (`telQuel`), dans `pieces.aConfirmer`.
 */
export async function envoyerFichiers(fichiers: File[], telQuel = false): Promise<void> {
  const x = s;
  if (!x?.client || !x.conv) return;
  if (!telQuel) pieces.tropGros = [];
  let envoyes = 0;
  for (const f of fichiers) {
    const mime = MIME.test(f.type) ? f.type : "application/octet-stream";
    let nom: string;
    try {
      nom = x.eng.nettoyerNom(f.name) || "fichier";
    } catch {
      nom = "fichier";
    }
    if (f.size > PIECE_MAX) {
      // Refusé sans envoi ; nommé sous la saisie (SM-23).
      pieces.tropGros = [...pieces.tropGros, nom];
      continue;
    }
    let donnees: Blob = f;
    if (!telQuel) {
      const r = await stripMetadata(f, mime, nom).catch(() => ({ state: "echec" as const, reason: "" }));
      if (s !== x) return; // salon quitté : rien n'est proposé ni envoyé dans le suivant
      if (r.state === "nettoye") donnees = r.data;
      else if (r.state === "echec" || r.state === "protege") {
        pieces.aConfirmer = [...pieces.aConfirmer, f];
        continue;
      }
    }
    const dureeMs = sorteDe(mime) === "video" ? await dureeVideo(donnees, mime) : null;
    if (s !== x) return;
    envoyerBlob(x, donnees, { nom, mime, sorte: sorteDe(mime), dureeMs, vocal: false });
    envoyes++;
  }
  // Le bandeau « Envoyer tels quels » dit que les autres fichiers de la sélection sont partis (SM-18).
  if (!telQuel) pieces.partis = envoyes;
}

/**
 * Durée d'une vidéo envoyée, lue sur l'appareil de l'expéditeur dans les métadonnées du fichier
 * (élément <video> détaché, jamais affiché), pour l'annoncer avant la lecture (SM-15) ; null si
 * le navigateur ne la donne pas en 3 s. Rien de plus n'est envoyé : `duree_ms` existe déjà dans
 * le message `piece` (chiffré).
 */
function dureeVideo(b: Blob, mime: string): Promise<number | null> {
  const type = typeAffichage("video", mime);
  if (typeof document === "undefined" || !type) return Promise.resolve(null);
  return new Promise((ok) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(new Blob([b], { type }));
    const fin = (d: number | null) => {
      clearTimeout(minuteur);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      ok(d);
    };
    const minuteur = setTimeout(() => fin(null), 3000);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => fin(Number.isFinite(v.duration) && v.duration > 0 && v.duration < 86_400 ? Math.round(v.duration * 1000) : null);
    v.onerror = () => fin(null);
    v.src = url;
  });
}

/** « Envoyer tels quels » des fichiers qui n'ont pas pu être nettoyés ; ou abandon. */
export function confirmerTelQuel(oui: boolean): void {
  const f = pieces.aConfirmer;
  pieces.aConfirmer = [];
  pieces.partis = 0;
  if (oui) void envoyerFichiers(f, true);
}
/** Ferme la ligne « trop lourd » sous la saisie (SM-23). */
export function fermerTropGros(): void {
  pieces.tropGros = [];
}

/** Vocal enregistré ici (enregistreur du site, métadonnées déjà retirées). */
export function envoyerVocal(v: { blob: Blob; mime: string; ext: string; ms: number }): void {
  const x = s;
  if (!x?.client) return;
  envoyerBlob(x, v.blob, { nom: `vocal.${v.ext}`, mime: MIME.test(v.mime) ? v.mime.split(";")[0]! : "audio/webm", sorte: "vocal", dureeMs: Math.round(v.ms), vocal: true });
}

function envoyerBlob(x: Session, donnees: Blob, p: { nom: string; mime: string; sorte: PieceInfo["sorte"]; dureeMs: number | null; vocal: boolean }): void {
  const conv = x.conv!;
  const local = --pieceLocale;
  conv.pieceEnvoi(local, { nom: p.nom, mime: p.mime, taille: donnees.size, sorte: p.sorte, dureeMs: p.dureeMs });
  const cle = `l${local}`;
  originaux.set(cle, donnees);
  const type = typeAffichage(p.sorte, p.mime);
  if (type && p.sorte === "image") {
    // Notre photo passe le même contrôle que chez les autres (SM-17) : une image aux dimensions
    // démesurées ou illisibles n'est jamais décodée ici non plus, et l'erreur est la même.
    void previewable(donnees).then((ok) => {
      if (s !== x || !originaux.has(cle) || pieces.urls[cle]) return;
      if (ok) pieces.urls[cle] = URL.createObjectURL(new Blob([donnees], { type }));
      else pieces.erreurs[cle] = "apercu";
    });
  } else if (type) pieces.urls[cle] = URL.createObjectURL(new Blob([donnees], { type }));
  envois.ajouter({
    cle,
    voie: voieDe(donnees.size),
    executer: async (signal, phase) => {
      const c = x.client;
      if (!c || s !== x) throw new Error("fini");
      const ref = await envoyerPiece(net(), c.jeton, donnees, { nom: p.nom, mime: p.mime, vocal: p.vocal, progres: (f) => {
          conv.progresPiece(local, f);
          if (!p.vocal) c.activite("fichier");
        }, phase, signal });
      if (signal.aborted || s !== x) {
        ref.r.fill(0);
        throw new DOMException("Aborted", "AbortError");
      }
      conv.progresPiece(local, 1, ref);
      c.envoyer({ k: "piece", r: ref.r, piece: ref.piece, palier: ref.palier, nom: p.nom, mime: p.mime, taille: donnees.size, sorte: p.sorte, dureeMs: p.dureeMs }, 0, ref.piece, (l) => {
        conv.rattacher(local, l);
      });
    },
    echec: (code) => conv.echec(local, code),
  });
}

/** Numéro local d'une de nos pièces pas encore envoyée (clé « l<n> »), ou null. */
function localDe(cle: string): number | null {
  const m = /^l(-\d+)$/.exec(cle);
  return m ? Number(m[1]) : null;
}

/** « Réessayer » une de nos pièces en échec (SM-4) : même fichier, remis en file. */
export function reessayerPiece(b: Bulle): void {
  const local = localDe(b.cle);
  if (!b.moi || local === null || !s?.conv) return;
  s.conv.reessayerPiece(local);
  if (!envois.reessayer(b.cle)) s.conv.echec(local, b.echec ?? "erreur");
}

/** « Tout réessayer » (barre au-dessus de la saisie, SM-4). */
export function toutReessayer(): void {
  const conv = s?.conv;
  if (!conv) return;
  for (const e of conv.elements) {
    if (e.k !== "bulle" || !e.moi || e.etat !== "echec" || !e.piece) continue;
    const local = localDe(e.cle);
    const f = envois.etats.get(e.cle);
    if (local === null || f?.k !== "echec") continue;
    conv.reessayerPiece(local);
    if (!envois.reessayer(e.cle)) conv.echec(local, e.echec ?? "erreur");
  }
}

/** « Annuler » (en attente ou en cours) ou « Retirer » (en échec) une de nos pièces pas encore envoyée (SM-4, SM-8). */
export function annulerPiece(b: Bulle): void {
  const local = localDe(b.cle);
  if (!b.moi || local === null || !s?.conv) return;
  if (!envois.annuler(b.cle)) return;
  liberer(b.cle);
  s.conv.oublierPieceLocale(local);
}

/** Image que ce navigateur ne sait pas décoder (HEIC hors Safari, SM-13) : plus d'aperçu, « Enregistrer » seulement. */
export function imageIllisible(b: Bulle): void {
  const u = pieces.urls[b.cle];
  if (!u) return;
  URL.revokeObjectURL(u);
  delete pieces.urls[b.cle];
  pieces.erreurs[b.cle] = "format";
}

/** Pièce reçue qui peut exécuter du code (même liste que les partages) : jamais affichée ici, téléchargée après avertissement. */
export function pieceRisquee(b: Bulle): boolean {
  return !!s && risquee(s.eng, b);
}
export function risquee(eng: SalonEngine, b: Bulle): boolean {
  if (b.moi || !b.piece) return false;
  try {
    return isRiskyName(eng.nettoyerNom(b.piece.nom));
  } catch {
    return false; // nom refusé par le moteur : enregistrée sous un nom neutre, sans extension
  }
}

/**
 * Pièce à afficher (image, vocal, vidéo) : relue du serveur et déchiffrée, adresse blob: d'un
 * type sûr seulement ; rien d'autre n'est jamais montré dans la page (UI §12.4).
 */
export async function afficherPiece(b: Bulle, demande = false): Promise<void> {
  const x = s;
  const p = b.piece;
  if (!x?.client || !p?.ref || pieces.urls[b.cle]) return;
  const mime = pieceRisquee(b) ? null : typeAffichage(p.sorte, p.mime);
  // Photo : d'office jusqu'à 16 Mio, sur demande (« Afficher la photo ») jusqu'à 50 Mio (SM-11).
  const max = p.sorte === "video" ? PIECE_MAX : p.sorte === "image" && demande ? PHOTO_MAX : AFFICHE_MAX;
  if (!mime || p.taille > max) return;
  // Plafond de sortie, budget de lecture ou image déjà refusée à l'affichage : aucun nouvel essai.
  if (lectureDefinitive(pieces.erreurs[b.cle]) || pieces.erreurs[b.cle] === "apercu" || pieces.erreurs[b.cle] === "format") return;
  try {
    const blob = await lire(x, b, max);
    if (s !== x) return;
    // Image aux dimensions démesurées ou illisibles (bombe de décompression) : jamais décodée
    // d'office ; elle reste en mémoire pour « Enregistrer » (aucune seconde lecture du serveur).
    if (p.sorte === "image" && !(await previewable(blob))) {
      pieces.erreurs[b.cle] = "apercu";
      return;
    }
    // Deux appels pour la même lecture : une seule adresse blob:.
    if (s !== x || pieces.urls[b.cle] || !originaux.has(b.cle)) return;
    pieces.urls[b.cle] = URL.createObjectURL(new Blob([blob], { type: mime }));
  } catch (e) {
    pieces.erreurs[b.cle] = causeLecture(e);
  }
}

/** « Enregistrer » : le fichier, sous son nom nettoyé, en octets bruts (jamais ouvert par la page). */
export async function enregistrerPiece(b: Bulle): Promise<void> {
  const x = s;
  const p = b.piece;
  if (!x?.client || !p) return;
  if (lectureDefinitive(pieces.erreurs[b.cle]) && !originaux.has(b.cle)) return; // refus définitif : aucun nouvel essai
  try {
    const blob = originaux.get(b.cle) ?? (p.ref ? await lire(x, b, PIECE_MAX) : null);
    if (!blob) return;
    const url = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
    let nom = "fichier";
    try {
      nom = x.eng.nettoyerNom(p.nom) || nom;
    } catch {
      // nom refusé par le moteur : nom neutre
    }
    clickDownload(url, nom);
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
    accuserPiece(b, "piece_telechargee");
  } catch (e) {
    pieces.erreurs[b.cle] = causeLecture(e);
  }
}

/**
 * « Télécharger (N) » (v3 §14.3) : une seule archive .zip faite sur l'appareil (module zip
 * existant : stockée, sans compression ni métadonnée, noms nettoyés par le moteur puis par
 * zipName). 200 Mio au plus (l'archive est assemblée en mémoire). Chaque fichier envoie son
 * accusé « Téléchargé ». Rend null, ou le code d'erreur.
 */
export async function telechargerArchive(bs: Bulle[]): Promise<"trop_gros" | "lecture" | "indisponible" | "sortie" | "relu" | null> {
  const x = s;
  if (!x?.client || bs.length === 0) return "lecture";
  const choisies = bs.filter((b) => b.piece && !b.retire && (b.piece.ref || originaux.has(b.cle)));
  if (choisies.reduce((n, b) => n + b.piece!.taille, 0) > ZIP_BLOB_MAX_SMALL) return "trop_gros";
  let reste = ZIP_BLOB_MAX_SMALL; // tailles réelles : celles des messages ne lient personne
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const z = createZip({
    write: async (c) => void parts.push(c.slice()),
    close: async () => undefined,
    abort: async () => void (parts.length = 0),
  });
  const pris = new Set<string>();
  // Refus définitif déjà reçu pour une pièce choisie : aucun nouvel essai.
  const refusee = choisies.find((b) => lectureDefinitive(pieces.erreurs[b.cle]) && !originaux.has(b.cle));
  if (refusee) return pieces.erreurs[refusee.cle] as "sortie" | "relu";
  let courante: Bulle | undefined;
  try {
    for (const b of choisies) {
      courante = b;
      const p = b.piece!;
      const blob = await lire(x, b, Math.min(PIECE_MAX, reste));
      if ((reste -= blob.size) < 0) throw new Error("trop_gros");
      const octets = new Uint8Array(await blob.arrayBuffer());
      let nom = "fichier";
      try {
        nom = x.eng.nettoyerNom(p.nom) || nom;
      } catch {
        // nom refusé par le moteur : nom neutre
      }
      await z.add(zipName(nom, pris), octets.length, (async function* () {
        yield octets;
      })());
    }
    await z.finish();
  } catch (e) {
    await z.abort().catch(() => undefined);
    if ((e as Error).message === "trop_gros") return "trop_gros";
    const c = causeLecture(e);
    if (lectureDefinitive(c) && courante) pieces.erreurs[courante.cle] = c;
    return c;
  }
  const url = URL.createObjectURL(new Blob(parts, { type: "application/zip" }));
  parts.length = 0;
  clickDownload(url, "salon.zip");
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  for (const b of choisies) {
    fichiersOuverts.add(b.cle);
    accuserPiece(b, "piece_telechargee");
  }
  return null;
}

/** Notre photo pour ce salon (ré-encodée 256 × 256 par ui/avatar.ts) : envoyée chiffrée, puis annoncée. */
export async function choisirAvatar(photo: Uint8Array | null): Promise<void> {
  const x = s;
  if (!x?.client) return;
  const n = (x.choixPhoto = (x.choixPhoto ?? 0) + 1);
  const avatar = photo && (await envoyerPiece(net(), x.client.jeton, new Blob([photo as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), { nom: "avatar.jpg", mime: "image/jpeg", vocal: false }));
  if (s !== x || n !== x.choixPhoto) return; // salon quitté, ou autre photo choisie depuis
  // Octets gardés en mémoire de l'onglet seulement : aperçu dans « Vous dans ce salon » (n° 24).
  x.photo = photo ? photo.slice() : null;
  x.avatar = avatar;
  if (vue.monPseudo) envoyerProfil(x);
}

/** Notre photo pour ce salon (octets en mémoire de l'onglet), ou null. */
export function maPhoto(): Uint8Array | null {
  return s?.photo?.slice() ?? null;
}

/** Octets d'une photo de profil, au plus (v3 §7.2). */
const AVATAR_MAX = 65536;

/**
 * Clé de l'adresse blob: de la photo annoncée par un siège : liée à la pièce annoncée (`piece`),
 * pas au siège seul. Une place redonnée à quelqu'un d'autre, ou une photo changée, ne montre
 * donc jamais l'ancienne photo ; null sans photo annoncée.
 */
function cleAvatar(siege: number): string | null {
  const ref = s?.conv?.avatars.get(siege);
  return ref ? `avatar:${siege}:${b64u(ref.piece as Uint8Array<ArrayBuffer>)}` : null;
}
/** Photos en cours de lecture (une lecture à la fois par photo annoncée). */
const avatarsEnLecture = new Set<string>();
/** Lecture d'une photo échouée (heure) : pas de nouvel essai avant une minute (l'écran relit à chaque changement). */
const avatarsEchoues = new Map<string, number>();

/** Photo de profil d'un siège (profil chiffré, v3 §7.2) : adresse blob: (image/jpeg), ou null (initiale). */
export function avatarUrl(siege: number): string | null {
  const cle = cleAvatar(siege);
  return cle && !masques.has(siege) ? (pieces.urls[cle] ?? null) : null;
}

/** Lit et déchiffre une fois la photo annoncée par un siège (pièce de 64 Ko au plus, JPEG). */
export async function avatarDe(siege: number): Promise<void> {
  const x = s;
  const cle = cleAvatar(siege);
  const ref = x?.conv?.avatars.get(siege);
  if (!x?.client || !ref || !cle || pieces.urls[cle] || avatarsEnLecture.has(cle)) return;
  if (Date.now() - (avatarsEchoues.get(cle) ?? -Infinity) < 60_000) return;
  avatarsEnLecture.add(cle);
  try {
    const blob = await lirePiece(net(), x.client.jeton, ref, AVATAR_MAX);
    // Encore la photo annoncée par ce siège (ni départ, ni nouvelle photo pendant la lecture).
    if (s === x && blob.size <= AVATAR_MAX && (await previewable(blob)) && s === x && cleAvatar(siege) === cle) {
      oublierAvatar(siege);
      pieces.urls[cle] = URL.createObjectURL(new Blob([blob], { type: "image/jpeg" }));
    }
  } catch {
    // avatar indisponible : l'initiale reste
    avatarsEchoues.set(cle, Date.now());
  } finally {
    avatarsEnLecture.delete(cle);
  }
}

/** Oublie les photos lues d'un siège (adresses blob: révoquées) : départ, exclusion, nouvelle photo. */
function oublierAvatar(siege: number): void {
  for (const k of Object.keys(pieces.urls)) if (k.startsWith(`avatar:${siege}:`)) liberer(k);
}

export function reagir(b: Bulle, emoji: string): void {
  const x = s;
  if (!x?.client || !x.conv || !b.id || b.retire) return;
  // Réaction à un message de fichier (règle 0) : règle 3, jamais 0, pour que le serveur la
  // compte comme un message et l'efface au plus tard 24 h après son arrivée (décision du
  // propriétaire du 6 décembre ; en règle 0, il la garderait comme une trame de protocole).
  x.client.envoyer({ k: "reaction", cible: hexOctets(b.id), emoji }, b.regle === 0 ? 3 : b.regle);
  x.conv.reagirLocal(b.id, emoji);
}

/** Message déjà vu sur cet appareil (affiché 1 s, page visible). */
export function estVu(b: Bulle): boolean {
  return s?.conv?.vuLe.has(b.cle) === true;
}
/** Accusés de pièce déjà envoyés (clé de bulle + sorte) : une fois chacun. */
const accusesPiece = new Set<string>();
/**
 * Accusé « Ouvert » ou « Téléchargé » d'une pièce reçue (v3 §14.2) :
 * « Ouvert » = photo ouverte dans la visionneuse (décision du propriétaire du 6 décembre,
 * campagne d'essais, n° 26 : plus à l'affichage de la vignette), vocal ou vidéo lancés ; le site
 * n'a pas de visionneuse de documents (seulement « Enregistrer »).
 */
export function accuserPiece(b: Bulle, sorte: "piece_ouverte" | "piece_telechargee"): void {
  const x = s;
  if (!x?.client || b.moi || !b.id || !b.piece) return;
  const k = `${b.cle}:${sorte}`;
  if (accusesPiece.has(k)) return;
  accusesPiece.add(k);
  x.client.accuser(sorte, [hexOctets(b.id)]);
}

/** Message affiché 1 s, page visible : accusé « vu » (chiffré) et, règles 1 à 3 ou fichier, lecture
 *  au serveur (un fichier lu n'est pas compté dans les messages expirés sans lecture, 0x11). */
export function vu(b: Bulle): void {
  const x = s;
  if (!x?.client || b.moi || !b.id) return;
  x.conv?.marquerVu(b.cle, Date.now());
  x.client.accuser("vu", [hexOctets(b.id)]);
  if ((b.regle !== 0 || b.piece !== null) && b.seq !== null) x.client.lu(b.seq);
  // Instant de lecture gardé avec le journal : au retour, ce message n'est plus « nouveau ».
  planifierEtat(x);
}

// --- Codes, gestion, fin ---------------------------------------------------------------

/** Code du salon (5 groupes de 5 chiffres), le même chez tous les membres, ou null hors du groupe. */
export function code(): string | null {
  return s?.client?.codeSalon() ?? null;
}
/** « J'ai comparé ce code » : gardé sur cet appareil, en mémoire, tant que le code ne change pas. */
export function verifier(oui: boolean): void {
  const c = code();
  if (!s?.conv || !c) return;
  s.conv.verifie = oui ? c : null;
  vue.rev++;
}
export function verifie(): boolean {
  const c = code();
  return c !== null && s?.conv?.verifie === c;
}

/** Destruction par le créateur (J_gestion) ; un membre ne détruit jamais (D42-62). Rend vrai si faite. */
export async function detruire(signaler = false): Promise<boolean> {
  const x = s;
  if (!x?.client) return false;
  const j = x.client.jetonGestion();
  if (!j) return false;
  try {
    await api.detruire(net(), j, signaler);
    return true;
  } catch {
    return false;
  } finally {
    j?.fill(0);
  }
}

/**
 * Créateur : exclut `siege` (ou change seulement l'invitation) ; la nouvelle invitation est
 * affichée (lien de gestion inchangé). Rend le code d'erreur, ou null.
 */
export async function exclureSiege(siege?: number): Promise<string | null> {
  const x = s;
  if (!x?.client || !x.sGestion) return "forbidden";
  try {
    const inv = await exclure(net(), x.eng, x.client, siege);
    if (s !== x) return null;
    const lien = lienSalon(location.origin, "c", inv.kLien, import.meta.env.BASE_URL);
    vue.nouvelleInvitation = { lien, mdp: inv.mdp, sansColis: inv.sansColis };
    x.lienOrigine ??= x.kLien;
    x.kLien = inv.kLien;
    x.mdp = inv.mdp;
    memoriser(x);
    return null;
  } catch (e) {
    return e instanceof api.SalonError ? e.code : "reseau";
  }
}

/** « Quitter et signaler » (spec §39.5) : le serveur fait partir le membre et compte le signalement. */
export async function quitterEtSignaler(categorie?: number): Promise<boolean> {
  const x = s;
  if (!x?.client) return false;
  try {
    await api.signaler(net(), x.client.jeton, categorie);
  } catch {
    return false;
  }
  x.client.arreter("quitte");
  return true;
}

/** Créateur : nombre de places (2 à PLACES_MAX = 20, jamais sous les présents). Rend le code d'erreur, ou null. */
export async function reglerPlaces(n: number): Promise<string | null> {
  const x = s;
  const j = x?.client?.jetonGestion();
  if (!j) return "forbidden";
  try {
    const r = await api.reglages(net(), j, { maxMembers: n });
    vue.places = r.maxMembers;
    return null;
  } catch (e) {
    return e instanceof api.SalonError ? e.code : "reseau";
  } finally {
    j.fill(0);
  }
}

/**
 * Créateur : renouvellement (1, 6, 12 ou 24 h, 3 jours en Plus, 7 jours en Pro, depuis maintenant, conversation effacée pour tous,
 * groupe recréé ; compte comme une création : preuve anti-robot). Rend le code d'erreur, ou null.
 */
export async function renouveler(h: Duree): Promise<string | null> {
  const x = s;
  if (!x?.client) return "forbidden";
  const cap = await captchaDuServeur(transferCtx(location.origin)).catch(() => null);
  if (!cap) return "reseau";
  const p = await solvePow(cap.challenge).catch(() => null);
  if (!p || p.kind !== "pow") return "robot";
  await new Promise((r) => setTimeout(r, Math.max(0, cap.receivedAt + CAPTCHA_MIN_MS - performance.now())));
  const j = x.client.jetonGestion();
  if (!j) return "forbidden";
  // Réservé à Plus et Pro (D42-64). Salon d'un compte Plus ou Pro (D42-86) : renouvelé sans
  // jeton ; on essaie donc d'abord sans, et le serveur répond 402 `offre_requise` AVANT de
  // consommer la preuve anti-robot. Alors seulement, un lot de jetons anonymes (D42-97 : 10 jetons
  // de 10 Mo ; le même portefeuille que les appels), jamais le pass ni le compte : aucun jeton
  // pris au portefeuille pour un salon que le compte paie déjà (ils seraient perdus).
  const preuve = { altcha: p.payload, hp: "" as const, shown_at: cap.shownAt };
  try {
    const r = await api.reglages(net(), j, { renouvelerH: h, preuve });
    vue.finMs = Date.now() + r.expiresInS * 1000;
    return null;
  } catch (e) {
    if (!(e instanceof api.SalonError)) {
      j.fill(0);
      return "reseau";
    }
    if (e.code !== "offre_requise") {
      j.fill(0);
      return e.code;
    }
  }
  const lot = await lotJetonsAcces().catch(() => null);
  if (lot === null) {
    j.fill(0);
    return "offre_requise";
  }
  try {
    const r = await api.reglages(net(), j, { renouvelerH: h, preuve, jetonsAnonymes: lot.jetons });
    vue.finMs = Date.now() + r.expiresInS * 1000;
    return null;
  } catch (e) {
    // Réponse du serveur : rien de dépensé, ou tout rendu ; les jetons reviennent au portefeuille.
    if (e instanceof api.SalonError) await lot.rendre().catch(() => undefined);
    return e instanceof api.SalonError ? e.code : "reseau";
  } finally {
    j.fill(0);
  }
}

/** « En train d'écrire » : une trame au plus par top de la grille de 2,5 s (client.ts ECRIT_MS). */
export function ecrit(): void {
  s?.client?.ecrit();
}

/** « Enregistre un vocal… » ou « envoie un fichier… » chez les autres membres (lot 4). */
export function activite(a: "vocal" | "fichier"): void {
  s?.client?.activite(a);
}

/**
 * « Quitter le salon » : `0x03`, secrets effacés. Invité encore sur la page d'explication (aucune
 * place prise, décision n° 6) : rien à dire au serveur, la clé du lien est oubliée et l'écran de
 * fin dit « Vous avez quitté le salon. » (« Précédent » sur cette page, décision du propriétaire
 * du 6 décembre, campagne d'essais, réponses finales, n° 1).
 */
export function quitter(): boolean {
  if (s?.client) return s.client.quitter();
  if (!s || vue.etape !== "explication") return true;
  oublier();
  vue.fin = "quitte";
  vue.finLe = Date.now();
  vue.etape = "fin";
  return true;
}

/** Reconnexion tout de suite (onglet revenu, réseau revenu). */
export function reveiller(renouveler = false): void {
  s?.client?.reveiller(renouveler);
}

const hexDe = (b: Uint8Array) => Array.from(b, (o) => o.toString(16).padStart(2, "0")).join("");
const hexOctets = (h: string) =>Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

