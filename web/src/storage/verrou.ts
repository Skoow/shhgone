// Verrou des listes (D42-70, étendu à « Reçus » par D42-79) : verrou facultatif de « Salons »,
// propre à l'appareil, désactivé par défaut ; au choix, le même verrou (même code, même Face ID,
// mêmes délais) masque aussi la liste « Reçus » de « Partages » (`recus`, désactivé par défaut).
// Demande du propriétaire : quelqu'un qui prend le téléphone ne doit pas pouvoir rentrer dans les
// salons où l'on est déjà entré (retour d'un clic, D42-69). Ce n'est pas qu'un masque d'écran :
// - K_L (« clé de la liste », 32 octets aléatoires de WebCrypto) scelle le retour et le nom de
//   chaque salon de la liste (AES-256-GCM de WebCrypto, nonce aléatoire, AD « shhdrop/v3/salons/
//   verrou/entree »), PAR-DESSUS le chiffrement de la base (clé non extractible, partages.ts) ;
// - K_L est enveloppée (AES-256-GCM, AD « shhdrop/v3/salons/verrou/cle ») par la clé du code :
//   HKDF(Argon2id(code à 6 chiffres (D42-105 ; 4 pour les codes posés avant), sel aléatoire de 16 octets, 64 Mio, 3 passes),
//   « shhdrop/v3/salons/verrou/code ») (moteur Rust, RustCrypto : engine/index.ts cleVerrouCode) ;
// - au choix, sur téléphone, une seconde enveloppe par une passkey PUREMENT LOCALE (Face ID,
//   empreinte) : sortie PRF → HKDF « shhdrop/v3/salons/verrou/prf » (moteur) ; rien n'est envoyé
//   au serveur, la sortie PRF ne quitte pas l'appareil (verrou.svelte.ts, account/navigateur.ts).
// - Essais : 5 libres, puis une attente croissante (30 s, 1 min, 5 min, 15 min, puis 1 h à chaque
//   essai) ; l'échec est compté AVANT le calcul (fermer l'onglet pendant l'essai ne l'efface pas).
// Honnêtement : le code protège de quelqu'un qui prend le téléphone déverrouillé ; pas de
// quelqu'un qui copie les données du navigateur et a du temps : la limite d'essais ne vaut que
// dans le site, et chaque essai hors du site ne coûte qu'un calcul d'Argon2id (64 Mio, 3 passes :
// une fraction de seconde par cœur en code natif). 4 chiffres : 10 000 codes, minutes à heures ;
// 6 chiffres (D42-105, décision du propriétaire du 5 décembre) : 1 million de codes, de quelques
// heures à quelques jours selon la machine. Pour une vraie protection : verrouiller l'appareil.
// D42-105 : tout nouveau code compte 6 chiffres (`chiffres: 6`). Un état sans `chiffres` est un
// code à 4 chiffres d'avant : il s'ouvre toujours (l'interdire rendrait illisibles les salons
// scellés par K_L sans rien protéger de plus) et Paramètres propose de passer à 6 chiffres
// (changerCode : même K_L, nouveau sel, nouvelle enveloppe ; la Face ID reste valable).
// « Reçus » (D42-79) : masqués à l'écran tant que le verrou n'est pas ouvert (liste et « Rouvrir »
// jamais affichés) ; leurs liens ne sont PAS scellés par K_L (ils restent sous la clé de la base,
// dans le coffre du compte et dans l'historique du navigateur) : un masque contre quelqu'un qui
// prend l'appareil déverrouillé, pas contre une lecture des données du navigateur.
// D42-88 (décision du propriétaire, 3 décembre) : le verrou se règle seulement dans Paramètres ;
// il protège, au choix, trois pages (`pages`) : Paramètres, Salons (retours et noms scellés par
// K_L, comme avant) et Partages (masque à l'écran de toute la page, envoyés et reçus, comme
// « Reçus » de D42-79). Migration douce : un état sans `pages` (D42-70, D42-79) se lit
// { parametres: non, salons: oui, partages: `recus` } ; il est réécrit avec `pages` au prochain
// changement.
// Format local à l'appareil (comme la preuve de membre) : aucun échange avec le serveur ni les apps.
// Les noms (« salons » dans les données associées, REGLAGE_VERROU) restent ceux de D42-70 : les
// verrous déjà mis s'ouvrent sans migration.
import type { Scelle } from "./partages";

