// Nom d'appareil d'une session (conception compte §8.5) : calculé sur l'appareil à partir du seul
// navigateur et de la famille du système (« Chrome · Windows », campagne d'essais du 6 décembre,
// COMPTE-10 : deux ordinateurs s'appelaient tous deux « Chrome · ordinateur »), sinon de la sorte
// d'appareil (« Firefox · ordinateur »), jamais aucune version ; chiffré par K_etiquette avant
// d'être envoyé (64 octets fixes : le serveur n'en apprend
// pas la longueur) :
//   nonce (12) ‖ AES-256-GCM(K_etiquette, nonce, clair (36), AD = « SHH-CETQ2 » ‖ h ‖ SHA-256(lien)),
//   lien = 0x01 ‖ cred_id (nom d'une passkey) ou 0x02 ‖ sid (nom d'une session, 16 octets),
//   clair = longueur (1) ‖ nom en UTF-8 (35 octets au plus, coupé sur un caractère) ‖ zéros.
// Le lien (audit du 29 novembre) : un serveur ne peut pas échanger les noms entre passkeys ou
// entre sessions d'un même compte (le nom d'un appareil réel sur sa propre session). Vecteurs
// communs : engine/vectors/etiquette-v2.json (D42-20).
import { concat, utf8 } from "../engine/pure";

type Bytes = Uint8Array<ArrayBuffer>;
export const ETIQUETTE_LEN = 64;
const CLAIR = ETIQUETTE_LEN - 12 - 16;
const NOM_MAX = CLAIR - 1;
/** Lien d'un nom : la passkey (cred_id) ou la session (sid) qu'il désigne. */
export const lienPasskey = (credId: Uint8Array): Bytes => concat(new Uint8Array([1]), credId);
export const lienSession = (sid: Uint8Array): Bytes => concat(new Uint8Array([2]), sid);
async function ad(h: Uint8Array, lien: Uint8Array): Promise<Bytes> {
  return concat(utf8("SHH-CETQ2"), h, new Uint8Array(await crypto.subtle.digest("SHA-256", lien as Bytes)));
}

export function nomAppareil(ua: string): string {
  const nav = /Edg(A|iOS)?\//.test(ua) ? "Edge" : /Firefox\/|FxiOS\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navigateur";
  const systeme = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /CrOS/.test(ua) ? "ChromeOS" : /Windows/.test(ua) ? "Windows" : /Macintosh|Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  const sorte = /Tablet/.test(ua) ? "tablette" : /Mobile/.test(ua) ? "téléphone" : "ordinateur";
  return `${nav} · ${systeme ?? sorte}`;
}

/**
 * Nom d'appareil ou de passkey sans caractères de contrôle ni d'inversion de sens (campagne
 * d'essais du 6 décembre, COMPTE-9 : un U+202E retournait l'affichage du nom), espaces au bord
 * retirées. Appliqué avant le scellement et à la lecture (noms déjà gardés).
 */
export function nettoyerNom(nom: string): string {
  return nom.replace(/[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, "").trim();
}

function tronquer(nom: string): Bytes {
  let out = new Uint8Array(0);
  for (const ch of nom) {
    const next = concat(out, utf8(ch));
    if (next.length > NOM_MAX) break;
    out = next;
  }
  return out;
}

/** `iv` : tests (vecteurs communs) seulement ; tiré au hasard sinon. */
export async function scellerEtiquette(cle: CryptoKey, h: Uint8Array, lien: Uint8Array, nom: string, iv: Bytes = crypto.getRandomValues(new Uint8Array(12))): Promise<Bytes> {
  const n = tronquer(nettoyerNom(nom));
  const clair = new Uint8Array(CLAIR);
  clair[0] = n.length;
  clair.set(n, 1);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: await ad(h, lien) }, cle, clair));
  return concat(iv, ct);
}

/** Nom d'appareil, ou null si l'étiquette ne s'ouvre pas. */
export async function ouvrirEtiquette(cle: CryptoKey, h: Uint8Array, lien: Uint8Array, e: Uint8Array): Promise<string | null> {
  if (e.length !== ETIQUETTE_LEN) return null;
  try {
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: e.slice(0, 12), additionalData: await ad(h, lien) }, cle, e.slice(12)));
    const n = pt[0]!;
    if (n > NOM_MAX || !pt.subarray(1 + n).every((x) => x === 0)) return null;
    return nettoyerNom(new TextDecoder("utf-8", { fatal: true }).decode(pt.subarray(1, 1 + n)));
  } catch {
    return null;
  }
}

// --- Téléphone ou ordinateur (décision du 25 novembre, conception du compte §19) -----------------

/** Ce que lit estMobile (injecté par les tests ; par défaut, le navigateur). */
export type Ecran = { matchMedia?: (q: string) => { matches: boolean }; userAgentData?: { mobile?: unknown } | undefined };

const ecranDuNavigateur = (): Ecran => {
  const g = globalThis as { matchMedia?: (q: string) => MediaQueryList; navigator?: { userAgentData?: { mobile?: unknown } } };
  return { matchMedia: typeof g.matchMedia === "function" ? (q) => g.matchMedia!(q) : undefined, userAgentData: g.navigator?.userAgentData };
};

/**
 * Vrai sur un téléphone ou une tablette : passkey de l'appareil (Face ID, empreinte). Faux sur un
 * ordinateur : la passkey est d'abord proposée sur le téléphone (QR du navigateur). Sans reniflage
 * de l'agent : `navigator.userAgentData.mobile` s'il vaut true (Chromium), sinon pointeur
 * principal grossier (doigt), ce qui couvre Safari iOS et les tablettes. Dans le doute :
 * ordinateur (le lien « cet ordinateur » reste offert, et la feuille du navigateur garde ses choix).
 */
export function estMobile(e: Ecran = ecranDuNavigateur()): boolean {
  if (e.userAgentData?.mobile === true) return true;
  try {
    return typeof e.matchMedia === "function" && e.matchMedia("(pointer: coarse)").matches === true;
  } catch {
    return false;
  }
}
