// Enregistrements `messagerie/…` du client de messagerie, dans la base du compte (`shhdrop-compte`),
// chacun chiffré AES-256-GCM par une clé non extractible, données authentifiées
// « shhgone/v1/appareil » ‖ clé de l'enregistrement (un enregistrement recopié sous une autre clé
// est illisible). Écrits seulement à la version lue (`putSi`) : un onglet qui a perdu la main ne
// remplace jamais l'état d'un autre. Le contenu (octets) est fait et relu par etat.ts.
import { COMPTE_DB } from "../../src/account/persist";
import { utf8 } from "../../src/engine/pure";
import { idbBackend, type Backend, type Rec } from "../../src/storage/idb";

type Bytes = Uint8Array<ArrayBuffer>;
const bases = new WeakMap<IDBFactory, Backend>();
function base(idb: IDBFactory): Backend {
  let b = bases.get(idb);
  if (!b) bases.set(idb, (b = idbBackend(idb, COMPTE_DB)));
  return b;
}
const cleDeLaBase = (b: Backend) => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]).then((k) => b.key(k));

const MESSAGERIE = "messagerie/";
const adMessagerie = (cle: string) => utf8("shhgone/v1/appareil" + cle);

export type LuMessagerie = { version: number; valeur: Uint8Array | null };

/**
 * Tous les enregistrements de la messagerie, par clé ; `valeur` null : illisible (sa version
 * reste, pour le réécrire). Aucune base : rien (rien n'est créé).
 */
export async function lireMessagerie(idb: IDBFactory): Promise<Map<string, LuMessagerie>> {
  const b = base(idb);
  const lus = new Map<string, LuMessagerie>();
  if (!(await b.exists())) return lus;
  const key = await cleDeLaBase(b);
  for (const [cle, rec] of await b.all()) {
    if (!cle.startsWith(MESSAGERIE)) continue;
    let valeur: Uint8Array | null = null;
    try {
      valeur = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv, additionalData: adMessagerie(cle) }, key, rec.ct));
    } catch {
      // illisible : null
    }
    lus.set(cle, { version: rec.v ?? 0, valeur });
  }
  return lus;
}

/** Écrit `valeur` (null : efface) sous `cle` (`messagerie/…`) si elle est encore à `versionLue` (0 : absente). */
export async function ecrireMessagerie(idb: IDBFactory, cle: string, valeur: Uint8Array | null, versionLue: number): Promise<"ok" | "conflit"> {
  if (!cle.startsWith(MESSAGERIE)) throw new Error("cle_invalide");
  const b = base(idb);
  let rec: Rec | null = null;
  if (valeur !== null) {
    const key = await cleDeLaBase(b);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    rec = { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: adMessagerie(cle) }, key, valeur as Bytes)) };
  }
  return (await b.putSi(cle, rec, versionLue)) ? "ok" : "conflit";
}

/** Efface tout l'état de la messagerie (compte de l'appareil changé), sans toucher au reste. */
export async function effacerMessagerie(idb: IDBFactory): Promise<void> {
  const b = base(idb);
  if (!(await b.exists())) return;
  for (const [cle] of await b.all()) if (cle.startsWith(MESSAGERIE)) await b.del(cle);
}
