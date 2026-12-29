// Preuve de membre du salon (spec §39.13.3, D41-26). EXCEPTION ÉCRITE à « aucun
// stockage navigateur » (source-rules.test.ts) : seul ce module touche la base IndexedDB
// `shhdrop-salon`. But : un invité qui recharge la page (ou ferme l'onglet) retrouve sa place,
// son pseudonyme et sa couleur en retapant le mot de passe, sans prendre une nouvelle place.
// - Clé : K_m = HKDF(Argon2id(mot de passe, sel_m, paramètres de création) ‖ K_lien,
//   « shhdrop/v2/salon/membre-local ») (moteur), importée NON EXTRACTIBLE dans WebCrypto ;
//   paquet = AES-256-GCM (WebCrypto), nonce aléatoire de 96 bits à chaque écriture, données
//   authentifiées « shhdrop/v2/salon/membre » ‖ index. Décision par défaut :
//   AES-256-GCM de WebCrypto au lieu de XChaCha20-Poly1305 de libsodium (retiré du site) ;
//   format local à l'appareil, aucun échange avec le serveur ni avec les apps.
// - Index de l'entrée : HKDF(K_lien, « shhdrop/v2/salon/membre-index »), 16 octets.
// - Contenu (JSON) : jeton de membre, siège, pseudonyme, couleur, K_maître_s COURANTE (réécrite à
//   chaque rotation), S_gestion pour le créateur, le réglage « silencieux » (v3 §14.4) et le
//   dernier seuil d'alerte de fin affiché (fermeture.ts). Jamais un message, une clé MLS ni le mot
//   de passe. `purge_apres` en clair : fin du salon arrondie à l'heure, pour effacer sans mot de
//   passe les entrées de salons finis.
// - Effacée à « Quitter », à l'exclusion, à la fin du salon et quand le serveur refuse le jeton ;
//   toute la base (réglage « silencieux » compris) part avec « Se déconnecter » et une session
//   refusée (effacerTout ; storage/appareil.ts, audit du 5 décembre). « Effacer l'historique » de
//   « Salons » efface les entrées échues et garde les autres (historique.ts, chargé au clic).
// Risque résiduel (spec §39.13.3) : une copie du stockage permet d'essayer des mots de passe hors
// ligne ; il faut aussi le lien (K_lien entre dans K_m) et le mot de passe est généré.
//
// État du salon gardé sur l'appareil (magasin `etats`, version 2 de la base ; décision du
// propriétaire du 6 décembre, campagne d'essais, n° 5) : pour qu'un membre qui revient sur le même
// appareil (rechargement, nouvel onglet, « Mes salons ») retrouve son identité MLS et les messages
// encore en vie.
// - Contenu : état MLS du membre (Salon.exporter : clés MLS et clé privée de signature), jeton,
//   siège, nonce d'arrivée, dernier rang vu, journal des messages déchiffrés encore en vie
//   (enveloppes encodées, les volatils jamais), profils signés des autres (carnet), places.
// - Clé : AES-256-GCM tirée par WebCrypto, NON EXTRACTIBLE, gardée avec l'entrée (aucun script
//   ne peut en lire les octets) ; nonce aléatoire de 96 bits à chaque écriture ; données
//   authentifiées « shhdrop/v2/salon/etat » ‖ index.
// - Index : 16 premiers octets de SHA-256(« shhdrop/v2/salon/etat-index » ‖ 0x00 ‖ jeton) : jamais
//   le jeton, ni SHA-256(jeton) que le serveur garde.
// - Effacé à la fin du salon, à l'exclusion, à « Quitter », quand le jeton change ; toute la base
//   part avec « Se déconnecter » (effacerTout) ; `purge_apres` en clair (fin du salon arrondie à
//   l'heure) pour la purge au démarrage. « Effacer l'historique » de « Salons » vide le journal
//   des messages de chaque état et garde l'état MLS (effacerHistorique ; décision du propriétaire
//   du 6 décembre).
// Clé du lien de l'onglet (salon/liens.ts ; 16 décembre) : AES-256-GCM tirée par WebCrypto, NON
// EXTRACTIBLE, une seule pour la base (entrée « onglet » du magasin `preuves`, jamais purgée) ; le
// lien d'invitation de l'onglet est gardé chiffré par elle dans la mémoire de l'onglet, jamais en clair.
//
// Risque accepté (spec salon v3 §5.2) : sur un appareil volé ou prêté DÉVERROUILLÉ, ce navigateur
// peut relire le salon (messages encore en vie, nouveaux messages) tant que le salon vit.
import { b64u, unb64u, utf8 } from "../engine/pure";
import { lireAverti, type Averti } from "./fermeture";
import type { Accuses } from "./conversation";

