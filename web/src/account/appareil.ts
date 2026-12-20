// Clé d'appareil (D42-119 ; conception du compte par passkey §3.7) : une paire ECDSA P-256 par
// appareil, la clé privée créée NON EXTRACTIBLE, gardée dans sa propre base IndexedDB
// `shhdrop-appareil`, nommée seulement ici. « Se déconnecter » ne l'efface pas : elle prouve au
// serveur qu'un appareil est déjà connu du compte. Rien d'autre n'y est gardé.
// Signature : ECDSA-SHA-256 de « shhdrop/v3/compte/appareil\0 » ‖ défi (32 octets : l'étape de
// l'inscription ou de la connexion, SHA-256 de la preuve ALTCHA pour recup), r ‖ s (64 octets).
// Sans IndexedDB (navigation privée de certains navigateurs) : une paire en mémoire, perdue au
// rechargement ; l'appareil sera alors vu comme nouveau. Apps (D42-20) : Secure Enclave ou Keystore.
import { concat, utf8 } from "../engine/pure";
import { idbBackend } from "../storage/idb";

type Bytes = Uint8Array<ArrayBuffer>;
export type SignatureAppareil = { cle: Bytes; sig: Bytes };

const DOMAINE = /* @__PURE__ */ utf8("shhdrop/v3/compte/appareil\0");
const ALGO = { name: "ECDSA", namedCurve: "P-256" } as const;
type Paire = { prive: CryptoKey; pub: Bytes };
let enMemoire: Promise<Paire> | undefined;
const lues = new WeakMap<IDBFactory, Promise<Paire>>();

async function nouvelle(): Promise<Paire> {
  const k = await crypto.subtle.generateKey(ALGO, false, ["sign"]);
  return { prive: k.privateKey, pub: new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey)) };
}

/**
 * La paire de l'appareil, créée à la première demande. Deux onglets qui la créent en même temps
 * gardent la même clé privée (écriture atomique) ; la clé publique suit la clé gardée.
 */
function paire(idb: IDBFactory | null): Promise<Paire> {
  if (!idb) return (enMemoire ??= nouvelle());
  let p = lues.get(idb);
  if (!p) {
    p = lire(idb).catch((e: unknown) => {
      lues.delete(idb);
      throw e;
    });
    lues.set(idb, p);
  }
  return p;
}

async function lire(idb: IDBFactory): Promise<Paire> {
  const b = idbBackend(idb, "shhdrop-appareil");
  const n = await nouvelle();
  const prive = await b.key(n.prive);
  if (prive === n.prive) {
    await b.setFlag("pub", n.pub);
    return n;
  }
  for (let i = 0; i < 20; i++) {
    const pub = await b.flag("pub");
    if (pub instanceof Uint8Array && pub.length === 65) return { prive, pub: new Uint8Array(pub) };
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error("appareil");
}

/** Signe le défi par la clé de l'appareil ; rend la clé publique (65 octets) et la signature (64). */
export async function signerAppareil(idb: IDBFactory | null, defi: Uint8Array): Promise<SignatureAppareil> {
  if (defi.length !== 32) throw new Error("appareil");
  const p = await paire(idb);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, p.prive, concat(DOMAINE, defi)));
  return { cle: p.pub, sig };
}

/** Défi de recup : SHA-256 de la preuve ALTCHA envoyée avec la clé (usage unique). */
export async function defiRecup(altcha: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(altcha)));
}
