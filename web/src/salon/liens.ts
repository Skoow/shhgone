// Liens du salon : invitation « https://…/salon#c<K_lien> » et gestion
// « https://…/salon#s<S_gestion> », 43 caractères base64url (32 octets). Le « # » n'est jamais
// envoyé au serveur ; la page le lit une fois puis le retire de la barre (spec §5.3).
import { b64u, unb64u, utf8 } from "../engine/pure";
import { cleOnglet } from "./preuve";

export const SALON_PATH = "/room";
const FRAG = /^#([cs])([A-Za-z0-9_-]{43})$/;

/** Fragment d'un lien du salon : sorte (c invitation, s gestion) et secret, ou null. */
export function lireFragment(hash: string): { sorte: "c" | "s"; cle: Uint8Array<ArrayBuffer> } | null {
  const m = FRAG.exec(hash);
  if (!m) return null;
  let cle: Uint8Array<ArrayBuffer>;
  try {
    cle = unb64u(m[2]!);
  } catch {
    return null;
  }
  return cle.length === 32 ? { sorte: m[1] as "c" | "s", cle } : null;
}

/**
 * Lien du salon remis en mémoire par une autre page du site (Partages, « Reprendre la main ») :
 * jamais écrit dans l'adresse, donc jamais dans l'historique du navigateur ni sa
 * synchronisation (audit du 5 décembre). Lu une seule fois par la page « /room ».
 */
let confie: string | null = null;

/** Confie le fragment « #c… » ou « #s… » (forme vérifiée) avant navigate(SALON_PATH). */
export function confierFragment(hash: string): void {
  confie = FRAG.test(hash) ? hash : null;
}

/** Fragment confié, ou null ; effacé à la lecture. */
export function reprendreFragment(): string | null {
  const h = confie;
  confie = null;
  return h;
}

/**
 * Lien d'invitation de l'onglet (décision du propriétaire du 6 décembre, campagne d'essais, n° 4 ;
 * CONV-1, SALON-ACCES-3, ROBUSTESSE-17) : gardé dans la mémoire de l'onglet (sessionStorage),
 * jamais dans l'adresse, pour qu'un rechargement de la page (ou un onglet rechargé par le
 * téléphone) ramène au salon sans retrouver le lien. Chiffré (16 décembre) : AES-256-GCM sous la
 * clé non extractible de la base du salon (preuve.ts, cleOnglet), jamais en clair sur le disque.
 * Seulement le lien par lequel on est entré (« #c… », pas le lien de gestion ni le mot de passe) ;
 * effacé à la sortie du salon (page quittée, « Quitter », fin du salon, exclusion). Stockage absent
 * ou refusé : rien n'est gardé, la page reste utilisable.
 */
const CLE_ONGLET = "shhdrop-salon-lien";
const AD_ONGLET = /* @__PURE__ */ utf8("shhdrop/v2/salon/lien-onglet");
const GARDE = /^([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]+)$/;
/** Change à chaque garde et à chaque oubli : une garde dépassée par un oubli n'écrit rien. */
let tour = 0;

/** Garde le fragment « #c… » (forme vérifiée) pour cet onglet, chiffré. */
export async function garderPourOnglet(hash: string): Promise<void> {
  if (!/^#c/.test(hash) || !FRAG.test(hash)) return;
  const n = ++tour;
  try {
    const cle = await cleOnglet(true);
    if (!cle) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AD_ONGLET }, cle, utf8(hash)));
    if (n === tour) sessionStorage.setItem(CLE_ONGLET, b64u(iv) + "." + b64u(ct));
  } catch {
    /* stockage refusé : rien n'est gardé */
  }
}

/** Fragment gardé pour cet onglet (déchiffré, forme vérifiée), ou null. */
export async function lienDeLOnglet(): Promise<string | null> {
  try {
    const m = GARDE.exec(sessionStorage.getItem(CLE_ONGLET) ?? "");
    const cle = m && (await cleOnglet(false));
    if (!cle) return null;
    const h = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(m[1]!), additionalData: AD_ONGLET }, cle, unb64u(m[2]!)));
    return /^#c/.test(h) && FRAG.test(h) ? h : null;
  } catch {
    return null;
  }
}

/** Efface le lien gardé pour cet onglet. */
export function oublierLienOnglet(): void {
  tour++;
  try {
    sessionStorage.removeItem(CLE_ONGLET);
  } catch {
    /* rien à effacer */
  }
}

/** Fragment de gestion n'importe où dans un texte (43 caractères exactement, bornés). */
const GESTION_DANS = /#s([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/;

/**
 * Exigence C-3 32 : secret du premier lien de gestion (« …#s<43> ») contenu dans un texte tapé ou
 * collé dans la conversation, ou null. Un tel texte n'est jamais envoyé : il sert seulement à
 * retrouver les droits du créateur, sur l'appareil.
 */
export function lienGestionDans(texte: string): Uint8Array<ArrayBuffer> | null {
  const m = GESTION_DANS.exec(texte);
  if (!m) return null;
  const f = lireFragment("#s" + m[1]);
  return f?.sorte === "s" ? f.cle : null;
}

/** Lien complet (origine, base de l'application) : invitation ou gestion. */
export function lienSalon(origin: string, sorte: "c" | "s", cle: Uint8Array, base = "/"): string {
  if (cle.length !== 32) throw new Error("argument_invalide");
  return origin + base.replace(/\/$/, "") + SALON_PATH + "#" + sorte + b64u(cle as Uint8Array<ArrayBuffer>);
}
