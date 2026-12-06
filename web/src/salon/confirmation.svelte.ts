// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons ; remplace D42-70, D42-79, D42-88, D42-91,
// D42-105 ; conception du compte §5.7). La page « Salons » (/rooms), « Reprendre ma place » d'un
// salon rechargé, et les gestes « Créer le salon » et « Entrer dans le salon » quand la liste est
// fermée (confirmationAvantSalon, plus bas) : « Partages » et « Paramètres » ne demandent rien.
// - La personne reste connectée. Après INACTIVITE_MS sans activité (app/activite.ts : sauf envoi
//   ou appel en cours ; onglet caché compris, vérifié au retour ; mesurée par l'horloge monotone de
//   la page), la liste est FERMÉE : K_L n'est pas en mémoire (storage/cle-liste.ts), retours et
//   noms des salons restent scellés (storage/salons-cle.ts) et la page montre seulement la carte
//   « Confirmez que c'est vous ».
// - Clé gardée 60 min (décision du propriétaire du 6 décembre, « Garder 60 min ») : après une
//   confirmation, K_L est gardée chiffrée dans la base du compte avec l'heure de la dernière
//   activité, EN HEURE DU SERVEUR (account/liste-gardee.ts). Au chargement d'une page ou d'un
//   onglet, une fois la session rouverte, la liste se rouvre SANS cérémonie ni requête de plus si
//   une activité a eu lieu depuis moins de 60 min (fenêtre glissante) ; sinon l'enregistrement est
//   effacé et la carte reste. Changer l'horloge de l'appareil ne dispense jamais de la passkey.
//   Honnêtement : quelqu'un qui prend l'appareil déverrouillé dans les 60 min voit la liste.
// - Un seul geste : la cérémonie WebAuthn (get) avec les passkeys du COMPTE (cérémonie de
//   réauthentification chargée AVANT le geste, account/session.svelte.ts confirmerSalons ; aucune
//   requête entre le geste et la cérémonie ; sur ordinateur, le QR du téléphone par le navigateur,
//   ou une passkey d'ordinateur déjà existante ; aucune passkey créée). L'entrée PRF est le sel
//   propre à la liste (`sel`, public, gardé ici) ; l'assertion est vérifiée par le serveur.
// - Avec PRF : K_L s'ouvre par l'enveloppe gardée pour cette passkey. Sinon (pas de PRF, autre
//   passkey, première fois, ancien code d'accès) : K_L NEUVE, enveloppée par la sortie PRF s'il y
//   en a une, sinon tenue en mémoire seulement ; les entrées scellées par une autre clé perdent
//   leur scellé et sont refaites depuis le coffre privé du compte (refaireSalonsDepuisCoffre).
// - La sortie PRF ne quitte jamais l'appareil : dérivée par le moteur (HKDF) puis effacée.
// - Un salon ouvert (conversation) n'est pas coupé : seule la liste se ferme.
// - Migration de l'ancien code d'accès : son état (réglage « verrou ») est effacé à la première
//   lecture ; les salons qu'il avait scellés sont refaits depuis le coffre à la première confirmation.
// - Démo : la passkey simulée (account/navigateur.demo.ts), comme le reste du compte.
import { cleListeSalonsPrf } from "../engine/index";
import {
  account,
  confirmationSalonsPrete,
  connecteApresRestauration,
  confirmerSalons,
  fermerCleListe,
  garderCleListe,
  noterActiviteListe,
  preparerConfirmationSalons,
  refaireSalonsDepuisCoffre,
  rouvrirCleListe,
  surSessionOuverte,
} from "../account/session.svelte";
import { ecrireReglage, lireReglage, mesPartages, relireListe, resceller } from "../storage/partages.svelte";
import { cleListe, poserCle, surOubli } from "../storage/cle-liste";
import { REGLAGE_ANCIEN_VERROU, REGLAGE_CLE_SALONS, cleListeDepuisBrut, envelopperPrf, lireEtatCle, nouvelEtat, nouvelleCleListe, ouvrirPrfBrut, unb64u, type DerivationPrf, type EtatCle } from "../storage/salons-cle";
import { INACTIVITE_MS, activiteEnCours } from "../app/activite";

