// Stockage chiffré de l'appareil : accès à une base IndexedDB (ou à la mémoire, pour la démo et
// les tests) qui garde des enregistrements déjà chiffrés et leur clé WebCrypto non extractible.
// Utilisé par les retours sur un partage ouvert (storage/returns.ts), « Mes partages »
// (storage/partages.ts), le pass des offres (paiement/pass.ts) et la session du
// compte (account/persist.ts), chacun dans sa propre base. Aucune requête réseau ici.

/** Enregistrement chiffré tel qu'il est stocké ; `v` : version, posée par `putSi` seulement. */
export type Rec = { iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer>; v?: number };

/** Accès au stockage (IndexedDB, ou mémoire pour la démo et les tests). */
export type Backend = {
  /** La base existe déjà (sans la créer : une simple visite n'écrit rien). */
  exists(): Promise<boolean>;
  /** Clé déjà gardée, sinon `fresh` est gardée (atomique) ; rend celle qui fait foi. */
  key(fresh: CryptoKey): Promise<CryptoKey>;
  all(): Promise<[string, Rec][]>;
  get(id: string): Promise<Rec | undefined>;
  put(id: string, rec: Rec): Promise<void>;
  /**
   * Écrit `rec` à la version `versionLue + 1` (null : efface `id`) seulement si `id` est encore à
   * `versionLue` (0 : absent, ou écrit sans version), en une transaction ; faux sinon (rien ne change).
   */
  putSi(id: string, rec: Rec | null, versionLue: number): Promise<boolean>;
  /** Efface `id` ; vrai s'il y était encore (deux onglets : un seul le reçoit). */
  del(id: string): Promise<boolean>;
  clear(): Promise<void>;
  flag(name: string): Promise<unknown>;
  setFlag(name: string, v: unknown): Promise<void>;
  /** Supprime toute la base (clé comprise) ; une écriture suivante la recrée. */
  drop(): Promise<void>;
};

// ---------- IndexedDB ----------

const META = "meta";
const ENTRIES = "entries";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, ko) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error ?? new Error("idb"));
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((ok, ko) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => ko(tx.error ?? new Error("idb"));
    tx.onabort = () => ko(tx.error ?? new Error("idb"));
  });
}

type PaireGardee = { prive: CryptoKey; pub: Uint8Array };
/** Clé d'appareil (account/appareil.ts) : la paire gardée si elle est entière, sinon `fraiche`, en une transaction. */
type AvecPaire = { paire(fraiche: PaireGardee): Promise<PaireGardee> };

