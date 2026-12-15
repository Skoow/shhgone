// Routes HTTP des boîtes (plan du transport, tâche 7 ; serveur : server/internal/api/handlers_boites.go).
// Seul fichier de messagerie/ qui fait des requêtes (source-rules.test.ts). Même modèle que
// contacts/api.ts : toutes sans session, octets en base64url sans bourrage (JSON) ou bruts, un seul
// essai, erreurs CompteError (code du serveur), coupure : Error("reseau"), réponse 2xx mal formée :
// Error("reponse_invalide"). Le serveur ne reçoit que le jeton d'écriture, des jetons de lecture
// (il n'en garde que l'empreinte) et des points scellés.
import { b64u, unb64u } from "../engine/pure";
import { CompteError, erreur, type Net } from "../account/api";

type Bytes = Uint8Array<ArrayBuffer>;
const invalide = () => new Error("reponse_invalide");
const b64 = (b: Uint8Array) => b64u(b as Bytes);
const TAILLE_POINT = 65536;

async function appel(n: Net, method: "POST" | "PUT", route: string, corps: Record<string, unknown> | Uint8Array): Promise<Response> {
  const brut = corps instanceof Uint8Array;
  let r: Response;
  try {
    r = await n.fetch(`${n.origin}/api/${route}`, {
      method,
      headers: { "Content-Type": brut ? "application/octet-stream" : "application/json" },
      body: brut ? (corps as Bytes) : JSON.stringify(corps),
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new Error("reseau");
  }
  if (!r.ok) throw await erreur(r);
  return r;
}

/**
 * Crée la boîte du jeton d'écriture contre un jeton `demande`, ou, sans jeton, remplace ses
 * lecteurs (leurs jetons de lecture ; le serveur n'en garde que l'empreinte). Rend la boîte (16 octets).
 */
export async function creerBoite(n: Net, ecriture: Uint8Array, lecteurs: Uint8Array[], jeton?: Uint8Array): Promise<Bytes> {
  const corps: Record<string, unknown> = { ecriture: b64(ecriture), lecteurs: lecteurs.map(b64) };
  if (jeton !== undefined) corps.jeton = b64(jeton);
  const r = await appel(n, "POST", "boxes", corps);
  let boite: Bytes;
  try {
    boite = unb64u((JSON.parse(await r.text()) as { boite: string }).boite);
  } catch {
    throw invalide();
  }
  if (boite.length !== 16) throw invalide();
  return boite;
}

/** Pose le point de reprise scellé (65 536 octets) de l'époque `epoque` ; époque dépassée : CompteError `perime`. */
export async function poserPoint(n: Net, ecriture: Uint8Array, epoque: number, point: Uint8Array): Promise<void> {
  const c = new Uint8Array(40 + point.length);
  c.set(ecriture);
  new DataView(c.buffer).setBigUint64(32, BigInt(epoque));
  c.set(point, 40);
  await appel(n, "PUT", "boxes/point", c);
}

/** Point de reprise gardé et son époque ; null : aucun (ou boîte inconnue). */
export async function lirePoint(n: Net, ecriture: Uint8Array): Promise<{ epoque: number; point: Bytes } | null> {
  let r: Response;
  try {
    r = await appel(n, "POST", "boxes/point/read", { ecriture: b64(ecriture) });
  } catch (e) {
    if (e instanceof CompteError && e.code === "not_found") return null;
    throw e;
  }
  const b = new Uint8Array(await r.arrayBuffer());
  if (b.length !== 8 + TAILLE_POINT) throw invalide();
  const epoque = new DataView(b.buffer).getBigUint64(0);
  if (epoque > BigInt(Number.MAX_SAFE_INTEGER)) throw invalide();
  return { epoque: Number(epoque), point: b.slice(8) };
}
