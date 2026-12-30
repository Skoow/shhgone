// Couche HTTP de l'annuaire et des demandes de contact (conception messagerie 2026-12-14 §6 ;
// serveur : server/internal/api/handlers_annuaire.go). Seul fichier d'ici qui fait des
// requêtes HTTP. Même modèle que account/api.ts : JSON strict, octets en
// base64url sans bourrage, rien de secret dans l'URL (la boîte est publique), un seul essai,
// erreurs CompteError (code du serveur), coupure : Error("reseau"), réponse 2xx mal formée :
// Error("reponse_invalide").
// - Session (en-tête donné par account/api.ts, enteteSession) : seulement PUT /entry,
//   POST /keypackages et POST /tokens. Fenêtre de recherche, recherche, suggestions, clé par
//   boîte, dépôt, relevé et effacement partent SANS session.
// - Jour du serveur : en-tête `Date` (jours depuis le 1er janvier 1970 UTC), jamais l'horloge de
//   l'appareil.
import { b64u, unb64u } from "../../src/engine/pure";
import { erreur, type Net } from "../../src/account/api";
import type { Niveau } from "../../src/account/vaults";

type Obj = Record<string, unknown>;
type Bytes = Uint8Array<ArrayBuffer>;
export type Sorte = "recherche" | "demande";
export type { Niveau } from "../../src/account/vaults";
/** Réponse de la recherche : de quoi trouver la clé et sceller une demande pour ce compte (`jourCle` : jour de création de la clé de demandes), et le jour du serveur. */
export type Fiche = { ik: Bytes; cleDemandes: Bytes; jourCle: number; certCle: Bytes; boite: Bytes; jour: number };
/** Réponse de la clé par boîte (QR, ou au moment d'envoyer) : la fiche et un KeyPackage du compte. */
export type FicheKp = Fiche & { kp: Bytes };
type CleJetons = { jour: number; sorte: Sorte; spki: Bytes; sig: Bytes };

const invalide = () => new Error("reponse_invalide");
const JOUR_MS = 86_400_000;

function dec(v: unknown, n?: number): Bytes {
  if (typeof v !== "string") throw invalide();
  let b: Bytes;
  try {
    b = unb64u(v);
  } catch {
    throw invalide();
  }
  if (n !== undefined && b.length !== n) throw invalide();
  return b;
}
const octets = (o: Obj, k: string, n?: number) => dec(o[k], n);
const b64 = (b: Uint8Array) => b64u(b as Bytes);

/** Jour du serveur lu dans l'en-tête `Date`, sinon `reponse_invalide`. */
function jourDe(r: Response): number {
  const ms = Date.parse(r.headers.get("Date") ?? "");
  if (!Number.isFinite(ms) || ms <= 0) throw invalide();
  return Math.floor(ms / JOUR_MS);
}

type Opts = { session?: Readonly<Record<string, string>>; body?: Obj; brut?: Uint8Array; jeton?: Uint8Array };

/** Réseau figé : au-delà, comme une coupure. */
const DELAI_MS = 30_000;