type Bytes = Uint8Array<ArrayBuffer>;
/** Ce que la confirmation demande au compte (account/session.svelte.ts), remplaçable en test. */
export type CompteConfirmation = {
  preparer(): Promise<void>;
  prete(): boolean;
  confirmer(sel: Uint8Array): Promise<{ credId: Bytes; prf: Bytes | null }>;
  refaire(): Promise<void>;
};
/**
 * K_L gardée 60 min sur l'appareil (account/liste-gardee.ts par account/session.svelte.ts),
 * remplaçable en test. `rouvrir` : K_L brute (à effacer) si la liste peut se rouvrir sans passkey.
 */
export type GardeListe = {
  garder(kl: Uint8Array): Promise<void>;
  activite(): Promise<void>;
  rouvrir(): Promise<Bytes | null>;
  fermer(): Promise<void>;
  /** Session rouverte au démarrage : la liste gardée peut alors se rouvrir. Rend l'arrêt. */
  surRestauree(f: () => void): () => void;
};
/**
 * `ouvert` : session du compte ouverte dans cette page (coffres lus ; la cérémonie peut être
 * chargée). `maintenant` : horloge MONOTONE de la page (`performance.now()`), pour l'inactivité :
 * un changement de l'heure de l'appareil ne la raccourcit ni ne l'allonge.
 */
type Deps = { derivation: DerivationPrf; compte: CompteConfirmation; garde: GardeListe; maintenant: () => number; ouvert: () => boolean };
/** Site sans comptes (__COMPTES__ faux) : aucune liste de salons, rien du compte dans le site. */
const sansCompte: CompteConfirmation = {
  preparer: async () => {
    throw new Error("sans_compte");
  },
  prete: () => false,
  confirmer: async () => {
    throw new Error("sans_compte");
  },
  refaire: async () => undefined,
};
const sansGarde: GardeListe = {
  garder: async () => undefined,
  activite: async () => undefined,
  rouvrir: async () => null,
  fermer: async () => undefined,
  surRestauree: () => () => undefined,
};
const defaut = (): Deps => ({
  derivation: cleListeSalonsPrf,
  compte: __COMPTES__ ? { preparer: preparerConfirmationSalons, prete: confirmationSalonsPrete, confirmer: confirmerSalons, refaire: refaireSalonsDepuisCoffre } : sansCompte,
  // Fonctions asynchrones : un échec devient un refus de promesse, jamais une exception au geste.
  garde: __COMPTES__
    ? { garder: async (k) => garderCleListe(k), activite: async () => noterActiviteListe(), rouvrir: async () => rouvrirCleListe(), fermer: async () => fermerCleListe(), surRestauree: (f) => surSessionOuverte(f) }
    : sansGarde,
  maintenant: () => performance.now(),
  ouvert: () => __COMPTES__ && account.etat === "ouvert",
});
let deps: Deps = defaut();

export type ErreurConfirmation = "" | "reseau" | "echec" | "stockage";
export const confirmation = $state({
  /** « fermee » : carte affichée ; « ouverte » : K_L en mémoire, liste visible. */
  statut: "fermee" as "fermee" | "ouverte",
  /** Cérémonie chargée : le bouton peut lancer la passkey sans requête avant. */
  prete: false,
  enCours: false,
  erreur: "" as ErreurConfirmation,
  /**
   * « Continuer sans confirmer » choisi pour le salon en cours (confirmationAvantSalon) : la
   * passkey n'est plus redemandée pour lui (création, puis « Entrer dans le salon » du créateur).
   */
  declinee: false,
  /**
   * Réouverture sans passkey en cours (clé gardée 60 min, au chargement) : ni la carte ni la
   * cérémonie au geste ne partent avant de savoir si la liste se rouvre.
   */
  reouverture: false,
});
let etat: EtatCle | null = null;

/** Tests : dépendances remplacées ; null : celles du site. Rend la réouverture lancée (chargement). */
export function configurerConfirmation(d: Partial<Deps> | null): Promise<void> {
  arretRestauree?.();
  deps = d === null ? defaut() : { ...defaut(), ...d };
  etat = null;
  poserCle(null);
  veille?.();
  derniereEcriture = -Infinity;
  Object.assign(confirmation, { statut: "fermee", prete: false, enCours: false, erreur: "", declinee: false, reouverture: false });
  return demarrerReouverture();
}