export const BASE = "shhdrop-salon";
const VERSION = 2;
const MAGASIN = "preuves";
export const MAGASIN_ETATS = "etats";
const AD = "shhdrop/v2/salon/membre";
const AD_ETAT = "shhdrop/v2/salon/etat";
const INDEX_ETAT = "shhdrop/v2/salon/etat-index";

/** `graineRetour` (D42-113) : graine de la clé de retour du siège (SECRET), gardée avec K_maître_s. */
export type Contenu = { jeton: string; siege: number; pseudo: string; couleur: number; kMaitre: Uint8Array; sGestion?: Uint8Array; silence?: number; appels?: boolean; averti?: Averti | null; graineRetour?: Uint8Array };
type Rec = { sel: Uint8Array; iv: Uint8Array; paquet: Uint8Array; purge_apres: number };
export type RecEtat = { cle: CryptoKey; iv: Uint8Array; paquet: Uint8Array; purge_apres: number };

/** Message déchiffré gardé pour un retour : rang, siège, époque, enveloppe encodée (moteur `encoder`). */
/**
 * Message gardé : `vuMs` = instant où cet appareil l'a vraiment affiché (null : pas encore lu). Au
 * retour, un message non lu ouvre le fil (« Nouveaux messages ») et son compte à rebours local ne
 * part qu'à son affichage (décision du propriétaire du 6 décembre, campagne d'essais, n° 5).
 * `accuses` : ceux de nos messages, qui restent « Vu » après un rechargement.
 */
export type EntreeJournal = { seq: number; siege: number; epoque: number; env: Uint8Array; vuMs?: number | null; accuses?: Accuses | null };
/** Profil signé d'un autre siège (message `carnet`), relayé aux arrivants. */
export type ProfilGarde = { siege: number; pseudo: string; couleur: number; sig: Uint8Array };
/** État du salon gardé sur l'appareil. `etat` est SECRET (état MLS) : à mettre à zéro après usage. */
export type EtatGarde = {
  etat: Uint8Array;
  jeton: string;
  siege: number;
  nonce: Uint8Array;
  dernierSeq: number;
  depart: number;
  dernierR: number;
  /** Places du salon (0 : inconnu). */
  places: number;
  journal: EntreeJournal[];
  carnet: ProfilGarde[];
  /** « Mettre en sourdine » (fin en ms, 0 : non) et dernier avertissement de fin montré. */
  silence: number;
  averti: Averti | null;
};

export function idb(): IDBFactory | null {
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

function ouvrirBase(): Promise<IDBDatabase | null> {
  const f = idb();
  if (!f) return Promise.resolve(null);
  return new Promise((ok) => {
    let r: IDBOpenDBRequest;
    try {
      r = f.open(BASE, VERSION);
    } catch {
      return ok(null);
    }
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(MAGASIN)) db.createObjectStore(MAGASIN);
      if (!db.objectStoreNames.contains(MAGASIN_ETATS)) db.createObjectStore(MAGASIN_ETATS);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(null);
    r.onblocked = () => ok(null);
  });
}