/** Nombre de chiffres d'un nouveau code (D42-105). */
export const CHIFFRES = 6;
/** Codes posés avant D42-105 (encore acceptés, jusqu'à ce qu'un nouveau code soit choisi). */
export const CHIFFRES_ANCIENS = 4;
export type Chiffres = typeof CHIFFRES | typeof CHIFFRES_ANCIENS;
/** Code bien formé : exactement `n` chiffres ASCII. */
export const codeValide = (code: string, n: Chiffres = CHIFFRES): boolean => (n === CHIFFRES ? /^[0-9]{6}$/ : /^[0-9]{4}$/).test(code);
export const ESSAIS_LIBRES = 5;
/** Attentes après le 5e, 6e, 7e, 8e échec, puis à chaque échec suivant. */
export const ATTENTES_MS = [30_000, 60_000, 300_000, 900_000, 3_600_000] as const;
/** Onglet caché plus longtemps que cela : la liste se reverrouille. */
export const REVERROU_MS = 5 * 60_000;
/**
 * Reverrouillage après une heure sans activité (pointeur, clavier, défilement), même onglet
 * visible, sauf pendant un envoi ou un appel (décision du propriétaire du 6 décembre, campagne
 * d'essais, n° 11 ; TRANS-6).
 */
export const INACTIVITE_MS = 60 * 60_000;

const AD_CLE = "shhdrop/v3/salons/verrou/cle";
const AD_BIO = "shhdrop/v3/salons/verrou/cle-prf";
const AD_ENTREE = "shhdrop/v3/salons/verrou/entree";

export type Enveloppe = { iv: string; ct: string };
/** Pages que le verrou protège (D42-88). */
export type PageVerrou = "parametres" | "salons" | "partages";
export type PagesVerrou = Record<PageVerrou, boolean>;
export const PAGES_VERROU: readonly PageVerrou[] = ["parametres", "salons", "partages"];
/** Activation : les trois pages protégées (chacune se retire ensuite dans Paramètres). */
export const PAGES_PAR_DEFAUT: PagesVerrou = { parametres: true, salons: true, partages: true };
/** Gardé dans la base de « Mes partages » (réglage « verrou ») ; aucun secret en clair. */
export type EtatVerrou = {
  v: 1;
  sel: string;
  code: Enveloppe;
  echecs: number;
  attenteJusqua: number;
  /** Longueur du code (D42-105) : 6 ; absent dans les états d'avant (lu comme 4). */
  chiffres: Chiffres;
  /** Passkey locale (Face ID, empreinte) : identifiant, sel PRF (aléatoire, public), enveloppe de K_L. */
  bio?: { id: string; sel: string; enveloppe: Enveloppe };
  /** Pages protégées (D42-88) ; toujours présent une fois relu (lireEtat migre les états d'avant). */
  pages: PagesVerrou;
};

/** Le verrou protège la page `p` (état relu). */
export const protege = (e: EtatVerrou | null, p: PageVerrou): boolean => e !== null && e.pages[p];

/** Dérivations du moteur (engine/index.ts), remplaçables en test. */
export type Derivations = {
  code(code: string, sel: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
  prf(sortie: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
};

const b64u = (b: Uint8Array): string => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
function unb64u(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("base64");
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
const enc = (s: string) => new TextEncoder().encode(s);
const alea = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** K_L neuve (32 octets aléatoires) : tirée avant une cérémonie de passkey, puis donnée à creerVerrou. */
export const nouvelleCleListe = (): Uint8Array<ArrayBuffer> => alea(32);

/** Attente imposée après `echecs` échecs consécutifs. */
export function attenteApres(echecs: number): number {
  if (echecs < ESSAIS_LIBRES) return 0;
  return ATTENTES_MS[Math.min(echecs - ESSAIS_LIBRES, ATTENTES_MS.length - 1)]!;
}

/** Clé AES-GCM non extractible ; les octets sont effacés. */
async function cleAes(brut: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey("raw", brut, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    brut.fill(0);
  }
}
async function envelopper(kek: Uint8Array<ArrayBuffer>, clair: Uint8Array<ArrayBuffer>, ad: string): Promise<Enveloppe> {
  const k = await cleAes(kek);
  const iv = alea(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc(ad) }, k, clair));
  return { iv: b64u(iv), ct: b64u(ct) };
}
async function desenvelopper(kek: Uint8Array<ArrayBuffer>, e: Enveloppe, ad: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const k = await cleAes(kek);
  try {
    const r = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(e.iv), additionalData: enc(ad) }, k, unb64u(e.ct)));
    return r.length === 32 ? r : null;
  } catch {
    return null;
  }
}

