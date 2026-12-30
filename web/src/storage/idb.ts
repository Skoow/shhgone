// Stockage chiffré de l'appareil : accès à une base IndexedDB qui garde des enregistrements déjà
// chiffrés et leur clé WebCrypto non extractible. Utilisé par la session du compte
// (account/persist.ts) et la clé d'appareil (account/appareil.ts), chacune dans sa propre base.
// Aucune requête réseau ici.

/** Enregistrement chiffré tel qu'il est stocké ; `v` : version, posée par `putSi` seulement. */
export type Rec = { iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer>; v?: number };

/** Accès au stockage (IndexedDB). */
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