/** Base `name` (chaque usage a la sienne, même mécanisme). */
export function idbBackend(idb: IDBFactory, name: string): Backend & AvecPaire {
  let opened: Promise<IDBDatabase> | undefined;
  /**
   * Un autre onglet supprime ou fait monter la base : on lâche la connexion (sinon sa
   * suppression resterait bloquée et toutes les ouvertures suivantes attendraient) ; la
   * prochaine opération rouvre (relecture, A).
   */
  const yieldOn = (d: IDBDatabase) => {
    d.onversionchange = () => {
      d.close();
      opened = undefined;
    };
    // Coupée par le navigateur (retour d'arrière-plan sur iPhone) : la prochaine opération rouvre.
    d.onclose = () => (opened = undefined);
    return d;
  };
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((ok, ko) => {
      const r = idb.open(name, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains(META)) d.createObjectStore(META);
        if (!d.objectStoreNames.contains(ENTRIES)) d.createObjectStore(ENTRIES);
      };
      r.onsuccess = () => ok(yieldOn(r.result));
      r.onerror = () => ko(r.error ?? new Error("idb"));
      r.onblocked = () => ko(new Error("idb_bloquee"));
    }).catch((e: unknown) => {
      opened = undefined; // échec passager (base occupée) : la prochaine opération rouvre
      throw e;
    }));
  async function write(store: string, fn: (s: IDBObjectStore) => void): Promise<void> {
    const tx = (await db()).transaction(store, "readwrite");
    const end = done(tx);
    fn(tx.objectStore(store));
    await end;
  }
  return {
    async exists() {
      if (opened) return true;
      // Ouverture sans création : une base neuve voit sa création annulée (rien n'est écrit).
      const found = await new Promise<IDBDatabase | null>((ok, ko) => {
        const r = idb.open(name, 1);
        let fresh = false;
        r.onupgradeneeded = () => {
          fresh = true;
          r.transaction?.abort();
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => (fresh ? ok(null) : ko(r.error ?? new Error("idb")));
        r.onblocked = () => ko(new Error("idb_bloquee"));
      });
      if (found === null) return false;
      opened = Promise.resolve(yieldOn(found));
      return true;
    },
    async key(fresh) {
      // Lecture et écriture dans la même transaction : deux onglets ouverts en même temps
      // gardent la même clé (sinon l'un ne relirait plus les entrées de l'autre).
      const tx = (await db()).transaction(META, "readwrite");
      const end = done(tx);
      const s = tx.objectStore(META);
      let k: CryptoKey = fresh;
      const g = s.get("key");
      g.onsuccess = () => {
        if (g.result instanceof CryptoKey) k = g.result;
        else s.put(fresh, "key");
      };
      await end;
      return k;
    },
    async paire(fraiche) {
      const tx = (await db()).transaction(META, "readwrite");
      const end = done(tx);
      const s = tx.objectStore(META);
      let p = fraiche;
      const prive = s.get("key");
      const pub = s.get("flag:pub");
      pub.onsuccess = () => {
        if (prive.result instanceof CryptoKey && pub.result instanceof Uint8Array) p = { prive: prive.result, pub: pub.result };
        else {
          s.put(fraiche.prive, "key");
          s.put(fraiche.pub, "flag:pub");
        }
      };
      await end;
      return p;
    },
    async all() {
      const tx = (await db()).transaction(ENTRIES, "readonly");
      const s = tx.objectStore(ENTRIES);
      const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
      return keys.map((k, i) => [String(k), vals[i] as Rec]);
    },
    async get(id) {
      const tx = (await db()).transaction(ENTRIES, "readonly");
      return (await req(tx.objectStore(ENTRIES).get(id))) as Rec | undefined;
    },
    put: (id, rec) => write(ENTRIES, (s) => s.put(rec, id)),
    async putSi(id, rec, versionLue) {
      let ecrit = false;
      await write(ENTRIES, (s) => {
        const g = s.get(id);
        g.onsuccess = () => {
          if (((g.result as Rec | undefined)?.v ?? 0) !== versionLue) return;
          if (rec === null) s.delete(id);
          else s.put({ ...rec, v: versionLue + 1 }, id);
          ecrit = true;
        };
      });
      return ecrit;
    },
    async del(id) {
      let present = false;
      await write(ENTRIES, (s) => {
        const g = s.get(id);
        g.onsuccess = () => {
          present = g.result !== undefined;
          s.delete(id);
        };
      });
      return present;
    },
    clear: () => write(ENTRIES, (s) => s.clear()),
    async flag(name) {
      const tx = (await db()).transaction(META, "readonly");
      return req(tx.objectStore(META).get("flag:" + name));
    },
    setFlag: (name, v) => write(META, (s) => (v === undefined ? s.delete("flag:" + name) : s.put(v, "flag:" + name))),
    async drop() {
      const was = opened;
      opened = undefined;
      (await was?.catch(() => null))?.close();
      await new Promise<void>((ok, ko) => {
        const r = idb.deleteDatabase(name);
        r.onsuccess = () => ok();
        r.onerror = () => ko(r.error ?? new Error("idb"));
        r.onblocked = () => ok(); // un autre onglet la tient : supprimée à sa fermeture
      });
    },
  };
}