async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>, magasin: string = MAGASIN): Promise<T | undefined> {
  const db = await ouvrirBase();
  if (!db) return undefined;
  try {
    return await new Promise<T | undefined>((ok) => {
      const t = db.transaction(magasin, mode);
      const req = f(t.objectStore(magasin));
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(undefined);
    });
  } catch {
    return undefined;
  } finally {
    db.close();
  }
}

const ONGLET = "onglet";

/**
 * Clé du lien de l'onglet ; absente : créée si `creer` (deux onglets à la fois : la première
 * écrite reste), sinon null. Stockage refusé : null.
 */
export async function cleOnglet(creer: boolean): Promise<CryptoKey | null> {
  const neuve = creer ? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]) : null;
  const db = await ouvrirBase();
  if (!db) return null;
  try {
    return await new Promise<CryptoKey | null>((ok) => {
      const s = db.transaction(MAGASIN, neuve ? "readwrite" : "readonly").objectStore(MAGASIN);
      const r = s.get(ONGLET);
      r.onerror = () => ok(null);
      r.onsuccess = () => {
        const lue = (r.result as { cle?: unknown } | undefined)?.cle;
        if (lue instanceof CryptoKey) return ok(lue);
        if (!neuve) return ok(null);
        const w = s.put({ cle: neuve, purge_apres: Number.MAX_SAFE_INTEGER }, ONGLET);
        w.onsuccess = () => ok(neuve);
        w.onerror = () => ok(null);
      };
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/** Clé WebCrypto de K_m (non extractible) ; les octets sont effacés. */
export async function importerCle(km: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey("raw", km, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    km.fill(0);
  }
}

const ad = (index: Uint8Array, domaine = AD) => {
  const a = utf8(domaine);
  const out = new Uint8Array(a.length + index.length);
  out.set(a);
  out.set(index, a.length);
  return out;
};

/** Écrit (ou réécrit) la preuve ; échec silencieux si le stockage est refusé (rien ne casse). */
export async function ecrire(index: Uint8Array, cle: CryptoKey, sel: Uint8Array, c: Contenu, finMs: number): Promise<void> {
  const clair = utf8(JSON.stringify({ v: 1, jeton: c.jeton, siege: c.siege, pseudo: c.pseudo, couleur: c.couleur, kMaitre: b64u(c.kMaitre as Uint8Array<ArrayBuffer>), ...(c.sGestion ? { sGestion: b64u(c.sGestion as Uint8Array<ArrayBuffer>) } : {}), ...(c.graineRetour ? { graineRetour: b64u(c.graineRetour as Uint8Array<ArrayBuffer>) } : {}), ...(c.silence ? { silence: c.silence } : {}), ...(c.appels ? { appels: true } : {}), ...(c.averti ? { averti: c.averti } : {}) }));
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const paquet = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad(index) }, cle, clair));
    const rec: Rec = { sel: sel.slice(), iv, paquet, purge_apres: Math.ceil(finMs / 3_600_000) * 3_600_000 };
    await tx("readwrite", (s) => s.put(rec, b64u(index as Uint8Array<ArrayBuffer>)));
  } finally {
    clair.fill(0);
  }
}

/** Sel de l'entrée de cet index (pour refaire K_m avec le mot de passe), ou null. */
export async function lireSel(index: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const rec = (await tx("readonly", (s) => s.get(b64u(index as Uint8Array<ArrayBuffer>)))) as Rec | undefined;
  if (!rec || !(rec.sel instanceof Uint8Array) || rec.sel.length !== 16) return null;
  if (rec.purge_apres < Date.now()) {
    await effacer(index);
    return null;
  }
  return new Uint8Array(rec.sel);
}

