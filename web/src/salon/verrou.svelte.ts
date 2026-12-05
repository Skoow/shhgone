// Verrou (D42-70, D42-79 ; réglé seulement dans Paramètres depuis D42-88) : un code à 6 chiffres
// (D42-105 ; les codes à 4 chiffres posés avant s'ouvrent toujours, `verrou.chiffres`, et
// Paramètres propose d'en choisir un à 6 : changerCode)
// (et au choix Face ID ou empreinte sur téléphone) qui protège, au choix, Paramètres, Salons et
// Partages. Un seul code, une seule Face ID, un seul déverrouillage pour toutes les pages (K_L en
// mémoire), même reverrouillage. État, activation (code confirmé ; les trois pages protégées),
// pages protégées (changées seulement verrou ouvert), déverrouillage, désactivation (code
// demandé), reverrouillage après REVERROU_MS onglet caché (ou à la fermeture : K_L n'est qu'en
// mémoire). Nommé « Code d'accès » dans l'interface depuis D42-91 (les noms du code restent).
// « Code oublié » (D42-91) : ne retire plus rien ici ; l'écran propose « Se déconnecter », qui
// efface la base du compte (état du verrou compris) et la mémoire (verrou-cle.ts oublierVerrou,
// suivi ici par surOubli) ; après la reconnexion avec la passkey, le code est à refaire. « Salons » protégé : retours et noms scellés par K_L ; sinon en clair sous
// la clé de la base (reecrireSalons à chaque changement).
// Passkey locale : par account/webauthn.ts (navigator.credentials n'est touché que par
// account/navigateur.ts ; passkey simulée dans la démo) ; exception écrite à « seulement
// account/session.svelte hors du compte » (source-rules.test.ts) : la passkey du verrou ne dépend
// pas du compte. Aucune requête réseau, rien envoyé au serveur ; la sortie PRF ne sert qu'ici (HKDF
// du moteur) puis est effacée. Proposée sur téléphone seulement (D42-59 : pas de passkey créée sur
// l'ordinateur).
import { cleVerrouCode, cleVerrouPrf } from "../engine/index";
import { creer, obtenir, plateformeDisponible, prfApresCreation } from "../account/webauthn";
import { REGLAGE_VERROU, ecrireReglage, lireReglage, reecrireSalons, relireListe } from "../storage/partages.svelte";
import { cleListe, poserActif, poserCle, surOubli } from "../storage/verrou-cle";
import { activiteEnCours } from "../app/activite";
import { t } from "../i18n/i18n.svelte";
import { CHIFFRES, INACTIVITE_MS, PAGES_PAR_DEFAUT, REVERROU_MS, ajouterBio, changerCodeEtat, codeValide, creerVerrou, type Chiffres, essayerCode, identifiantBio, lireEtat, nouvelleCleListe, ouvrirParBio, protege, selBio, type Derivations, type EtatVerrou, type PageVerrou, type PagesVerrou } from "../storage/verrou";

type Bytes = Uint8Array<ArrayBuffer>;
/** Cérémonies de la passkey locale (account/webauthn.ts), remplaçables en test. */
export type PasskeyLocale = {
  plateforme(): Promise<boolean>;
  /** Crée la passkey ; rend son identifiant et la sortie PRF pour `sel` (deuxième geste au besoin), ou null. */
  creer(sel: Bytes): Promise<{ id: Bytes; sortie: Bytes } | null>;
  /** Sortie PRF pour `sel`, ou null. */
  obtenir(id: Bytes, sel: Bytes): Promise<Bytes | null>;
};

type Deps = {
  derivations: Derivations;
  passkey: PasskeyLocale;
  maintenant: () => number;
  /** Téléphone ou tablette (pointeur grossier) : seul endroit où Face ID est proposé. */
  mobile: () => boolean;
};
const defaut = (): Deps => ({
  derivations: { code: cleVerrouCode, prf: cleVerrouPrf },
  passkey: passkeyDuNavigateur(),
  maintenant: () => Date.now(),
  mobile: () => {
    try {
      return globalThis.matchMedia?.("(pointer: coarse)").matches === true;
    } catch {
      return false;
    }
  },
});
let deps: Deps = defaut();
/** Tests : dépendances remplacées ; null : celles du navigateur. */
export function configurerVerrou(d: Partial<Deps> | null): void {
  deps = d === null ? defaut() : { ...defaut(), ...d };
  etat = null;
  poserCle(null);
  Object.assign(verrou, { statut: "lecture", bio: false, bioPossible: false, pages: { parametres: false, salons: false, partages: false }, attenteJusqua: 0, echecs: 0, chiffres: CHIFFRES });
}