/** Démo (origine partagée de GitHub Pages : aucun IndexedDB) et tests : en mémoire seulement. */
export function memoryBackend(): Backend & { raw(): Map<string, Rec> } {
  let k: CryptoKey | undefined;
  const m = new Map<string, Rec>();
  const flags = new Map<string, unknown>();
  return {
    raw: () => m,
    exists: async () => k !== undefined,
    key: async (fresh) => (k ??= fresh),
    all: async () => [...m],
    get: async (id) => m.get(id),
    put: async (id, rec) => void m.set(id, rec),
    async putSi(id, rec, versionLue) {
      if ((m.get(id)?.v ?? 0) !== versionLue) return false;
      if (rec === null) m.delete(id);
      else m.set(id, { ...rec, v: versionLue + 1 });
      return true;
    },
    del: async (id) => m.delete(id),
    clear: async () => m.clear(),
    flag: async (n) => flags.get(n),
    setFlag: async (n, v) => void (v === undefined ? flags.delete(n) : flags.set(n, v)),
    drop: async () => {
      m.clear();
      flags.clear();
      k = undefined;
    },
  };
}

// ---------- Onglet (partages sans compte, D42-73) ----------
// Le stockage de l'onglet est passé par storage/partages.svelte.ts (seul à le nommer).

const b64 = (u: Uint8Array): string => btoa(String.fromCharCode(...u));
const deB64 = (s: unknown): Uint8Array<ArrayBuffer> | null => {
  if (typeof s !== "string") return null;
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

/**
 * Liste d'une personne sans compte (D42-73) : les enregistrements, déjà chiffrés, vivent dans
 * `store` (le stockage de l'onglet : effacé quand il est fermé) ; la clé AES NON
 * EXTRACTIBLE est gardée par `cles` (petite base IndexedDB qui ne contient qu'elle : seule, elle
 * ne révèle rien) ou, à défaut, en mémoire de la page (un rechargement rend alors les entrées
 * illisibles : elles sont retirées). `drop` n'efface que cet onglet (la clé sert aux autres).
 */
export function ongletBackend(store: Storage, cles: Backend | null, prefixe: string): Backend {
  const E = prefixe + ":e:";
  const F = prefixe + ":f:";
  const OUVERTE = prefixe + ":ouverte";
  let memoire: CryptoKey | undefined;
  const vide = new Uint8Array(0);
  const rec = (texte: string | null): Rec => {
    let o: { iv?: unknown; ct?: unknown; v?: unknown } = {};
    try {
      o = JSON.parse(texte ?? "{}") as typeof o;
    } catch {
      // abîmé : illisible, retiré à la lecture
    }
    return { iv: deB64(o.iv) ?? vide, ct: deB64(o.ct) ?? vide, ...(typeof o.v === "number" ? { v: o.v } : {}) };
  };
  const noms = (p: string) => {
    const out: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(p)) out.push(k);
    }
    return out;
  };
  return {
    exists: async () => store.getItem(OUVERTE) !== null,
    async key(fresh) {
      let k: CryptoKey;
      try {
        k = cles ? await cles.key(fresh) : (memoire ??= fresh);
      } catch {
        k = memoire ??= fresh;
      }
      store.setItem(OUVERTE, "1");
      return k;
    },
    async all() {
      return noms(E).map((n): [string, Rec] => [n.slice(E.length), rec(store.getItem(n))]);
    },
    async get(id) {
      const texte = store.getItem(E + id);
      return texte === null ? undefined : rec(texte);
    },
    put: async (id, r) => store.setItem(E + id, JSON.stringify({ iv: b64(r.iv), ct: b64(r.ct) })),
    async putSi(id, r, versionLue) {
      if ((rec(store.getItem(E + id)).v ?? 0) !== versionLue) return false;
      if (r === null) store.removeItem(E + id);
      else store.setItem(E + id, JSON.stringify({ iv: b64(r.iv), ct: b64(r.ct), v: versionLue + 1 }));
      return true;
    },
    async del(id) {
      const present = store.getItem(E + id) !== null;
      store.removeItem(E + id);
      return present;
    },
    clear: async () => noms(E).forEach((n) => store.removeItem(n)),
    async flag(name) {
      const v = store.getItem(F + name);
      return v === null ? undefined : (JSON.parse(v) as unknown);
    },
    setFlag: async (name, v) => (v === undefined ? store.removeItem(F + name) : store.setItem(F + name, JSON.stringify(v))),
    drop: async () => {
      noms(prefixe + ":").forEach((n) => store.removeItem(n));
      memoire = undefined;
    },
  };
}