/** Ouvre la preuve ; null si elle est absente, illisible (mauvais mot de passe) ou mal formée. */
export async function ouvrir(index: Uint8Array, cle: CryptoKey): Promise<Contenu | null> {
  const rec = (await tx("readonly", (s) => s.get(b64u(index as Uint8Array<ArrayBuffer>)))) as Rec | undefined;
  if (!rec) return null;
  let clair: Uint8Array<ArrayBuffer>;
  try {
    clair = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(rec.iv), additionalData: ad(index) }, cle, new Uint8Array(rec.paquet)));
  } catch {
    return null;
  }
  try {
    const o = JSON.parse(new TextDecoder().decode(clair)) as Record<string, unknown>;
    if (o.v !== 1 || typeof o.jeton !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(o.jeton) || !Number.isInteger(o.siege) || typeof o.pseudo !== "string" || !Number.isInteger(o.couleur) || typeof o.kMaitre !== "string") return null;
    const kMaitre = unb64u(o.kMaitre);
    const sGestion = typeof o.sGestion === "string" ? unb64u(o.sGestion) : undefined;
    if (kMaitre.length !== 32 || (sGestion && sGestion.length !== 32)) return null;
    const g = typeof o.graineRetour === "string" ? unb64u(o.graineRetour) : undefined;
    const graineRetour = g?.length === 32 ? g : undefined;
    const silence = Number.isSafeInteger(o.silence) && (o.silence as number) >= -1 ? (o.silence as number) : 0;
    return { jeton: o.jeton, siege: o.siege as number, pseudo: o.pseudo, couleur: o.couleur as number, kMaitre, sGestion, silence, appels: o.appels === true, averti: lireAverti(o.averti), ...(graineRetour ? { graineRetour } : {}) };
  } catch {
    return null;
  } finally {
    clair.fill(0);
  }
}

/** Au démarrage (main.ts) : retire les entrées échues (`purge_apres` passé) de tous les salons,
 *  sans mot de passe ni clé, même si l'on ne rouvre jamais ces salons. Une base absente n'est pas
 *  créée (montée de version annulée : une simple visite n'écrit rien) ; aucune erreur ne remonte. */
export function purgerEchues(maintenant: number = Date.now()): Promise<void> {
  const f = idb();
  if (!f) return Promise.resolve();
  return new Promise((ok) => {
    let r: IDBOpenDBRequest;
    try {
      // Sans version : la base telle qu'elle est (1 ou 2) ; absente, la création est annulée.
      r = f.open(BASE);
    } catch {
      return ok();
    }
    r.onupgradeneeded = () => r.transaction?.abort();
    r.onerror = () => ok();
    r.onblocked = () => ok();
    r.onsuccess = () => {
      const db = r.result;
      const fin = () => {
        db.close();
        ok();
      };
      try {
        const magasins = [MAGASIN, MAGASIN_ETATS].filter((m) => db.objectStoreNames.contains(m));
        if (magasins.length === 0) return fin();
        const t = db.transaction(magasins, "readwrite");
        t.oncomplete = fin;
        t.onerror = fin;
        t.onabort = fin;
        for (const m of magasins) {
          const c = t.objectStore(m).openCursor();
          c.onsuccess = () => {
            const cur = c.result;
            if (!cur) return;
            const rec = cur.value as { purge_apres?: unknown } | undefined;
            if (rec && (typeof rec.purge_apres !== "number" || rec.purge_apres < maintenant)) cur.delete();
            cur.continue();
          };
        }
      } catch {
        fin();
      }
    };
  });
}

export async function effacer(index: Uint8Array): Promise<void> {
  await tx("readwrite", (s) => s.delete(b64u(index as Uint8Array<ArrayBuffer>)));
}

// --- État du salon gardé sur l'appareil (campagne d'essais, n° 5) ----------------------------------

/** Index de l'état gardé : 16 octets tirés du jeton (jamais le jeton lui-même). */
export async function indexEtat(jeton: string): Promise<Uint8Array<ArrayBuffer>> {
  const d = utf8(INDEX_ETAT);
  const j = utf8(jeton);
  const m = new Uint8Array(d.length + 1 + j.length);
  m.set(d);
  m.set(j, d.length + 1);
  try {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", m)).slice(0, 16);
  } finally {
    m.fill(0);
    j.fill(0);
  }
}

