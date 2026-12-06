// Clé de la liste de « Salons » (décision du propriétaire du 6 décembre : code d'accès retiré,
// confirmation par passkey sur Salons ; remplace D42-70, D42-79, D42-88, D42-91, D42-105).
// Avec un compte sur l'appareil, le retour d'un clic et le nom de chaque salon de la liste locale
// sont TOUJOURS scellés par K_L (32 octets aléatoires de WebCrypto ; AES-256-GCM de WebCrypto,
// nonce aléatoire, AD « shhdrop/v3/salons/liste/entree »), par-dessus le chiffrement de la base
// (clé non extractible, partages.ts). K_L ne s'obtient qu'avec une passkey du compte :
// - passkey avec PRF : sortie PRF évaluée avec un sel propre à cet usage (`sel`, 32 octets
//   aléatoires de l'appareil, public) → HKDF « shhdrop/v3/salons/liste/prf » (moteur, RustCrypto :
//   engine/index.ts cleListeSalonsPrf) → enveloppe AES-256-GCM de K_L (AD « shhdrop/v3/salons/
//   liste/cle »), gardée ici avec l'identifiant de la passkey qui l'a posée ;
// - passkey sans PRF (ou autre passkey que celle de l'enveloppe) : l'assertion est vérifiée par le
//   serveur (route de réauthentification existante) ; une K_L NEUVE est tirée, tenue en mémoire
//   (et enveloppée si la passkey a rendu une sortie PRF) ; les entrées scellées par
//   l'ancienne K_L sont refaites depuis le coffre privé du compte (salon/confirmation.svelte.ts).
// - dans les deux cas, K_L est aussi gardée 60 min (décision du propriétaire du 6 décembre,
//   « Garder 60 min ») dans la base du compte, chiffrée par sa clé non extractible, avec l'heure de
//   la dernière activité en heure du serveur (account/liste-gardee.ts) : un rechargement ou un
//   autre onglet la rouvrent sans passkey tant qu'une activité a eu lieu depuis moins de 60 min.
// La sortie PRF ne quitte jamais l'appareil et n'est gardée nulle part (effacée après la dérivation).
// Format local à l'appareil (comme la preuve de membre) : aucun échange avec le serveur ni les apps.
// Honnêtement : le coffre privé du compte garde aussi ces retours, sous la clé du compte, qui reste sur
// l'appareil tant que la session est gardée (D42-65) ; la confirmation protège de quelqu'un qui
// utilise l'appareil déverrouillé par l'interface, pas de quelqu'un qui copie les données du
// navigateur et sait lire le coffre. Depuis « Garder 60 min », quelqu'un qui prend l'appareil
// déverrouillé dans les 60 min qui suivent la dernière activité voit aussi la liste sans passkey.
// La vraie protection reste le verrouillage de l'appareil.
import type { Scelle } from "./partages";

/** Réglage de la base de « Partages » qui garde l'état de la clé (sel, enveloppe PRF). */
export const REGLAGE_CLE_SALONS = "salons-cle";
/** Ancien code d'accès (D42-70 à D42-105) : effacé à la première lecture (migration). */
export const REGLAGE_ANCIEN_VERROU = "verrou";

const AD_CLE = "shhdrop/v3/salons/liste/cle";
const AD_ENTREE = "shhdrop/v3/salons/liste/entree";

export type Enveloppe = { iv: string; ct: string };
/** Gardé dans la base de « Partages » ; aucun secret en clair. */
export type EtatCle = {
  v: 2;
  /** Sel PRF propre à cet usage (32 octets, base64url) ; public. */
  sel: string;
  /** Enveloppe de K_L par la sortie PRF de la passkey `id` ; absente sans PRF. */
  prf?: { id: string; enveloppe: Enveloppe };
};

/** Dérivation du moteur (engine/index.ts cleListeSalonsPrf), remplaçable en test. */
export type DerivationPrf = (sortie: Uint8Array) => Promise<Uint8Array<ArrayBuffer>>;