async function appel(n: Net, method: "GET" | "POST" | "PUT", route: string, o: Opts = {}): Promise<{ o: Obj; r: Response }> {
  const headers: Record<string, string> = { ...o.session };
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  if (o.brut !== undefined) headers["Content-Type"] = "application/octet-stream";
  if (o.jeton !== undefined) headers.Authorization = `PrivateToken token=${b64(o.jeton)}`;
  let r: Response;
  try {
    r = await n.fetch(`${n.origin}/api/${route}`, {
      method,
      headers,
      body: (o.brut as Bytes | undefined) ?? (o.body === undefined ? undefined : JSON.stringify(o.body)),
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new Error("reseau");
  }
  if (!r.ok) throw await erreur(r);
  let v: unknown;
  try {
    v = JSON.parse(await r.text());
  } catch {
    throw invalide();
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw invalide();
  return { o: v as Obj, r };
}

/** Clé publique Ed25519 de l'annuaire (entrées signées, clés de jetons). */
export async function cleAnnuaire(n: Net): Promise<Bytes> {
  return octets((await appel(n, "GET", "directory/key")).o, "cle", 32);
}

export type Ecriture = { pseudo: string; ik: Uint8Array; cleDemandes: Uint8Array; jourCle: number; certCle: Uint8Array; sBoite: Uint8Array; niveau: Niveau };

/** Entrée du compte écrite (session) : l'entrée signée et le jour du serveur. */
export async function ecrireEntree(n: Net, session: Readonly<Record<string, string>>, e: Ecriture): Promise<{ entree: Bytes; jour: number }> {
  const body: Obj = { pseudo: e.pseudo, ik: b64(e.ik), cle_demandes: b64(e.cleDemandes), jour_cle: e.jourCle, cert_cle: b64(e.certCle), s_boite: b64(e.sBoite), niveau: e.niveau };
  const { o, r } = await appel(n, "PUT", "directory/entry", { session, body });
  return { entree: octets(o, "entree"), jour: jourDe(r) };
}

/** Remplace les KeyPackages publiés du compte (session) ; `dernier` : rang de celui de dernier recours. */
export async function poserKeyPackages(n: Net, session: Readonly<Record<string, string>>, kps: Uint8Array[], dernier: number): Promise<void> {
  await appel(n, "POST", "directory/keypackages", { session, body: { kps: kps.map(b64), dernier_recours: dernier } });
}

/** Clés de jetons publiées (aujourd'hui à J+7, jours depuis 1970), NON vérifiées : voir verifierCleJetons. Les sortes que le site n'utilise pas sont ignorées. */
export async function clesJetons(n: Net): Promise<{ emetteur: string; cles: CleJetons[] }> {
  const { o } = await appel(n, "GET", "directory/token-keys");
  if (o.v !== 1 || typeof o.emetteur !== "string" || !Array.isArray(o.cles)) throw invalide();
  const cles = (o.cles as unknown[]).flatMap((c): CleJetons[] => {
    if (typeof c !== "object" || c === null) throw invalide();
    const x = c as Obj;
    if (typeof x.jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.jour) || typeof x.sorte !== "string") throw invalide();
    if (x.sorte !== "recherche" && x.sorte !== "demande") return [];
    return [{ jour: Date.parse(x.jour + "T00:00:00Z") / JOUR_MS, sorte: x.sorte, spki: octets(x, "spki"), sig: octets(x, "sig", 64) }];
  });
  return { emetteur: o.emetteur, cles };
}

/** Signatures aveugles (session) des demandes de jetons, dans l'ordre. */
export async function emettreJetons(n: Net, session: Readonly<Record<string, string>>, req: Record<Sorte, Uint8Array[]>): Promise<Record<Sorte, Bytes[]>> {
  const { o } = await appel(n, "POST", "directory/tokens", { session, body: { recherche: req.recherche.map(b64), demande: req.demande.map(b64) } });
  const lire = (k: Sorte) => {
    const l = o[k];
    if (!Array.isArray(l) || l.length !== req[k].length) throw invalide();
    return l.map((v) => dec(v));
  };
  return { recherche: lire("recherche"), demande: lire("demande") };
}

/** Fiche de la réponse ; `kp` : la réponse porte un KeyPackage (clé par boîte), sinon il est refusé. */
function fiche({ o, r }: { o: Obj; r: Response }, kp: boolean): Fiche | null {
  if (o.trouve === false) return null;
  if (o.trouve !== true || "kp" in o !== kp) throw invalide();
  const jourCle = o.jour_cle;
  if (typeof jourCle !== "number" || !Number.isInteger(jourCle) || jourCle < 0 || jourCle >= 2 ** 32) throw invalide();
  return { ik: octets(o, "ik", 32), cleDemandes: octets(o, "cle_demandes"), jourCle, certCle: octets(o, "cert_cle", 64), boite: octets(o, "boite", 16), jour: jourDe(r) };
}

/** Fenêtre de recherche (sans session, jeton de recherche) : 2 min de suggestions et de recherches. */
export async function ouvrirFenetre(n: Net, jeton: Uint8Array): Promise<Bytes> {
  return octets((await appel(n, "POST", "directory/window", { body: { jeton: b64(jeton) } })).o, "fenetre", 16);
}

/** Recherche par pseudo (sans session, dans une fenêtre) ; null : personne. */
export async function rechercher(n: Net, pseudo: string, fenetre: Uint8Array): Promise<Fiche | null> {
  const body: Obj = { pseudo, fenetre: b64(fenetre) };
  return fiche(await appel(n, "POST", "directory/search", { body }), false);
}

/** Suggestions (sans session, dans une fenêtre) : 5 pseudos au plus de comptes « trouvables ». */
export async function suggerer(n: Net, debut: string, fenetre: Uint8Array): Promise<string[]> {
  const { o } = await appel(n, "POST", "directory/suggest", { body: { debut, fenetre: b64(fenetre) } });
  if (!Array.isArray(o.pseudos) || o.pseudos.some((p) => typeof p !== "string")) throw invalide();
  return o.pseudos as string[];
}

/**
 * Fiche et KeyPackage par la boîte de demandes (sans session, jeton de demande), sur invitation : le
 * jeton du QR affiché, ou le nom ; null : boîte inconnue, QR qui n'est plus affiché, autre nom.
 */
export async function cleParBoite(n: Net, boite: Uint8Array, par: { qr: Uint8Array } | { pseudo: string }, jeton: Uint8Array): Promise<FicheKp | null> {
  const invitation = "qr" in par ? { qr: b64(par.qr) } : par;
  const x = await appel(n, "POST", `requests/${b64(boite)}/key`, { body: { jeton: b64(jeton), ...invitation } });
  const f = fiche(x, true);
  return f && { ...f, kp: octets(x.o, "kp") };
}

/** QR affiché : son jeton remplace celui du précédent, pour dix minutes (sans session, preuve `s_boite`). */
export async function poserQr(n: Net, boite: Uint8Array, sBoite: Uint8Array, jeton: Uint8Array): Promise<void> {
  await appel(n, "POST", `requests/${b64(boite)}/qr`, { body: { s_boite: b64(sBoite), qr: b64(jeton) } });
}

/** Dépôt d'une demande scellée (sans session, jeton de demande). */
export async function deposer(n: Net, boite: Uint8Array, demande: Uint8Array, jeton: Uint8Array): Promise<void> {
  await appel(n, "POST", `requests/${b64(boite)}`, { brut: demande, jeton });
}

/**
 * Dépôts rendus au plus par relevé (annuaire.LotDemandes) ; lot plein : relever après son dernier.
 * Plus de 32 dépôts, ou dernier dépôt pas après `apres` : `reponse_invalide`.
 */
export const LOT_DEMANDES = 32;

/**
 * Lot de dépôts de la boîte après le dépôt `apres` (jour, numéro), avec leur jour de dépôt
 * (preuve `s_boite`, sans session) et jour du serveur.
 */
export async function relever(
  n: Net,
  boite: Uint8Array,
  sBoite: Uint8Array,
  apres?: { jour: number; n: number },
): Promise<{ depots: { n: number; demande: Bytes; jour: number }[]; jour: number }> {
  const { o, r } = await appel(n, "POST", `requests/${b64(boite)}/read`, { body: { s_boite: b64(sBoite), apres } });
  if (!Array.isArray(o.demandes)) throw invalide();
  const depots = (o.demandes as unknown[]).map((d) => {
    if (typeof d !== "object" || d === null) throw invalide();
    const x = d as Obj;
    if (!Number.isSafeInteger(x.n) || !Number.isSafeInteger(x.jour) || (x.jour as number) < 0 || (x.jour as number) > 0xffff_ffff) throw invalide();
    return { n: x.n as number, demande: octets(x, "demande"), jour: x.jour as number };
  });
  const z = depots[depots.length - 1];
  if (depots.length > LOT_DEMANDES || (apres && z && (z.jour < apres.jour || (z.jour === apres.jour && z.n <= apres.n)))) throw invalide();
  return { depots, jour: jourDe(r) };
}

/** Efface des dépôts relevés (preuve `s_boite`, sans session). */
export async function acquitter(n: Net, boite: Uint8Array, sBoite: Uint8Array, ns: number[]): Promise<void> {
  await appel(n, "POST", `requests/${b64(boite)}/ack`, { body: { s_boite: b64(sBoite), n: ns } });
}