// --- Clé gardée 60 min (décision du propriétaire du 6 décembre, « Garder 60 min ») ----------------
// Au chargement, une fois la session du compte rouverte (sa requête donne l'heure du serveur ;
// aucune requête de plus), la liste se rouvre SANS cérémonie si une activité a eu lieu sur
// l'appareil depuis moins de 60 min (heure du serveur, account/liste-gardee.ts) ; sinon
// l'enregistrement est effacé et la carte « Confirmez que c'est vous » reste.
let arretRestauree: (() => void) | undefined;
let reouvertureFaite: Promise<void> = Promise.resolve();
function demarrerReouverture(): Promise<void> {
  try {
    arretRestauree = deps.garde.surRestauree(() => void (reouvertureFaite = rouvrirSansPasskey().catch(() => undefined)));
  } catch {
    arretRestauree = undefined;
  }
  reouvertureFaite = deps.ouvert() ? rouvrirSansPasskey().catch(() => undefined) : Promise.resolve();
  return reouvertureFaite;
}
/** Réouverture du chargement terminée (tests, écrans). */
export const reouvertureTerminee = (): Promise<void> => reouvertureFaite;
/**
 * Lien d'un salon ouvert dans une page neuve : la session du compte rouverte, puis la liste
 * peut-être rouverte sans passkey, AVANT de chercher le retour d'un clic (sinon la page du mot de
 * passe s'afficherait un instant alors que la liste allait se rouvrir).
 */
export async function listeApresChargement(): Promise<void> {
  if (!__COMPTES__) return;
  try {
    await connecteApresRestauration();
  } catch {
    // session non rouverte : la liste reste fermée
  }
  await reouvertureFaite;
}

async function rouvrirSansPasskey(): Promise<void> {
  if (cleListe() || confirmation.reouverture) return;
  confirmation.reouverture = true;
  try {
    const brut = await Promise.resolve()
      .then(() => deps.garde.rouvrir())
      .catch(() => null);
    const k = brut ? await cleListeDepuisBrut(brut).catch(() => null) : null;
    if (!k || cleListe()) return;
    poserCle(k);
    veiller();
    // La visite compte comme activité (heure déjà réécrite par `rouvrir`).
    derniereEcriture = deps.maintenant();
    refleter();
    await resceller();
    await relireListe();
  } finally {
    confirmation.reouverture = false;
  }
}

function refleter(): void {
  confirmation.statut = cleListe() ? "ouverte" : "fermee";
}

/**
 * État local de la clé (sel, enveloppe PRF), créé au besoin ; l'ancien code d'accès est effacé
 * (migration). Lecture et écriture locales seulement. null : l'appareil refuse d'écrire.
 */
async function lireEtat(): Promise<EtatCle | null> {
  if (etat) return etat;
  if ((await lireReglage(REGLAGE_ANCIEN_VERROU)) !== undefined) await ecrireReglage(REGLAGE_ANCIEN_VERROU, undefined);
  const lu = lireEtatCle(await lireReglage(REGLAGE_CLE_SALONS));
  if (lu) return (etat = lu);
  const neuf = nouvelEtat();
  if (!(await ecrireReglage(REGLAGE_CLE_SALONS, neuf))) return null;
  return (etat = neuf);
}

/**
 * Page « Salons » affichée, liste fermée : prépare la carte (état local, cérémonie chargée du
 * serveur avant le geste). Au mieux : un échec réseau est dit sur la carte, « Réessayer » le refait.
 */
export async function preparerConfirmation(): Promise<void> {
  // Liste peut-être rouverte sans passkey (clé gardée 60 min) : rien à préparer alors.
  await reouvertureFaite;
  refleter();
  if (confirmation.statut === "ouverte") return;
  confirmation.erreur = "";
  try {
    if (!(await lireEtat())) {
      confirmation.erreur = "stockage";
      return;
    }
    if (!deps.compte.prete()) await deps.compte.preparer();
    confirmation.prete = deps.compte.prete();
  } catch {
    confirmation.prete = false;
    confirmation.erreur = "reseau";
  }
}

export type Resultat = "ok" | "annule" | "pas_prete" | "reseau" | "echec" | "stockage";

/**
 * Geste « Confirmer avec ma passkey » : la cérémonie part tout de suite (aucune requête avant).
 * « ok » : liste ouverte (et refaite depuis le coffre si K_L est neuve).
 */
