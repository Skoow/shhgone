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
//   « Salons » efface les entrées échues et garde les autres (effacerHistorique).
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
// Risque accepté (spec salon v3 §5.2) : sur un appareil volé ou prêté DÉVERROUILLÉ, ce navigateur
// peut relire le salon (messages encore en vie, nouveaux messages) tant que le salon vit.
import { b64u, unb64u, utf8 } from "../engine/pure";
import { lireAverti, type Averti } from "./fermeture";

const BASE = "shhdrop-salon";
const VERSION = 2;
const MAGASIN = "preuves";
const MAGASIN_ETATS = "etats";
const AD = "shhdrop/v2/salon/membre";
const AD_ETAT = "shhdrop/v2/salon/etat";
const INDEX_ETAT = "shhdrop/v2/salon/etat-index";

export type Contenu = { jeton: string; siege: number; pseudo: string; couleur: number; kMaitre: Uint8Array; sGestion?: Uint8Array; silence?: number; appels?: boolean; averti?: Averti | null };
type Rec = { sel: Uint8Array; iv: Uint8Array; paquet: Uint8Array; purge_apres: number };
type RecEtat = { cle: CryptoKey; iv: Uint8Array; paquet: Uint8Array; purge_apres: number };

/** Message déchiffré gardé pour un retour : rang, siège, époque, enveloppe encodée (moteur `encoder`). */
/**
 * Message gardé : `vuMs` = instant où cet appareil l'a vraiment affiché (null : pas encore lu). Au
 * retour, un message non lu ouvre le fil (« Nouveaux messages ») et son compte à rebours local ne
 * part qu'à son affichage (décision du propriétaire du 6 décembre, campagne d'essais, n° 5).
 */
export type EntreeJournal = { seq: number; siege: number; epoque: number; env: Uint8Array; vuMs?: number | null };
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
};