export const verrou = $state({
  statut: "lecture" as "lecture" | "inactif" | "verrouille" | "ouvert",
  /** Une passkey locale ouvre aussi la liste. */
  bio: false,
  /** Face ID ou empreinte proposable sur cet appareil (téléphone avec authentificateur intégré). */
  bioPossible: false,
  /** Pages protégées (D42-88) ; toutes à faux sans verrou. */
  pages: { parametres: false, salons: false, partages: false } as PagesVerrou,
  attenteJusqua: 0,
  echecs: 0,
  /** Longueur du code posé (D42-105) : 4 pour un code d'avant, à remplacer par un code à 6. */
  chiffres: CHIFFRES as Chiffres,
});
let etat: EtatVerrou | null = null;

function refleter(): void {
  verrou.statut = etat === null ? "inactif" : cleListe() ? "ouvert" : "verrouille";
  verrou.bio = !!etat?.bio;
  verrou.pages = etat ? { ...etat.pages } : { parametres: false, salons: false, partages: false };
  verrou.attenteJusqua = etat?.attenteJusqua ?? 0;
  verrou.echecs = etat?.echecs ?? 0;
  verrou.chiffres = etat?.chiffres ?? CHIFFRES;
}

/** Lecture locale de l'état (aucune requête). */
export async function chargerVerrou(): Promise<void> {
  etat = lireEtat(await lireReglage(REGLAGE_VERROU));
  poserActif(protege(etat, "salons"));
  if (etat === null) poserCle(null);
  refleter();
  verrou.bioPossible = await bioDisponible();
}

async function bioDisponible(): Promise<boolean> {
  if (!deps.mobile()) return false;
  try {
    return await deps.passkey.plateforme();
  } catch {
    return false;
  }
}

const alea = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
function passkeyDuNavigateur(): PasskeyLocale {
  const rp = () => globalThis.location?.hostname ?? "";
  const ext = (sel: Bytes) => ({ prf: { eval: { first: sel } } }) as AuthenticationExtensionsClientInputs;
  return {
    plateforme: plateformeDisponible,
    async creer(sel) {
      const c = await creer({
        rp: { name: "Shhgone", id: rp() },
        // Nom vu dans le gestionnaire de passkeys du téléphone (TRANS-7) : « Code d'accès Shhgone
        // (cet appareil) », plus « Salons ».
        user: { id: alea(16), name: t("verrou.passkey.nom"), displayName: t("verrou.passkey.nom") },
        challenge: alea(32),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "required" },
        attestation: "none",
        timeout: 60_000,
        extensions: ext(sel),
      });
      const sortie = c.prf ?? (c.prfAnnonce ? await prfApresCreation(rp(), c.credId, sel) : null);
      return sortie ? { id: c.credId, sortie } : null;
    },
    async obtenir(id, sel) {
      const a = await obtenir({ challenge: alea(32), rpId: rp(), allowCredentials: [{ type: "public-key", id, transports: ["internal"] }], userVerification: "required", timeout: 60_000, extensions: ext(sel) });
      return a.prf;
    },
  };
}

/** Passkey locale neuve (cérémonie appelée sans rien attendre avant : geste de la personne). */
async function creerPasskey(): Promise<{ id: Bytes; sel: Bytes; sortie: Bytes } | null> {
  const sel = alea(32);
  const r = await deps.passkey.creer(sel);
  return r ? { ...r, sel } : null;
}