const enveloppe = (x: unknown): x is Enveloppe => typeof x === "object" && x !== null && typeof (x as Enveloppe).iv === "string" && typeof (x as Enveloppe).ct === "string";
/** État relu (validé), ou null s'il est absent ou mal formé. */
export function lireEtat(x: unknown): EtatVerrou | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  if (o.v !== 1 || typeof o.sel !== "string" || !enveloppe(o.code)) return null;
  if (!Number.isSafeInteger(o.echecs) || (o.echecs as number) < 0 || !Number.isSafeInteger(o.attenteJusqua) || (o.attenteJusqua as number) < 0) return null;
  const b = o.bio as Record<string, unknown> | undefined;
  const bio = b && typeof b.id === "string" && typeof b.sel === "string" && enveloppe(b.enveloppe) ? { id: b.id, sel: b.sel, enveloppe: b.enveloppe } : undefined;
  const p = o.pages as Record<string, unknown> | undefined;
  // État d'avant D42-88 (sans `pages`) : le verrou de « Salons », et « Reçus » si mis (D42-79).
  // `pages` mal formé : tout protégé (jamais moins que ce qui a pu être demandé).
  const pages: PagesVerrou =
    p === undefined
      ? { parametres: false, salons: true, partages: o.recus === true }
      : typeof p === "object" && p !== null && PAGES_VERROU.every((k) => typeof p[k] === "boolean")
        ? { parametres: p.parametres as boolean, salons: p.salons as boolean, partages: p.partages as boolean }
        : { ...PAGES_PAR_DEFAUT };
  // D42-105 : sans `chiffres`, code à 4 chiffres d'avant ; toute autre valeur que 6 aussi (ne
  // change que la longueur acceptée à la saisie, la clé reste celle du code).
  const chiffres: Chiffres = o.chiffres === CHIFFRES ? CHIFFRES : CHIFFRES_ANCIENS;
  return { v: 1, sel: o.sel, code: o.code, echecs: o.echecs as number, attenteJusqua: o.attenteJusqua as number, chiffres, ...(bio ? { bio } : {}), pages };
}

/**
 * Activation : K_L tirée au hasard, enveloppée par la clé du code. Rend l'état à garder, K_L en
 * clé WebCrypto (non extractible) et une copie brute de K_L pour une enveloppe par passkey, que
 * l'appelant efface.
 */
export async function creerVerrou(code: string, d: Derivations, klDonnee?: Uint8Array<ArrayBuffer>): Promise<{ etat: EtatVerrou; cle: CryptoKey; brut: Uint8Array<ArrayBuffer> }> {
  if (!codeValide(code)) throw new Error("code_invalide");
  const sel = alea(16);
  const kl = klDonnee && klDonnee.length === 32 ? klDonnee.slice() : alea(32);
  const env = await envelopper(await d.code(code, sel), kl, AD_CLE);
  return { etat: { v: 1, sel: b64u(sel), code: env, echecs: 0, attenteJusqua: 0, chiffres: CHIFFRES, pages: { ...PAGES_PAR_DEFAUT } }, cle: await cleAes(kl.slice()), brut: kl };
}

/**
 * Nouveau code (D42-105 : passage d'un code à 4 chiffres à 6, ou simple changement) : la même
 * K_L (copie brute rendue par essayerCode avec l'ancien code, que l'appelant efface) enveloppée
 * par un nouveau sel et le nouveau code à 6 chiffres. La Face ID et les pages restent.
 */
