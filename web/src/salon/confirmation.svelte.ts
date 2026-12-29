// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons ; remplace D42-70, D42-79, D42-88, D42-91,
// D42-105 ; conception du compte §5.7). La page « Salons » (/rooms), « Reprendre ma place » d'un
// salon rechargé, et les gestes « Créer le salon » et « Entrer dans le salon » quand la liste est
// fermée (confirmationAvantSalon, plus bas) : « Partages » et « Paramètres » ne demandent rien.
// - Clé gardée (décision du propriétaire du 16 décembre : le verrou d'ouverture, app/verrou.svelte.ts,
//   remplace l'effacement après 60 min) : après une confirmation, K_L est gardée chiffrée dans la
//   base du compte (account/liste-gardee.ts) ; au chargement, une fois la session rouverte, la liste
//   se rouvre SANS cérémonie ni requête. Sans K_L gardée (aucune encore, autre appareil), la page
//   montre seulement la carte « Confirmez que c'est vous » : retours et noms restent scellés
//   (storage/salons-cle.ts). Après une connexion ou une inscription (la passkey vient de servir),
//   une K_L neuve est posée tout de suite, sans seconde demande (audit visuel M4).
// - Un seul geste, le même pour « Déverrouiller » (verrou d'ouverture) : la cérémonie WebAuthn (get) avec les passkeys du COMPTE (cérémonie de
//   réauthentification chargée AVANT le geste, account/session.svelte.ts confirmerSalons ; aucune
//   requête entre le geste et la cérémonie ; sur ordinateur, le QR du téléphone par le navigateur,
//   ou une passkey d'ordinateur déjà existante ; aucune passkey créée). L'entrée PRF est le sel
//   propre à la liste (`sel`, public, gardé ici) ; l'assertion est vérifiée par le serveur.
// - Avec PRF : K_L s'ouvre par l'enveloppe gardée pour cette passkey. Sinon (pas de PRF, autre
//   passkey, première fois, ancien code d'accès) : K_L NEUVE, enveloppée par la sortie PRF s'il y
//   en a une, gardée sur l'appareil dans les deux cas ; les entrées scellées par une autre clé perdent
//   leur scellé et sont refaites depuis le coffre privé du compte (refaireSalonsDepuisCoffre).
// - La sortie PRF ne quitte jamais l'appareil : dérivée par le moteur (HKDF) puis effacée.
// - Migration de l'ancien code d'accès : son état (réglage « verrou ») est effacé à la première
//   lecture ; les salons qu'il avait scellés sont refaits depuis le coffre à la première confirmation.
// - Démo : la passkey simulée (account/navigateur.demo.ts), comme le reste du compte.
import { cleListeSalonsPrf } from "../engine/index";
import {
  account,
  confirmationSalonsPrete,
  connecteApresRestauration,
  confirmerSalons,
  garderCleListe,
  preparerConfirmationSalons,
  refaireSalonsDepuisCoffre,
  rouvrirCleListe,
  surSessionOuverte,
} from "../account/session.svelte";
import { ecrireReglage, lireReglage, mesPartages, relireListe, resceller } from "../storage/partages.svelte";
import { cleListe, poserCle, surOubli } from "../storage/cle-liste";
import { REGLAGE_ANCIEN_VERROU, REGLAGE_CLE_SALONS, cleListeDepuisBrut, envelopperPrf, lireEtatCle, nouvelEtat, nouvelleCleListe, ouvrirPrfBrut, unb64u, type DerivationPrf, type EtatCle } from "../storage/salons-cle";

type Bytes = Uint8Array<ArrayBuffer>;
/** Ce que la confirmation demande au compte (account/session.svelte.ts), remplaçable en test. */
export type CompteConfirmation = {
  preparer(): Promise<void>;
  prete(): boolean;
  confirmer(sel: Uint8Array): Promise<{ credId: Bytes; prf: Bytes | null }>;
  refaire(): Promise<void>;
};
/** K_L gardée sur l'appareil (account/session.svelte.ts), remplaçable en test. */
export type GardeListe = {
  garder(kl: Uint8Array): Promise<void>;
  /** K_L brute gardée (à effacer), ou null. */
  rouvrir(): Promise<Bytes | null>;
  /** Session ouverte (`restauree` : rouverte au chargement). Rend l'arrêt. */
  surOuverte(f: (restauree: boolean) => void): () => void;
};
/** `ouvert` : session du compte ouverte dans cette page (coffres lus ; la cérémonie peut être chargée). */
type Deps = { derivation: DerivationPrf; compte: CompteConfirmation; garde: GardeListe; ouvert: () => boolean };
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
  rouvrir: async () => null,
  surOuverte: () => () => undefined,
};
const defaut = (): Deps => ({
  derivation: cleListeSalonsPrf,
  compte: __COMPTES__ ? { preparer: preparerConfirmationSalons, prete: confirmationSalonsPrete, confirmer: confirmerSalons, refaire: refaireSalonsDepuisCoffre } : sansCompte,
  // Fonctions asynchrones : un échec devient un refus de promesse, jamais une exception au geste.
  garde: __COMPTES__ ? { garder: async (k) => garderCleListe(k), rouvrir: async () => rouvrirCleListe(), surOuverte: (f) => surSessionOuverte(f) } : sansGarde,
  ouvert: () => __COMPTES__ && account.etat === "ouvert",
});
let deps: Deps = defaut();

