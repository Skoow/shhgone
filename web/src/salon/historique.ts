// « Effacer l'historique » de « Salons » (décision du propriétaire du 6 décembre), à part de
// preuve.ts : routes/Partages.svelte ne l'appelle qu'avec __SALONS__, si bien que le site public
// sans salons ne l'embarque pas (script d'entrée sous son plafond de check-dist).
import { unb64u } from "../engine/pure";
import { BASE, MAGASIN_ETATS, chiffrerEtat, dechiffrerEtat, idb, purgerEchues, type RecEtat } from "./preuve";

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