export const b64u = (b: Uint8Array): string => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export function unb64u(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("base64");
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
const enc = (s: string) => new TextEncoder().encode(s);
const alea = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** État neuf : un sel tiré ici, aucune enveloppe. */
export const nouvelEtat = (): EtatCle => ({ v: 2, sel: b64u(alea(32)) });

const enveloppe = (x: unknown): x is Enveloppe => typeof x === "object" && x !== null && typeof (x as Enveloppe).iv === "string" && typeof (x as Enveloppe).ct === "string";
const B64U = /^[A-Za-z0-9_-]+$/;
/** État relu (validé), ou null s'il est absent ou mal formé (un ancien état du code d'accès aussi). */
export function lireEtatCle(x: unknown): EtatCle | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  if (o.v !== 2 || typeof o.sel !== "string" || o.sel.length !== 43 || !B64U.test(o.sel)) return null;
  const p = o.prf as Record<string, unknown> | undefined;
  const prf = p && typeof p.id === "string" && B64U.test(p.id) && enveloppe(p.enveloppe) ? { id: p.id, enveloppe: { iv: p.enveloppe.iv, ct: p.enveloppe.ct } } : undefined;
  return { v: 2, sel: o.sel, ...(prf ? { prf } : {}) };
}

/** Clé AES-GCM non extractible ; les octets sont effacés. */
async function cleAes(brut: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey("raw", brut, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    brut.fill(0);
  }
}

/** K_L neuve : clé non extractible et copie brute (pour l'enveloppe PRF), que l'appelant efface. */
export async function nouvelleCleListe(): Promise<{ cle: CryptoKey; brut: Uint8Array<ArrayBuffer> }> {
  const brut = alea(32);
  return { cle: await cleAes(brut.slice()), brut };
}

/** Enveloppe K_L (copie brute) par la sortie PRF (32 octets) de la passkey `credId`. */
export async function envelopperPrf(etat: EtatCle, credId: Uint8Array, brutKl: Uint8Array<ArrayBuffer>, sortie: Uint8Array, d: DerivationPrf): Promise<EtatCle> {
  if (sortie.length !== 32) throw new Error("prf_invalide");
  if (brutKl.length !== 32) throw new Error("cle_invalide");
  const k = await cleAes(await d(sortie));
  const iv = alea(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc(AD_CLE) }, k, brutKl));
  return { v: 2, sel: etat.sel, prf: { id: b64u(credId), enveloppe: { iv: b64u(iv), ct: b64u(ct) } } };
}

/**
 * K_L (octets bruts, que l'appelant efface) par la sortie PRF de la passkey `credId` ; null : autre
 * passkey, ou la sortie ne l'ouvre pas.
 */
export async function ouvrirPrfBrut(etat: EtatCle, credId: Uint8Array, sortie: Uint8Array, d: DerivationPrf): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!etat.prf || etat.prf.id !== b64u(credId) || sortie.length !== 32) return null;
  const k = await cleAes(await d(sortie));
  try {
    const kl = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(etat.prf.enveloppe.iv), additionalData: enc(AD_CLE) }, k, unb64u(etat.prf.enveloppe.ct)));
    if (kl.length !== 32) {
      kl.fill(0);
      return null;
    }
    return kl;
  } catch {
    return null;
  }
}
/** K_L par la sortie PRF de la passkey `credId` ; null : autre passkey, ou la sortie ne l'ouvre pas. */
export async function ouvrirPrf(etat: EtatCle, credId: Uint8Array, sortie: Uint8Array, d: DerivationPrf): Promise<CryptoKey | null> {
  const kl = await ouvrirPrfBrut(etat, credId, sortie, d);
  return kl ? cleAes(kl) : null;
}
/** Clé non extractible depuis K_L brute (gardée 60 min, account/liste-gardee.ts) ; les octets sont effacés. */
export async function cleListeDepuisBrut(brut: Uint8Array<ArrayBuffer>): Promise<CryptoKey | null> {
  if (brut.length !== 32) {
    brut.fill(0);
    return null;
  }
  return cleAes(brut);
}

/** Scelle le retour et le nom d'un salon par K_L. */
export async function scellerEntree(cle: CryptoKey, clair: Uint8Array): Promise<Scelle> {
  const iv = alea(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc(AD_ENTREE) }, cle, clair as Uint8Array<ArrayBuffer>));
  return { iv: b64u(iv), ct: b64u(ct) };
}
/** Ouvre un scellé ; null : autre K_L (ancienne clé, ancien code d'accès) ou scellé abîmé. */
export async function ouvrirEntree(cle: CryptoKey, s: Scelle): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(s.iv), additionalData: enc(AD_ENTREE) }, cle, unb64u(s.ct)));
  } catch {
    return null;
  }
}
