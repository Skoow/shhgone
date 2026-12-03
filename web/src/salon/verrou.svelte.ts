// Verrou des listes (D42-70 pour « Salons », étendu à « Reçus » par D42-79) pour les écrans /rooms
// et /shares (vue « Reçus ») : un seul code, une seule Face ID, un seul déverrouillage pour les
// deux listes (K_L en mémoire), même reverrouillage. « Verrouiller aussi Reçus » : réglage à part,
// désactivé par défaut, gardé dans l'état du verrou (rien sans verrou). État, activation (code à 4 chiffres
// confirmé, et au choix Face ID ou empreinte sur téléphone), déverrouillage, désactivation (code
// demandé), « Code oublié » (les salons rejoints de cet appareil et du compte sont oubliés), et
// reverrouillage après REVERROU_MS onglet caché (ou à la fermeture : K_L n'est qu'en mémoire).
// Passkey locale : par account/webauthn.ts (navigator.credentials n'est touché que par
// account/navigateur.ts ; passkey simulée dans la démo) ; exception écrite à « seulement
// account/session.svelte hors du compte » (source-rules.test.ts) : la passkey du verrou ne dépend
// pas du compte. Aucune requête réseau, rien envoyé au serveur ; la sortie PRF ne sert qu'ici (HKDF
// du moteur) puis est effacée. Proposée sur téléphone seulement (D42-59 : pas de passkey créée sur
// l'ordinateur).
import { cleVerrouCode, cleVerrouPrf } from "../engine/index";
import { creer, obtenir, plateformeDisponible, prfApresCreation } from "../account/webauthn";
import { REGLAGE_VERROU, ecrireReglage, lireReglage, oublierRecus, oublierSalonsRejoints, reecrireSalons, relireListe } from "../storage/partages.svelte";
import { cleListe, poserActif, poserCle } from "../storage/verrou-cle";
import { REVERROU_MS, ajouterBio, creerVerrou, essayerCode, identifiantBio, lireEtat, nouvelleCleListe, ouvrirParBio, selBio, type Derivations, type EtatVerrou } from "../storage/verrou";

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
  Object.assign(verrou, { statut: "lecture", bio: false, bioPossible: false, recus: false, attenteJusqua: 0, echecs: 0 });
}

export const verrou = $state({
  statut: "lecture" as "lecture" | "inactif" | "verrouille" | "ouvert",
  /** Une passkey locale ouvre aussi la liste. */
  bio: false,
  /** Face ID ou empreinte proposable sur cet appareil (téléphone avec authentificateur intégré). */
  bioPossible: false,
  /** « Verrouiller aussi Reçus » (D42-79) : la liste « Reçus » est masquée tant que le verrou est fermé. */
  recus: false,
  attenteJusqua: 0,
  echecs: 0,
});
let etat: EtatVerrou | null = null;

function refleter(): void {
  verrou.statut = etat === null ? "inactif" : cleListe() ? "ouvert" : "verrouille";
  verrou.bio = !!etat?.bio;
  verrou.recus = etat?.recus === true;
  verrou.attenteJusqua = etat?.attenteJusqua ?? 0;
  verrou.echecs = etat?.echecs ?? 0;
}

/** Lecture locale de l'état (aucune requête). */
export async function chargerVerrou(): Promise<void> {
  etat = lireEtat(await lireReglage(REGLAGE_VERROU));
  poserActif(etat !== null);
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
        user: { id: alea(16), name: "Salons", displayName: "Salons" },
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
 * Face ID (refusé ou sans PRF). Toutes les entrées des salons sont scellées.
 */
export async function activer(code: string, bio: boolean, recus = false): Promise<Activation> {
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
    if (recus) e = { ...e, recus: true };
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
    poserActif(true);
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
 * « Verrouiller aussi Reçus » (D42-79). Activer : toujours permis (le verrou doit être mis) ;
 * si le verrou est fermé, « Reçus » est masqué tout de suite. Désactiver : seulement verrou ouvert
 * (sinon quiconque démasquerait la liste sans le code). Faux : refusé ou stockage refusé.
 */
export async function verrouillerRecus(oui: boolean): Promise<boolean> {
  if (!etat || (!oui && !cleListe())) return false;
  const { recus: _r, ...sans } = etat;
  const e: EtatVerrou = oui ? { ...sans, recus: true } : sans;
  if (!(await ecrireReglage(REGLAGE_VERROU, e))) return false;
  etat = e;
  refleter();
  return true;
}

/**
 * « Code oublié » : le verrou est retiré et les salons REJOINTS sont oubliés (cet appareil et
 * compte) ; les salons créés restent, sans retour (leur lien de gestion y ramène). « Reçus »
 * verrouillés aussi (D42-79) : les partages reçus sont oubliés de même (sinon oublier le code les
 * démasquerait). Rend le nombre d'entrées oubliées.
 */
export async function reinitialiser(): Promise<number> {
  poserCle(null);
  // Scellés encore fermés : retirés d'abord, tant que le verrou est mis (rien n'est écrit en clair).
  const n = (await oublierSalonsRejoints()) + (etat?.recus ? await oublierRecus() : 0);
  await ecrireReglage(REGLAGE_VERROU, null);
  etat = null;
  poserActif(false);
  refleter();
  return n;
}

/** Reverrouille tout de suite (bouton, ou onglet caché trop longtemps). */
export function verrouiller(): void {
  if (!etat) return;
  poserCle(null);
  refleter();
  void relireListe();
}

let veille: (() => void) | undefined;
/** Reverrouillage : onglet caché plus de REVERROU_MS (minuterie, et vérifié au retour : les minuteries dorment en arrière-plan). */
function veiller(): void {
  if (veille || typeof document === "undefined") return;
  let cacheLe = 0;
  let t: ReturnType<typeof setTimeout> | undefined;
  const f = () => {
    if (document.visibilityState === "hidden") {
      cacheLe = deps.maintenant();
      t = setTimeout(verrouiller, REVERROU_MS);
    } else {
      if (t) clearTimeout(t);
      t = undefined;
      if (cacheLe && deps.maintenant() - cacheLe >= REVERROU_MS) verrouiller();
      cacheLe = 0;
    }
  };
  document.addEventListener("visibilitychange", f);
  veille = () => {
    document.removeEventListener("visibilitychange", f);
    if (t) clearTimeout(t);
    veille = undefined;
  };
}