export type ErreurConfirmation = "" | "reseau" | "echec" | "stockage";
/**
 * Verrou d'ouverture (app/verrou.svelte.ts), branché par veillerVerrou, donc seulement avec
 * __COMPTES__ : posé ? et levé par une confirmation réussie (le même geste).
 */
let verrouOuverture: { pose(): boolean; lever(): void } | null = null;
export function brancherVerrou(v: typeof verrouOuverture): void {
  verrouOuverture = v;
}
/** Verrou d'ouverture posé (réactif). */
export const verrouillee = (): boolean => verrouOuverture?.pose() ?? false;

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
   * Réouverture sans passkey en cours (clé gardée, au chargement) : ni la carte ni la cérémonie au
   * geste ne partent avant de savoir si la liste se rouvre.
   */
  reouverture: false,
});
let etat: EtatCle | null = null;

/** Tests : dépendances remplacées ; null : celles du site. Rend la réouverture lancée (chargement). */
export function configurerConfirmation(d: Partial<Deps> | null): Promise<void> {
  arretOuverte?.();
  deps = d === null ? defaut() : { ...defaut(), ...d };
  etat = null;
  poserCle(null);
  Object.assign(confirmation, { statut: "fermee", prete: false, enCours: false, erreur: "", declinee: false, reouverture: false });
  return demarrerReouverture();
}