export type Activation = "ok" | "stockage" | "bio";
/**
 * Active le verrou avec ce code (déjà confirmé par l'écran). `bio` : Face ID ou empreinte, si
 * l'appareil le permet (la cérémonie vient d'abord, au geste) ; « bio » : verrou mis, mais sans
 * Face ID (refusé ou sans PRF). Les trois pages sont protégées (PAGES_PAR_DEFAUT) ; toutes les
 * entrées des salons sont scellées.
 */
export async function activer(code: string, bio: boolean): Promise<Activation> {
  const kl = nouvelleCleListe();
  let pk: Awaited<ReturnType<typeof creerPasskey>> = null;
  let bioRate = false;
  if (bio) {
    pk = await creerPasskey().catch(() => null);
    bioRate = pk === null;
  }
  try {
    const r = await creerVerrou(code, deps.derivations, kl);
    let e = r.etat;
    if (pk) e = await ajouterBio(e, r.brut, pk.id, pk.sel, pk.sortie, deps.derivations);
    e = { ...e, pages: { ...PAGES_PAR_DEFAUT } };
    r.brut.fill(0);
    if (!(await ecrireReglage(REGLAGE_VERROU, e))) return "stockage";
    etat = e;
    poserCle(r.cle);
    poserActif(true);
    await reecrireSalons();
    veiller();
    refleter();
    return bioRate ? "bio" : "ok";
  } finally {
    kl.fill(0);
    pk?.sortie.fill(0);
  }
}

export type Ouverture = "ok" | "mauvais" | "attente" | "stockage";
/** Code tapé : la liste s'ouvre jusqu'au reverrouillage. */
export async function deverrouiller(code: string): Promise<Ouverture> {
  if (!etat) return "ok";
  const r = await essayerCode(etat, code, deps.maintenant(), deps.derivations, (e) => ecrireReglage(REGLAGE_VERROU, e));
  etat = r.etat;
  if (!r.ok) {
    refleter();
    return r.raison;
  }
  poserCle(r.cle);
  veiller();
  refleter();
  await relireListe();
  return "ok";
}

/** Face ID ou empreinte (cérémonie appelée au geste, sans rien attendre avant). */
export async function deverrouillerBio(): Promise<"ok" | "echec"> {
  const e = etat;
  const id = e && identifiantBio(e);
  const sel = e && selBio(e);
  if (!e || !id || !sel) return "echec";
  const sortie = await deps.passkey.obtenir(id, sel).catch(() => null);
  if (!sortie) return "echec";
  try {
    const k = await ouvrirParBio(e, sortie, deps.derivations);
    if (!k) return "echec";
    poserCle(k);
    veiller();
    refleter();
    await relireListe();
    return "ok";
  } finally {
    sortie.fill(0);
  }
}

/** Désactive (code demandé) : retours et noms réécrits sans le scellé (toujours sous la clé de la base). */
export async function desactiver(code: string): Promise<Ouverture> {
  if (!etat) return "ok";
  const r = await essayerCode(etat, code, deps.maintenant(), deps.derivations, (e) => ecrireReglage(REGLAGE_VERROU, e));
  etat = r.etat;
  if (!r.ok) {
    refleter();
    return r.raison;
  }
  poserCle(r.cle);
  poserActif(false);
  await reecrireSalons();
  if (!(await ecrireReglage(REGLAGE_VERROU, null))) {
    poserActif(protege(etat, "salons"));
    await reecrireSalons();
    refleter();
    return "stockage";
  }
  etat = null;
  poserCle(null);
  refleter();
  return "ok";
}

/**
 * Nouveau code à 6 chiffres (D42-105), l'ancien demandé (essais comptés comme pour ouvrir) : même
 * K_L, nouveau sel et nouvelle enveloppe ; Face ID et pages gardées. « stockage » : le nouvel état
 * n'a pas pu être écrit (l'ancien code reste valable).
 */
export async function changerCode(ancien: string, nouveau: string): Promise<Ouverture> {
  if (!codeValide(nouveau)) throw new Error("code_invalide"); // vérifié par l'écran avant tout essai
  if (!etat) return "ok";
  const r = await essayerCode(etat, ancien, deps.maintenant(), deps.derivations, (e) => ecrireReglage(REGLAGE_VERROU, e), true);
  etat = r.etat;
  if (!r.ok) {
    refleter();
    return r.raison;
  }
  const brut = r.brut!;
  try {
    const e = await changerCodeEtat(r.etat, brut, nouveau, deps.derivations);
    poserCle(r.cle);
    veiller();
    if (!(await ecrireReglage(REGLAGE_VERROU, e))) {
      refleter();
      return "stockage";
    }
    etat = e;
    refleter();
    return "ok";
  } finally {
    brut.fill(0);
  }
}