const b64 = (b: Uint8Array) => b64u(b as Uint8Array<ArrayBuffer>);
const entier = (x: unknown, max = Number.MAX_SAFE_INTEGER): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= max;

/**
 * Écrit (ou réécrit) l'état gardé sous une clé neuve, non extractible ; échec silencieux si le
 * stockage est refusé (le retour se fera sans historique). Le clair est mis à zéro ; `e.etat`
 * reste à l'appelant.
 */
export async function ecrireEtat(index: Uint8Array, e: EtatGarde, finMs: number): Promise<void> {
  try {
    const rec = await chiffrerEtat(index, e, finMs);
    await tx("readwrite", (s) => s.put(rec, b64(index)), MAGASIN_ETATS);
  } catch {
    // stockage ou WebCrypto refusés : rien n'est gardé
  }
}

/** Entrée chiffrée de l'état `e` sous une clé neuve, non extractible ; le clair est mis à zéro. */
export async function chiffrerEtat(index: Uint8Array, e: EtatGarde, finMs: number): Promise<RecEtat> {
  const clair = utf8(
    JSON.stringify({
      v: 1,
      etat: b64(e.etat),
      jeton: e.jeton,
      siege: e.siege,
      nonce: b64(e.nonce),
      dernierSeq: e.dernierSeq,
      depart: e.depart,
      dernierR: e.dernierR,
      places: e.places,
      journal: e.journal.map((j) => [j.seq, j.siege, j.epoque, b64(j.env), j.vuMs ?? null, j.accuses ?? null]),
      carnet: e.carnet.map((p) => [p.siege, p.pseudo, p.couleur, b64(p.sig)]),
      silence: e.silence,
      averti: e.averti,
    }),
  );
  try {
    const cle = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const paquet = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad(index, AD_ETAT) }, cle, clair));
    return { cle, iv, paquet, purge_apres: Math.ceil(finMs / 3_600_000) * 3_600_000 };
  } finally {
    clair.fill(0);
  }
}

/** Relit l'état gardé ; null s'il est absent, échu, illisible ou mal formé (il est alors effacé). */
export async function lireEtat(index: Uint8Array): Promise<EtatGarde | null> {
  const rec = (await tx("readonly", (s) => s.get(b64(index)), MAGASIN_ETATS)) as RecEtat | undefined;
  if (!rec) return null;
  if (typeof rec.purge_apres !== "number" || rec.purge_apres < Date.now()) {
    await effacerEtat(index);
    return null;
  }
  const e = await dechiffrerEtat(index, rec);
  if (!e) await effacerEtat(index);
  return e;
}

/** Contenu de l'entrée `rec` rangée sous `index`, ou null (illisible, déplacée, mal formée). */
export async function dechiffrerEtat(index: Uint8Array, rec: RecEtat): Promise<EtatGarde | null> {
  let clair: Uint8Array<ArrayBuffer>;
  try {
    clair = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(rec.iv), additionalData: ad(index, AD_ETAT) }, rec.cle, new Uint8Array(rec.paquet)));
  } catch {
    return null;
  }
  let o: Record<string, unknown> | undefined;
  try {
    o = JSON.parse(new TextDecoder().decode(clair)) as Record<string, unknown>;
  } catch {
    o = undefined;
  } finally {
    clair.fill(0);
  }
  return o ? lireContenuEtat(o) : null;
}

function sontAccuses(x: unknown): x is Accuses {
  if (!Array.isArray(x) || x.length !== 5) return false;
  const [attendus, ...heures] = x as unknown[];
  return (
    Array.isArray(attendus) && attendus.every((s) => entier(s, 255)) &&
    heures.every((h) => Array.isArray(h) && h.every((p) => Array.isArray(p) && p.length === 2 && entier(p[0], 255) && entier(p[1])))
  );
}