// --- Clé gardée (décision du propriétaire du 16 décembre) ------------------------------------------
// Une fois la session du compte ouverte, la liste se rouvre SANS cérémonie ni requête par la clé
// gardée ; sans elle, après une connexion ou une inscription, une K_L neuve est posée.
let arretOuverte: (() => void) | undefined;
let reouvertureFaite: Promise<void> = Promise.resolve();
function demarrerReouverture(): Promise<void> {
  try {
    arretOuverte = deps.garde.surOuverte((restauree) => void (reouvertureFaite = rouvrirSansPasskey(restauree).catch(() => undefined)));
  } catch {
    arretOuverte = undefined;
  }
  reouvertureFaite = deps.ouvert() ? rouvrirSansPasskey(true).catch(() => undefined) : Promise.resolve();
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

async function rouvrirSansPasskey(restauree: boolean): Promise<void> {
  if (cleListe() || confirmation.reouverture) return;
  confirmation.reouverture = true;
  try {
    const brut = await Promise.resolve()
      .then(() => deps.garde.rouvrir())
      .catch(() => null);
    const k = brut ? await cleListeDepuisBrut(brut).catch(() => null) : null;
    if (cleListe()) return;
    if (!k) {
      if (!restauree) await cleNeuve().catch(() => undefined);
      return;
    }
    poserCle(k);
    refleter();
    await resceller();
    await relireListe();
  } finally {
    confirmation.reouverture = false;
  }
}

/** Connexion ou inscription sans K_L gardée : K_L neuve, sans enveloppe PRF (la passkey vient de servir). */
async function cleNeuve(): Promise<void> {
  const e = await lireEtat();
  if (e) await poserNeuve(e, null, null);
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

/** Chargement en cours : l'écran verrouillé et la carte derrière lui le partagent. */
let chargement: Promise<void> | null = null;

/**
 * Liste fermée (carte affichée), ou écran verrouillé (`verrou`) : prépare l'état local et charge la
 * cérémonie du serveur avant le geste. Au mieux : un échec réseau est dit, « Réessayer » le refait.
 * `erreur` : message du geste précédent, gardé à l'écran.
 */
export async function preparerConfirmation(verrou = false, erreur: typeof confirmation.erreur = ""): Promise<void> {
  // Liste peut-être rouverte sans passkey (clé gardée) : rien à préparer alors pour la carte.
  await reouvertureFaite;
  refleter();
  if (confirmation.statut === "ouverte" && !verrou) return;
  confirmation.erreur = erreur;
  try {
    if (!(await lireEtat())) {
      confirmation.erreur = "stockage";
      return;
    }
    if (!deps.compte.prete()) await (chargement ??= deps.compte.preparer().finally(() => (chargement = null)));
    confirmation.prete = deps.compte.prete();
  } catch {
    confirmation.prete = false;
    confirmation.erreur = "reseau";
  }
}

export type Resultat = "ok" | "annule" | "pas_prete" | "reseau" | "echec" | "stockage";

/**
 * Geste « Confirmer avec ma passkey » ou « Déverrouiller » : la cérémonie part tout de suite (aucune
 * requête avant ; vérification de l'utilisateur exigée, assertion vérifiée par le serveur).
 * « ok » : liste ouverte (et refaite depuis le coffre si K_L est neuve) ; déjà ouverte : rien de plus.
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
  // Passkey vérifiée : le verrou d'ouverture se lève, que la liste s'ouvre ou non.
  verrouOuverture?.lever();
  try {
    return cleListe() ? await envelopperGardee(e, r.credId, r.prf) : await ouvrirListe(e, r.credId, r.prf);
  } finally {
    r.prf?.fill(0);
    confirmation.enCours = false;
  }
}

/**
 * Liste déjà ouverte (« Déverrouiller ») : K_L posée à la connexion n'a pas d'enveloppe PRF ; la
 * K_L gardée est enveloppée par cette passkey, pour la rouvrir si la clé gardée se perd.
 */
async function envelopperGardee(e: EtatCle, credId: Bytes, prf: Bytes | null): Promise<"ok"> {
  if (!prf || e.prf) return "ok";
  const brut = await Promise.resolve()
    .then(() => deps.garde.rouvrir())
    .catch(() => null);
  if (!brut) return "ok";
  try {
    const suivant = await envelopperPrf(e, credId, brut, prf, deps.derivation);
    if (await ecrireReglage(REGLAGE_CLE_SALONS, suivant)) etat = suivant;
  } catch {
    // Au mieux : sans enveloppe, une clé gardée perdue donne une K_L neuve refaite depuis le coffre.
  } finally {
    brut.fill(0);
  }
  return "ok";
}

async function ouvrirListe(e: EtatCle, credId: Bytes, prf: Bytes | null): Promise<Resultat> {
  const brut = prf ? await ouvrirPrfBrut(e, credId, prf, deps.derivation).catch(() => null) : null;
  if (!brut) return poserNeuve(e, credId, prf);
  // Gardée chiffrée sur l'appareil ; la copie brute est effacée.
  await deps.garde.garder(brut).catch(() => undefined);
  const k = await cleListeDepuisBrut(brut);
  if (!k) {
    confirmation.erreur = "echec";
    return "echec";
  }
  return poser(k);
}

/**
 * K_L neuve, enveloppée par cette passkey si elle a rendu une sortie PRF, et gardée sur l'appareil
 * (l'ancienne enveloppe, pour l'ancienne K_L, part).
 */
async function poserNeuve(e: EtatCle, credId: Bytes | null, prf: Bytes | null): Promise<Resultat> {
  const n = await nouvelleCleListe();
  try {
    const suivant: EtatCle = prf && credId ? await envelopperPrf(e, credId, n.brut, prf, deps.derivation) : { v: 2, sel: e.sel };
    if (!(await ecrireReglage(REGLAGE_CLE_SALONS, suivant))) {
      confirmation.erreur = "stockage";
      return "stockage";
    }
    etat = suivant;
    await deps.garde.garder(n.brut).catch(() => undefined);
  } finally {
    n.brut.fill(0);
  }
  return poser(n.cle);
}

async function poser(k: CryptoKey): Promise<Resultat> {
  poserCle(k);
  refleter();
  // Scellés illisibles oubliés, entrées encore en clair scellées ; puis retours et noms manquants
  // repris du coffre privé (et salons gardés ici pendant que la liste était fermée écrits au coffre).
  await resceller();
  await deps.compte.refaire().catch(() => undefined);
  await relireListe();
  return "ok";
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
 * Garde la cérémonie chargée tant qu'un écran en a besoin (`verrou` : écran verrouillé, liste
 * ouverte ou non) : tout de suite, puis toutes les 4 min et au retour sur l'onglet. Rend l'arrêt.
 */
export function garderConfirmationPrete(verrou = false): () => void {
  void preparerConfirmation(verrou);
  const id = setInterval(() => void preparerConfirmation(verrou), RECHARGE_MS);
  const retour = () => {
    if (document.visibilityState === "visible") void preparerConfirmation(verrou);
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

// Chargement de la page : la liste se rouvre sans passkey si la clé gardée le permet.
void demarrerReouverture();