/**
 * Protéger ou non une page (D42-88), seulement verrou OUVERT (sinon quiconque retirerait la
 * protection sans le code). « Salons » : entrées scellées par K_L (oui) ou réécrites sans le
 * scellé (non). Faux : refusé ou stockage refusé (rien de changé).
 */
export async function protegerPage(page: PageVerrou, oui: boolean): Promise<boolean> {
  if (!etat || !cleListe()) return false;
  if (etat.pages[page] === oui) return true;
  const e: EtatVerrou = { ...etat, pages: { ...etat.pages, [page]: oui } };
  if (page === "salons" && !oui) {
    poserActif(false);
    await reecrireSalons();
    if (!(await ecrireReglage(REGLAGE_VERROU, e))) {
      poserActif(true);
      await reecrireSalons();
      return false;
    }
  } else {
    if (!(await ecrireReglage(REGLAGE_VERROU, e))) return false;
    if (page === "salons") {
      poserActif(true);
      await reecrireSalons();
    }
  }
  etat = e;
  refleter();
  return true;
}

// Déconnexion (D42-91, « Code oublié » compris) : la base est effacée ; l'état lu et l'écran
// l'oublient aussi (aucun code d'accès jusqu'à ce qu'il soit refait).
surOubli(() => {
  etat = null;
  refleter();
});

/** Reverrouille tout de suite (bouton, ou onglet caché trop longtemps). */
export function verrouiller(): void {
  if (!etat) return;
  poserCle(null);
  refleter();
  void relireListe();
}

let veille: (() => void) | undefined;
/** Gestes qui comptent comme une activité (n° 11). */
const GESTES = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
/**
 * Reverrouillage : onglet caché plus de REVERROU_MS (minuterie, et vérifié au retour : les
 * minuteries dorment en arrière-plan) ; et, même onglet visible, après INACTIVITE_MS sans geste,
 * sauf pendant un envoi ou un appel (décision du 6 décembre n° 11 ; vérifié chaque minute et au
 * retour sur l'onglet).
 */
function veiller(): void {
  if (typeof document === "undefined") return;
  derniereActivite = deps.maintenant();
  if (veille) return;
  let cacheLe = 0;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const inactif = () => {
    if (activiteEnCours()) {
      derniereActivite = deps.maintenant();
      return;
    }
    if (verrou.statut === "ouvert" && deps.maintenant() - derniereActivite >= INACTIVITE_MS) verrouiller();
  };
  const f = () => {
    if (document.visibilityState === "hidden") {
      cacheLe = deps.maintenant();
      minuterie = setTimeout(verrouiller, REVERROU_MS);
    } else {
      if (minuterie) clearTimeout(minuterie);
      minuterie = undefined;
      if (cacheLe && deps.maintenant() - cacheLe >= REVERROU_MS) verrouiller();
      else inactif();
      cacheLe = 0;
    }
  };
  const geste = () => {
    derniereActivite = deps.maintenant();
  };
  for (const g of GESTES) document.addEventListener(g, geste, { passive: true, capture: true });
  const chaqueMinute = setInterval(inactif, 60_000);
  document.addEventListener("visibilitychange", f);
  veille = () => {
    document.removeEventListener("visibilitychange", f);
    for (const g of GESTES) document.removeEventListener(g, geste, { capture: true });
    clearInterval(chaqueMinute);
    if (minuterie) clearTimeout(minuterie);
    veille = undefined;
  };
}
let derniereActivite = 0;

/** Tests : vérifie tout de suite l'inactivité (la minuterie d'une minute fait la même chose). */
export function verifierInactivite(): void {
  if (verrou.statut === "ouvert" && !activiteEnCours() && deps.maintenant() - derniereActivite >= INACTIVITE_MS) verrouiller();
}