export async function confirmer(): Promise<Resultat> {
  const e = etat;
  if (!e || confirmation.enCours) return "pas_prete";
  confirmation.enCours = true;
  confirmation.erreur = "";
  let r: { credId: Bytes; prf: Bytes | null };
  try {
    r = await deps.compte.confirmer(unb64u(e.sel));
  } catch (x) {
    confirmation.enCours = false;
    confirmation.prete = false;
    const m = x instanceof Error ? x.message : "";
    if (m === "annule" || m === "pas_prete") return m;
    confirmation.erreur = m === "webauthn_echec" || m === "webauthn_absent" ? "echec" : "reseau";
    return confirmation.erreur as Resultat;
  }
  confirmation.prete = false;
  try {
    return await ouvrirListe(e, r.credId, r.prf);
  } finally {
    r.prf?.fill(0);
    confirmation.enCours = false;
  }
}

async function ouvrirListe(e: EtatCle, credId: Bytes, prf: Bytes | null): Promise<Resultat> {
  const brut = prf ? await ouvrirPrfBrut(e, credId, prf, deps.derivation).catch(() => null) : null;
  let k: CryptoKey | null;
  if (brut) {
    // Gardée chiffrée 60 min sur l'appareil (« Garder 60 min ») ; la copie brute est effacée.
    await deps.garde.garder(brut).catch(() => undefined);
    k = await cleListeDepuisBrut(brut);
  } else {
    // K_L neuve : enveloppée par cette passkey si elle a rendu une sortie PRF ; sinon tenue en
    // mémoire et gardée 60 min seulement (l'ancienne enveloppe, pour l'ancienne K_L, part).
    const n = await nouvelleCleListe();
    try {
      const suivant: EtatCle = prf ? await envelopperPrf(e, credId, n.brut, prf, deps.derivation) : { v: 2, sel: e.sel };
      if (!(await ecrireReglage(REGLAGE_CLE_SALONS, suivant))) {
        confirmation.erreur = "stockage";
        return "stockage";
      }
      etat = suivant;
      await deps.garde.garder(n.brut).catch(() => undefined);
    } finally {
      n.brut.fill(0);
    }
    k = n.cle;
  }
  if (!k) return "echec";
  poserCle(k);
  veiller();
  derniereEcriture = deps.maintenant();
  refleter();
  // Scellés illisibles oubliés, entrées encore en clair scellées ; puis retours et noms manquants
  // repris du coffre privé (et salons gardés ici pendant que la liste était fermée écrits au coffre).
  await resceller();
  await deps.compte.refaire().catch(() => undefined);
  await relireListe();
  return "ok";
}

/**
 * Referme la liste tout de suite (inactivité) : K_L oubliée de la mémoire, et la clé gardée sur
 * l'appareil effacée, sauf si un autre onglet a noté une activité depuis moins de 60 min
 * (account/liste-gardee.ts `fermer`).
 */
export function fermerListe(): void {
  if (!cleListe()) return;
  poserCle(null);
  confirmation.prete = false;
  refleter();
  void deps.garde.fermer().catch(() => undefined);
  void relireListe();
}

// --- « Créer le salon », « Entrer dans le salon » avec la liste fermée -------------------------------
//
// Décision du propriétaire du 6 décembre (campagne d'essais, « salon créé ou rejoint liste fermée,
// puis page rechargée tôt », option a). Liste fermée dans cette page (cas ordinaire : lien
// d'invitation ouvert dans une page neuve, création juste après l'inscription), un salon était
// gardé sans nom ni retour (rien à sceller sans K_L, partages.ts `corpsScelle`) et ne les
// retrouvait qu'à l'écriture différée du coffre (2 à 12 min) : une page rechargée avant les
// perdait. Avec un compte ouvert sur l'appareil, ces deux gestes lancent donc D'ABORD la cérémonie
// de confirmation de « Salons » (chargée avant le geste ; aucune requête entre le geste et la
// cérémonie) : la liste s'ouvre et le salon est rangé scellé par K_L, comme liste ouverte (rouvert
// après un rechargement par l'enveloppe PRF de la passkey). Le coffre garde son écriture différée
// (§37.11 A-G2). Annulée ou en échec : rien n'est créé ni pris ; la personne réessaie par le même
// bouton, ou choisit « Continuer sans confirmer » (`declinerConfirmation`), en sachant ce qu'elle perd.

/** La cérémonie doit-elle partir au geste « Créer le salon » ou « Entrer dans le salon » ? (réactif) */
export function confirmationAvantSalonRequise(): boolean {
  return deps.ouvert() && mesPartages.mode === "compte" && confirmation.statut === "fermee" && !confirmation.declinee;
}

/**
 * Geste « Créer le salon » ou « Entrer dans le salon » : liste fermée avec un compte ouvert, la
 * cérémonie part TOUT DE SUITE (aucune requête ni attente avant). « ok » : liste ouverte, ou rien à
 * confirmer ; tout autre résultat : rien ne doit être créé ni pris (l'écran le dit).
 */