export async function changerCodeEtat(etat: EtatVerrou, brutKl: Uint8Array<ArrayBuffer>, nouveau: string, d: Derivations): Promise<EtatVerrou> {
  if (!codeValide(nouveau)) throw new Error("code_invalide");
  if (brutKl.length !== 32) throw new Error("cle_invalide");
  const sel = alea(16);
  const env = await envelopper(await d.code(nouveau, sel), brutKl, AD_CLE);
  return { ...etat, sel: b64u(sel), code: env, echecs: 0, attenteJusqua: 0, chiffres: CHIFFRES };
}

export type Essai = { ok: true; cle: CryptoKey; brut?: Uint8Array<ArrayBuffer>; etat: EtatVerrou } | { ok: false; raison: "attente" | "mauvais" | "stockage"; etat: EtatVerrou };

/**
 * Essai d'un code. L'échec est écrit AVANT le calcul (`ecrire`), puis effacé si le code est bon.
 * `brut` : copie de K_L rendue (passkey à ajouter), sinon effacée.
 */
export async function essayerCode(etat: EtatVerrou, code: string, now: number, d: Derivations, ecrire: (e: EtatVerrou) => Promise<boolean>, garderBrut = false): Promise<Essai> {
  if (now < etat.attenteJusqua) return { ok: false, raison: "attente", etat };
  const echecs = etat.echecs + 1;
  const pessimiste: EtatVerrou = { ...etat, echecs, attenteJusqua: now + attenteApres(echecs) };
  if (!(await ecrire(pessimiste))) return { ok: false, raison: "stockage", etat };
  if (!codeValide(code, etat.chiffres)) return { ok: false, raison: "mauvais", etat: pessimiste };
  const kl = await desenvelopper(await d.code(code, unb64u(etat.sel)), etat.code, AD_CLE);
  if (!kl) return { ok: false, raison: "mauvais", etat: pessimiste };
  const remis: EtatVerrou = { ...etat, echecs: 0, attenteJusqua: 0 };
  await ecrire(remis);
  const brut = garderBrut ? kl.slice() : undefined;
  return { ok: true, cle: await cleAes(kl), brut, etat: remis };
}

/** Seconde enveloppe de K_L par la sortie PRF d'une passkey locale (32 octets). */
export async function ajouterBio(etat: EtatVerrou, brutKl: Uint8Array<ArrayBuffer>, credId: Uint8Array, selPrf: Uint8Array, sortiePrf: Uint8Array, d: Derivations): Promise<EtatVerrou> {
  if (sortiePrf.length !== 32) throw new Error("prf_invalide");
  const env = await envelopper(await d.prf(sortiePrf), brutKl, AD_BIO);
  return { ...etat, bio: { id: b64u(credId), sel: b64u(selPrf), enveloppe: env } };
}

/** Ouverture par la passkey locale ; null si la sortie PRF ne l'ouvre pas. */
export async function ouvrirParBio(etat: EtatVerrou, sortiePrf: Uint8Array, d: Derivations): Promise<CryptoKey | null> {
  if (!etat.bio || sortiePrf.length !== 32) return null;
  const kl = await desenvelopper(await d.prf(sortiePrf), etat.bio.enveloppe, AD_BIO);
  return kl ? cleAes(kl) : null;
}

export const identifiantBio = (etat: EtatVerrou): Uint8Array<ArrayBuffer> | null => (etat.bio ? unb64u(etat.bio.id) : null);
export const selBio = (etat: EtatVerrou): Uint8Array<ArrayBuffer> | null => (etat.bio ? unb64u(etat.bio.sel) : null);

/** Scelle le retour et le nom d'un salon par K_L. */
export async function scellerEntree(cle: CryptoKey, clair: Uint8Array): Promise<Scelle> {
  const iv = alea(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc(AD_ENTREE) }, cle, clair as Uint8Array<ArrayBuffer>));
  return { iv: b64u(iv), ct: b64u(ct) };
}
export async function ouvrirEntree(cle: CryptoKey, s: Scelle): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(s.iv), additionalData: enc(AD_ENTREE) }, cle, unb64u(s.ct)));
  } catch {
    return null;
  }
}