function lireContenuEtat(o: Record<string, unknown>): EtatGarde | null {
  try {
    if (o.v !== 1 || typeof o.etat !== "string" || typeof o.jeton !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(o.jeton) || !entier(o.siege, 255) || typeof o.nonce !== "string") return null;
    if (!entier(o.dernierSeq) || !entier(o.depart) || !entier(o.dernierR, 0xffff_ffff) || !entier(o.places, 255) || !Array.isArray(o.journal) || !Array.isArray(o.carnet)) return null;
    const nonce = unb64u(o.nonce);
    if (nonce.length !== 16) return null;
    const journal: EntreeJournal[] = [];
    for (const j of o.journal as unknown[]) {
      if (!Array.isArray(j) || !entier(j[0]) || !entier(j[1], 255) || !entier(j[2]) || typeof j[3] !== "string") return null;
      // 5e et 6e cases : instant de lecture, accusés (absentes dans un état écrit avant elles).
      const vuMs = j[4] ?? null;
      if (vuMs !== null && !entier(vuMs)) return null;
      const accuses = j[5] ?? null;
      if (accuses !== null && !sontAccuses(accuses)) return null;
      journal.push({ seq: j[0], siege: j[1], epoque: j[2], env: unb64u(j[3]), vuMs, ...(accuses && { accuses }) });
    }
    const carnet: ProfilGarde[] = [];
    for (const p of o.carnet as unknown[]) {
      if (!Array.isArray(p) || !entier(p[0], 254) || typeof p[1] !== "string" || !entier(p[2], 9) || typeof p[3] !== "string") return null;
      const sig = unb64u(p[3]);
      if (sig.length !== 64) return null;
      carnet.push({ siege: p[0], pseudo: p[1], couleur: p[2], sig });
    }
    return { etat: unb64u(o.etat), jeton: o.jeton, siege: o.siege, nonce, dernierSeq: o.dernierSeq, depart: o.depart, dernierR: o.dernierR, places: o.places, journal, carnet, silence: Number.isSafeInteger(o.silence) && (o.silence as number) >= -1 ? (o.silence as number) : 0, averti: lireAverti(o.averti) };
  } catch {
    return null;
  }
}

export async function effacerEtat(index: Uint8Array): Promise<void> {
  await tx("readwrite", (s) => s.delete(b64(index)), MAGASIN_ETATS);
}

/** Un salon ouvert dans un autre onglet s'arrête aussi, sinon il réécrirait ses messages. */
const CANAL_FERMER = "shhdrop-salon-fermer";
function canalFermer(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(CANAL_FERMER) : null;
  } catch {
    return null;
  }
}
let avantEffacement: () => Promise<void> = () => Promise.resolve();
/** `f` arrête le salon ouvert ici et rend la fin de ses écritures ; appelée avant `effacerTout`, dans tous les onglets. */
export function avantEffacerTout(f: () => Promise<void>): void {
  avantEffacement = f;
  const c = canalFermer();
  if (c) c.onmessage = () => void f();
}

/** « Se déconnecter », session refusée, suppression du compte (storage/appareil.ts) : supprime
 *  toute la base, toutes les preuves et le réglage « silencieux » qu'elles portent. Une base tenue
 *  par un autre onglet (onblocked) est supprimée dès qu'il la relâche ; aucune erreur ne remonte. */
export async function effacerTout(): Promise<void> {
  await avantEffacement();
  const c = canalFermer();
  c?.postMessage("fermer");
  c?.close();
  const f = idb();
  if (!f) return;
  return new Promise((ok) => {
    try {
      const r = f.deleteDatabase(BASE);
      r.onsuccess = () => ok();
      r.onerror = () => ok();
      r.onblocked = () => ok();
    } catch {
      ok();
    }
  });
}