export async function confirmationAvantSalon(): Promise<Resultat> {
  // Réouverture sans passkey en cours (bouton inactif en principe) : la cérémonie ne part pas.
  if (confirmation.reouverture) return "pas_prete";
  refleter();
  if (!confirmationAvantSalonRequise()) return "ok";
  const r = await confirmer();
  // Annulée ou en échec : la cérémonie est rechargée pour un nouvel essai par le même bouton.
  if (r !== "ok") void preparerConfirmation();
  return r;
}

/** Cérémonie pas encore chargée (bouton inactif un instant) ; une erreur de chargement le rend actif. (réactif) */
export function confirmationEnPreparation(): boolean {
  return confirmationAvantSalonRequise() && (confirmation.reouverture || (!confirmation.prete && !confirmation.enCours && confirmation.erreur === ""));
}

/** « Continuer sans confirmer » : la passkey n'est plus demandée pour ce salon. */
export function declinerConfirmation(): void {
  confirmation.declinee = true;
}
/** Autre salon à créer ou à rejoindre : la question se pose de nouveau. */
export function oublierDeclin(): void {
  confirmation.declinee = false;
}

/** Cérémonie rechargée avant ses 4 min 30 de validité (account/session.svelte.ts). */
export const RECHARGE_MS = 240_000;
/**
 * Garde la cérémonie chargée tant qu'un écran en a besoin : tout de suite, puis toutes les 4 min et
 * au retour sur l'onglet. Rend l'arrêt.
 */
export function garderConfirmationPrete(): () => void {
  void preparerConfirmation();
  const id = setInterval(() => void preparerConfirmation(), RECHARGE_MS);
  const retour = () => {
    if (document.visibilityState === "visible") void preparerConfirmation();
  };
  document.addEventListener("visibilitychange", retour);
  return () => {
    clearInterval(id);
    document.removeEventListener("visibilitychange", retour);
  };
}

// Déconnexion : la base du compte (état de la clé compris) est effacée ; la mémoire l'oublie aussi.
surOubli(() => {
  etat = null;
  confirmation.prete = false;
  refleter();
});

let veille: (() => void) | undefined;
let derniereActivite = 0;
/** Gestes qui comptent comme une activité (n° 11). */
const GESTES = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
/**
 * Après INACTIVITE_MS sans geste, la liste se referme, sauf pendant un envoi ou un appel (n° 11) ;
 * vérifié chaque minute et au retour sur l'onglet (les minuteries dorment en arrière-plan).
 */
function veiller(): void {
  if (typeof document === "undefined") return;
  derniereActivite = deps.maintenant();
  if (veille) return;
  const geste = () => {
    derniereActivite = deps.maintenant();
    noterActivite();
  };
  const retour = () => {
    if (document.visibilityState === "visible") verifierInactivite();
  };
  for (const g of GESTES) document.addEventListener(g, geste, { passive: true, capture: true });
  const chaqueMinute = setInterval(verifierInactivite, 60_000);
  document.addEventListener("visibilitychange", retour);
  veille = () => {
    document.removeEventListener("visibilitychange", retour);
    for (const g of GESTES) document.removeEventListener(g, geste, { capture: true });
    clearInterval(chaqueMinute);
    veille = undefined;
  };
}

/** Contrôle d'inactivité (la minuterie d'une minute et le retour sur l'onglet l'appellent ; les tests aussi). */
export function verifierInactivite(): void {
  if (!cleListe()) return;
  if (activiteEnCours()) {
    derniereActivite = deps.maintenant();
    noterActivite();
    return;
  }
  if (deps.maintenant() - derniereActivite >= INACTIVITE_MS) fermerListe();
}

/** Écriture de l'heure d'activité sur l'appareil, au plus une fois par minute. */
export const ACTIVITE_ECRITE_MS = 60_000;
let derniereEcriture = -Infinity;
/** Activité (geste, envoi, appel) : l'heure gardée avance, au plus une fois par minute. */
function noterActivite(): void {
  if (!cleListe()) return;
  const t = deps.maintenant();
  if (t - derniereEcriture < ACTIVITE_ECRITE_MS) return;
  derniereEcriture = t;
  void deps.garde.activite().catch(() => undefined);
}

// Chargement de la page : la liste se rouvre sans passkey si la clé gardée le permet.
void demarrerReouverture();