function idb(): IDBFactory | null {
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
  const clair = utf8(JSON.stringify({ v: 1, jeton: c.jeton, siege: c.siege, pseudo: c.pseudo, couleur: c.couleur, kMaitre: b64u(c.kMaitre as Uint8Array<ArrayBuffer>), ...(c.sGestion ? { sGestion: b64u(c.sGestion as Uint8Array<ArrayBuffer>) } : {}), ...(c.silence ? { silence: c.silence } : {}), ...(c.appels ? { appels: true } : {}), ...(c.averti ? { averti: c.averti } : {}) }));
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
    const silence = Number.isSafeInteger(o.silence) && (o.silence as number) >= -1 ? (o.silence as number) : 0;
    return { jeton: o.jeton, siege: o.siege as number, pseudo: o.pseudo, couleur: o.couleur as number, kMaitre, sGestion, silence, appels: o.appels === true, averti: lireAverti(o.averti) };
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
async function chiffrerEtat(index: Uint8Array, e: EtatGarde, finMs: number): Promise<RecEtat> {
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
      journal: e.journal.map((j) => [j.seq, j.siege, j.epoque, b64(j.env), j.vuMs ?? null]),
      carnet: e.carnet.map((p) => [p.siege, p.pseudo, p.couleur, b64(p.sig)]),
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
async function dechiffrerEtat(index: Uint8Array, rec: RecEtat): Promise<EtatGarde | null> {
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

function lireContenuEtat(o: Record<string, unknown>): EtatGarde | null {
  try {
    if (o.v !== 1 || typeof o.etat !== "string" || typeof o.jeton !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(o.jeton) || !entier(o.siege, 255) || typeof o.nonce !== "string") return null;
    if (!entier(o.dernierSeq) || !entier(o.depart) || !entier(o.dernierR, 0xffff_ffff) || !entier(o.places, 255) || !Array.isArray(o.journal) || !Array.isArray(o.carnet)) return null;
    const nonce = unb64u(o.nonce);
    if (nonce.length !== 16) return null;
    const journal: EntreeJournal[] = [];
    for (const j of o.journal as unknown[]) {
      if (!Array.isArray(j) || !entier(j[0]) || !entier(j[1], 255) || !entier(j[2]) || typeof j[3] !== "string") return null;
      // 5e case : instant de lecture (absente dans un état écrit avant elle : non lu).
      const vuMs = j[4] ?? null;
      if (vuMs !== null && !entier(vuMs)) return null;
      journal.push({ seq: j[0], siege: j[1], epoque: j[2], env: unb64u(j[3]), vuMs });
    }
    const carnet: ProfilGarde[] = [];
    for (const p of o.carnet as unknown[]) {
      if (!Array.isArray(p) || !entier(p[0], 254) || typeof p[1] !== "string" || !entier(p[2], 9) || typeof p[3] !== "string") return null;
      const sig = unb64u(p[3]);
      if (sig.length !== 64) return null;
      carnet.push({ siege: p[0], pseudo: p[1], couleur: p[2], sig });
    }
    return { etat: unb64u(o.etat), jeton: o.jeton, siege: o.siege, nonce, dernierSeq: o.dernierSeq, depart: o.depart, dernierR: o.dernierR, places: o.places, journal, carnet };
  } catch {
    return null;
  }
}

export async function effacerEtat(index: Uint8Array): Promise<void> {
  await tx("readwrite", (s) => s.delete(b64(index)), MAGASIN_ETATS);
}

// --- « Effacer l'historique » de « Salons » (décision du propriétaire du 6 décembre) ----------------

/** Canal des onglets du site : un salon ouvert ailleurs vide aussi son journal en mémoire. */
const CANAL_HISTORIQUE = "shhdrop-salon-historique";

function canalHistorique(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(CANAL_HISTORIQUE) : null;
  } catch {
    return null;
  }
}

/**
 * Appelle `f` quand un autre onglet du site efface l'historique des salons (le salon ouvert ici
 * vide alors son journal en mémoire, sinon sa prochaine écriture le remettrait). Rend l'arrêt.
 */
export function surHistoriqueEfface(f: () => void): () => void {
  const c = canalHistorique();
  if (!c) return () => undefined;
  c.onmessage = () => f();
  return () => c.close();
}

/** Ouvre la base telle qu'elle est (version 1 ou 2), sans jamais la créer ; null si absente ou refusée. */
function ouvrirExistante(): Promise<IDBDatabase | null> {
  const f = idb();
  if (!f) return Promise.resolve(null);
  return new Promise((ok) => {
    let r: IDBOpenDBRequest;
    try {
      r = f.open(BASE);
    } catch {
      return ok(null);
    }
    r.onupgradeneeded = () => r.transaction?.abort();
    r.onerror = () => ok(null);
    r.onblocked = () => ok(null);
    r.onsuccess = () => ok(r.result);
  });
}

/** Toutes les entrées du magasin des états, avec leur clé. */
function lireEtats(db: IDBDatabase): Promise<[string, RecEtat][]> {
  return new Promise((ok) => {
    const out: [string, RecEtat][] = [];
    try {
      const t = db.transaction(MAGASIN_ETATS, "readonly");
      const c = t.objectStore(MAGASIN_ETATS).openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return ok(out);
        out.push([String(cur.key), cur.value as RecEtat]);
        cur.continue();
      };
      c.onerror = () => ok(out);
    } catch {
      ok(out);
    }
  });
}

const memesOctets = (a: unknown, b: unknown) => a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Remplace (ou efface, `neuf` null) l'entrée `cle` seulement si elle est encore celle qui a été lue
 * (même nonce : chaque écriture en tire un neuf) : un onglet du salon qui l'a réécrite entre-temps
 * (état MLS plus récent) n'est jamais écrasé par un état plus ancien. Rend vrai si c'est fait ou
 * si l'entrée n'existe plus.
 */
function remplacerSiInchangee(db: IDBDatabase, cle: string, lu: RecEtat, neuf: RecEtat | null): Promise<boolean> {
  return new Promise((ok) => {
    try {
      const t = db.transaction(MAGASIN_ETATS, "readwrite");
      const s = t.objectStore(MAGASIN_ETATS);
      let fait = false;
      const g = s.get(cle);
      g.onsuccess = () => {
        const cur = g.result as RecEtat | undefined;
        if (!cur) return void (fait = true);
        if (!memesOctets(cur.iv, lu.iv)) return;
        const w = neuf ? s.put(neuf, cle) : s.delete(cle);
        w.onsuccess = () => void (fait = true);
      };
      t.oncomplete = () => ok(fait);
      t.onerror = () => ok(false);
      t.onabort = () => ok(false);
    } catch {
      ok(false);
    }
  });
}

/**
 * « Effacer l'historique » de « Salons » (décision du propriétaire du 6 décembre) : après lui,
 * aucun message ni pièce jointe d'un salon ne reste dans `shhdrop-salon`.
 * - Entrées échues (salons finis à leur heure) : effacées, preuves et états (purgerEchues).
 * - États gardés des autres salons : journal des messages vidé (textes, réactions, et les clés et
 *   références des pièces jointes : les fichiers eux-mêmes ne sont jamais gardés sur l'appareil),
 *   réécrit sous une clé neuve. L'état MLS, le jeton, le siège, le dernier rang vu, les places et
 *   le carnet des profils restent : on reste dans un salon en cours et on y revient sans reprise,
 *   et les messages déjà vus ne sont pas renvoyés par le serveur (rattrapage après le dernier
 *   rang vu). Un état illisible ou mal formé est effacé.
 * - Preuves de membre des salons en cours : gardées (ni message ni pièce : jeton, pseudonyme,
 *   couleur, K_maître, réglage « silencieux »).
 * Les autres onglets du site sont prévenus d'abord (surHistoriqueEfface) : un salon ouvert vide
 * son journal en mémoire et le réécrit vide. Une entrée réécrite entre la lecture et l'écriture
 * n'est jamais écrasée (remplacerSiInchangee) : elle est relue, jusqu'à trois passes. Aucune
 * erreur ne remonte ; la base n'est jamais créée.
 */
export async function effacerHistorique(maintenant: number = Date.now()): Promise<void> {
  const c = canalHistorique();
  try {
    c?.postMessage("efface");
  } catch {
    // canal refusé : les autres onglets réécriront leur journal à leur prochaine écriture
  } finally {
    c?.close();
  }
  await purgerEchues(maintenant);
  const db = await ouvrirExistante();
  if (!db) return;
  try {
    if (!db.objectStoreNames.contains(MAGASIN_ETATS)) return;
    for (let passe = 0; passe < 3; passe++) {
      let reste = false;
      for (const [cle, rec] of await lireEtats(db)) {
        let index: Uint8Array;
        try {
          index = unb64u(cle);
        } catch {
          index = new Uint8Array(0);
        }
        const e = index.length === 16 && rec && typeof rec.purge_apres === "number" ? await dechiffrerEtat(index, rec).catch(() => null) : null;
        if (e && e.journal.length === 0) {
          e.etat.fill(0);
          continue;
        }
        let neuf: RecEtat | null = null;
        if (e) {
          try {
            neuf = await chiffrerEtat(index, { ...e, journal: [] }, rec.purge_apres);
          } catch {
            neuf = null; // WebCrypto refusé : l'entrée part plutôt que de garder les messages
          } finally {
            e.etat.fill(0);
            for (const j of e.journal) j.env.fill(0);
          }
        }
        if (!(await remplacerSiInchangee(db, cle, rec, neuf))) reste = true;
      }
      if (!reste) break;
    }
  } finally {
    db.close();
  }
}

/** « Se déconnecter », session refusée, suppression du compte (storage/appareil.ts) : supprime
 *  toute la base, toutes les preuves et le réglage « silencieux » qu'elles portent. Une base tenue
 *  par un autre onglet (onblocked) est supprimée dès qu'il la relâche ; aucune erreur ne remonte. */
export function effacerTout(): Promise<void> {
  const f = idb();
  if (!f) return Promise.resolve();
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
