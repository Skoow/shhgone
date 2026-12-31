// Écriture des deux coffres, pour les essais seulement : dans le service, l'app seule écrit (D42-225) et le site ne
// fait que lire (vaults.ts). Mêmes octets que l'app, prouvés par engine/vectors/compte-v3.json et coffre-prive-v1.json.
import { b64u, concat, utf8 } from "../engine/pure";
import { PALIERS, PHOTO_MAX, priveDeJson, profilDeJson, type CoffrePrive, type Profil, type Reglages, type Sorte } from "./vaults";

type Bytes = Uint8Array<ArrayBuffer>;

export const REGLAGES_DEFAUT: Reglages = { proposerProfil: true };

/** Coffre scellé ; `nonce` seulement pour les vecteurs. JSON trop grand : coffre_trop_grand. */
export async function sceller(sorte: Sorte, cle: CryptoKey, h: Uint8Array, gen: number, json: Uint8Array, nonce?: Uint8Array): Promise<Bytes> {
  const palier = PALIERS.find((p) => 4 + json.length <= p);
  if (palier === undefined) throw new Error("coffre_trop_grand");
  if (!Number.isSafeInteger(gen) || gen < 0) throw new Error("gen_invalide");
  const clair = new Uint8Array(palier);
  new DataView(clair.buffer).setUint32(0, json.length);
  clair.set(json, 4);
  const magie = utf8(sorte === "profil" ? "SHH-PROF1" : "SHH-ACCT1");
  const g = new Uint8Array(8);
  new DataView(g.buffer).setBigUint64(0, BigInt(gen));
  const iv = (nonce ?? crypto.getRandomValues(new Uint8Array(12))) as Bytes;
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: concat(magie, h, g) }, cle, clair);
  return concat(magie, g, iv, new Uint8Array(ct));
}

/** JSON écrit, s'il se relit ; sinon `refus`. */
function ecrire(o: object, relire: (b: Uint8Array) => unknown, refus: string): Bytes {
  const b = utf8(JSON.stringify(o));
  try {
    relire(b);
  } catch {
    throw new Error(refus);
  }
  return b;
}

export function profilEnJson(p: Profil): Bytes {
  if (p.photo !== null && p.photo.length > PHOTO_MAX) throw new Error("photo_trop_grande");
  const { theme, verrou } = p.reglages;
  const o = {
    v: 1,
    pseudo: p.pseudo,
    photo: p.photo === null ? null : b64u(p.photo as Bytes),
    langue: p.langue,
    reglages: { proposer_profil: true, theme, verrou },
    pass: p.pass,
    cle_verifiee: p.cleVerifiee,
    ...p.inconnus,
  };
  return ecrire(o, profilDeJson, "profil_invalide");
}

export function priveEnJson(p: CoffrePrive): Bytes {
  // Liste vide : non écrite (le coffre garde sa forme d'avant).
  const l = <T>(v: T[] | undefined) => (v?.length ? v : undefined);
  const o = {
    v: 1,
    pass: l(p.pass),
    cle_verifiee: p.cleVerifiee,
    identite: p.identite,
    contacts: l(p.contacts),
    refuses: l(p.refuses),
    bloques: l(p.bloques),
    boite: p.boite,
    qr: p.qr,
    entree: p.entree,
    niveau: p.niveau,
    conversations: l(p.conversations)?.map((c) => ({ ik: c.ik, s_conv: c.sConv })),
    appareil: p.appareil,
    demandes: p.demandes,
    bloque_par: l(p.bloquePar),
    scannes: l(p.scannes),
    bloques_infos: l(p.bloquesInfos),
    ...p.inconnus,
  };
  return ecrire(o, priveDeJson, "coffre_invalide");
}
