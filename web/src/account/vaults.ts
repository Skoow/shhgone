// Les deux coffres du compte (conception compte §21.2, §21.5, §37.2 ; serveur : compte/coffres.go).
// Forme commune, prouvée par engine/vectors/compte-v3.json : « SHH-ACCT1 » (privé, clé K_prive tirée
// de K_compte) ou « SHH-PROF1 » (profil, clé K_profil tirée elle aussi de K_compte : plus de
// séquestre, le serveur ne lit ni l'un ni l'autre) (9) ‖ gen (8, gros-boutiste) ‖ nonce (12) ‖
// AES-256-GCM(clé, nonce, clair, AD = en-tête ‖ h ‖ gen) ; clair = longueur (4) ‖ JSON ‖ zéros,
// au plus petit palier de 4, 16, 64 ou 256 Kio qui le contient.
// - Coffre de profil : pseudo, photo (≤ 64 Ko), langue, réglages, pass, photos des identités
//   ajoutées (apps) ; RIEN d'autre (aucune clé, aucun lien). Le serveur ne peut pas l'ouvrir (séquestre retiré le 22 novembre) ; règle
//   gardée par prudence : rien de secret n'y va. JSON strict `v: 1` ; une version inconnue n'est
//   ni lue ni réécrite (coffre_version : on n'écrase pas un format plus récent).
// - Coffre privé : listes salons, recus, rejoints, envois (entrées à `id` unique ; leur contenu
//   est fixé avec l'historique de l'appareil).
// - Écriture : `if_gen` = gen connu, coffre scellé avec gen + 1 ; 409 → relecture du coffre du
//   serveur, les modifications en attente sont rejouées dessus (fusion), nouvel essai (3 au plus).
//   Un gen plus petit que le plus grand vu est refusé (coffre_recule : retour en arrière du
//   serveur ou rejeu d'un vieux coffre).
import { CompteError } from "./api";
import { b64u, concat, unb64u, utf8 } from "../engine/pure";

type Bytes = Uint8Array<ArrayBuffer>;
export type Sorte = "profil" | "prive";
export const PALIERS = [4096, 16384, 65536, 262144] as const;
const MAGIE: Record<Sorte, string> = { profil: "SHH-PROF1", prive: "SHH-ACCT1" };
const ENTETE = 17;
const SURCOUT = ENTETE + 12 + 16;
/** Photo de profil : 64 Ko au plus (256 × 256, ré-encodée sur l'appareil, salon v3 §7.2). */
export const PHOTO_MAX = 65536;

const illisible = () => new Error("coffre_illisible");

function genOctets(gen: number): Bytes {
  if (!Number.isSafeInteger(gen) || gen < 0) throw new Error("gen_invalide");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(gen));
  return b;
}
const ad = (sorte: Sorte, h: Uint8Array, gen: Bytes) => concat(utf8(MAGIE[sorte]), h, gen);

/** Coffre scellé ; `nonce` seulement pour les vecteurs. JSON trop grand : coffre_trop_grand. */
export async function sceller(sorte: Sorte, cle: CryptoKey, h: Uint8Array, gen: number, json: Uint8Array, nonce?: Uint8Array): Promise<Bytes> {
  const palier = PALIERS.find((p) => 4 + json.length <= p);
  if (palier === undefined) throw new Error("coffre_trop_grand");
  const clair = new Uint8Array(palier);
  new DataView(clair.buffer).setUint32(0, json.length);
  clair.set(json, 4);
  const g = genOctets(gen);
  const iv = (nonce ?? crypto.getRandomValues(new Uint8Array(12))) as Bytes;
  try {
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad(sorte, h, g) }, cle, clair));
    return concat(utf8(MAGIE[sorte]), g, iv, ct);
  } finally {
    clair.fill(0);
  }
}

/** JSON du coffre, s'il porte exactement `gen` (celui que donne le serveur) ; sinon coffre_illisible. */
export async function ouvrir(sorte: Sorte, cle: CryptoKey, h: Uint8Array, blob: Uint8Array, gen: number): Promise<Bytes> {
  if (!PALIERS.some((p) => blob.length === p + SURCOUT)) throw illisible();
  const g = genOctets(gen);
  if (new TextDecoder().decode(blob.slice(0, 9)) !== MAGIE[sorte] || !blob.slice(9, 17).every((x, i) => x === g[i])) throw illisible();
  let pt: Bytes;
  try {
    pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.slice(17, 29), additionalData: ad(sorte, h, g) }, cle, blob.slice(29)));
  } catch {
    throw illisible();
  }
  try {
    const n = new DataView(pt.buffer).getUint32(0);
    if (n > pt.length - 4 || !pt.subarray(4 + n).every((x) => x === 0)) throw illisible();
    return pt.slice(4, 4 + n);
  } finally {
    pt.fill(0);
  }
}

// --- Contenu ---------------------------------------------------------------------------------

/**
 * Réglages du compte (§21.15.4 ; ceux de l'appareil seul n'y sont pas).
 * `garder_salons` et `garder_recus` (« Garder les liens que j'ouvre ») retirés avec l'historique
 * local des liens (25 novembre, spec §33) : un coffre ancien qui les porte est lu sans erreur
 * (champ inconnu ignoré) et réécrit sans eux.
 */
// `proposer_profil` : plus de réglage depuis le 2 décembre (D42-65 : pseudo et photo toujours
// proposés dans les salons) ; toujours écrit `true` (forme du coffre inchangée, vecteurs communs
// compte-v3.json et apps, D42-20) ; une valeur `false` d'un ancien coffre est lue sans effet.
// `theme` (5 décembre, UI §3.4) : thème clair ou sombre choisi par le bouton soleil et lune ;
// absent = suivre le réglage de l'appareil. Écrit seulement s'il est choisi : un profil sans choix
// garde exactement sa forme d'avant (vecteurs compte-v3.json, apps D42-20) ; une valeur inconnue
// d'une version future est lue comme absente.
// `verrou` (16 décembre, décision du propriétaire) : verrou d'ouverture de l'app, `{ actif, delai }`
// (délai en ms, l'un de DELAIS_VERROU) ; il suit la personne sur un nouvel appareil. Écrit
// seulement s'il est choisi ; absent = actif, 5 min ; un délai inconnu d'une version future est lu
// comme absent (le sens sûr).
export type Reglages = { proposerProfil: boolean; theme?: ThemeCompte; verrou?: ReglageVerrou };
export const DELAIS_VERROU = [0, 60_000, 300_000, 900_000, 3_600_000] as const;
export const DELAI_DEFAUT = 300_000;
export type ReglageVerrou = { actif: boolean; delai: number };
export const VERROU_DEFAUT: ReglageVerrou = { actif: true, delai: DELAI_DEFAUT };
/** Réglage lu (coffre, cache de l'appareil) : null si la forme est fausse ; délai inconnu : défaut. */
export function lireVerrou(v: unknown): ReglageVerrou | null {
  if (!isObj(v) || typeof v.actif !== "boolean" || typeof v.delai !== "number") return null;
  return (DELAIS_VERROU as readonly number[]).includes(v.delai) ? { actif: v.actif, delai: v.delai } : VERROU_DEFAUT;
}
export type ThemeCompte = "light" | "dark";
const THEMES: readonly string[] = ["light", "dark"];
export const REGLAGES_DEFAUT: Reglages = { proposerProfil: true };

export type Profil = {
  pseudo: string;
  photo: Uint8Array | null;
  langue: string;
  reglages: Reglages;
  pass: string | null;
  /** Champs inconnus de la racine, réécrits en dernier (dont `identites`, photos des identités ajoutées des apps). */
  inconnus?: Record<string, unknown>;
};
const CONNUS_PROFIL: readonly string[] = ["v", "pseudo", "photo", "langue", "reglages", "pass"];

/**
 * Entrée d'une liste du coffre privé. Les quatre listes (salons, recus, rejoints, envois) venaient
 * de l'historique local des liens, retiré le 25 novembre (spec §33) ; elles servent de nouveau
 * (envois, salons : D42-30 ; rejoints : D42-69 ; recus : D42-75), contenu fixé par account/sync.ts,
 * forme du coffre inchangée ; une entrée d'un ancien format est retirée à l'ouverture.
 */
export type EntreePrivee = { id: string } & Record<string, unknown>;
/**
 * `pass` (conception du paiement §6.2, DP-8) : pass des offres payantes, dans le coffre PRIVÉ
 * (ouvert par une passkey ou la clé de récupération, comme le profil) ; écrit seulement s'il
 * en existe (un coffre sans pass garde exactement sa forme d'avant, vecteurs compte-v3.json).
 */
/**
 * `cleVerifiee` (rappel des 6 mois, 28 novembre) : mois (« AAAA-MM ») de la dernière preuve que la
 * personne a sa clé de récupération (inscription, clé retapée, nouvelle clé). Au mois près, dans
 * le coffre PRIVÉ (illisible par le serveur), écrit seulement s'il est connu : un coffre sans lui
 * garde sa forme d'avant (vecteurs compte-v3.json).
 */
/**
 * Messagerie, étape 1 (conception messagerie 2026-12-14 §5, §6) : champs du coffre PRIVÉ, tous
 * facultatifs, écrits seulement s'ils existent (listes : seulement non vides, comme `pass`) : un
 * coffre sans eux garde exactement sa forme d'avant (`v: 1`). Jamais envoyés en clair au serveur.
 * - `identite` : graine de la clé d'identité Ed25519 (32 octets, hex minuscule) ; SECRET.
 * - `contacts` : `ik` (hex, unique), `pseudo` (tel que vu à l'acceptation), `verifie` (vérifié
 *   en personne : QR scanné ou code de sécurité comparé), `depuis` (jour du serveur, jours depuis
 *   le 1er janvier 1970 UTC, jamais l'horloge de l'appareil).
 * - `refuses`, `bloques` : `ik` (hex, uniques) ; jugés sur l'appareil seulement.
 * - `boite` : `s_boite` (32 octets, hex), secret de la boîte de demandes.
 * - `qr` : secret du QR en cours (16 octets, hex), à usage unique.
 * - `entree` : dernière entrée d'annuaire signée reçue du serveur (octets du moteur, hex).
 * - `niveau` : niveau de l'entrée d'annuaire (« trouvable » ou « introuvable ») choisi par la
 *   personne ; l'entrée est réécrite avec lui, jamais avec l'état d'un onglet.
 * Messagerie, étape 2 (plan du transport, décision 24 ; JSON `{ ik, s_conv }`) :
 * - `conversations` : `ik` de l'autre (hex, unique) et `S_conv` (32 octets, hex) ; SECRET. Écrit
 *   avant tout dépôt dans la boîte : retour par le point de reprise quand l'état de l'appareil
 *   est perdu.
 * - `appareil` : identité d'appareil exportée avant ses KeyPackages (clé d'appareil et certificat,
 *   hex, 4 096 octets au plus) ; SECRET. `revenir` exige la même clé d'appareil.
 * Apps (25 décembre 2026) :
 * - `bloquePar` (JSON `bloque_par`) : `ik` (hex, uniques) des comptes qui nous ont bloqués (mention
 *   « Tu as été bloqué » des apps) ; le site ne s'en sert pas, il le relit et le réécrit sans le
 *   perdre, après `demandes`, seulement s'il n'est pas vide.
 * - `scannes` : `ik` (hex, uniques) qui ont prouvé avoir scanné notre QR, pas encore acceptés ni refusés :
 *   la preuve a été jugée, puis le QR changé (D42-214) ; écrit après `bloque_par`.
 * - `bloquesInfos` (JSON `bloques_infos`) : pour la page « Personnes bloquées » des apps, `ik` (hex,
 *   unique), `pseudo` (nom de compte), `nom` (nom affiché), `depuis` (jour du serveur), ces quatre
 *   champs exactement ; un bloqué peut ne pas en avoir. Le site ne s'en sert pas, il le relit et le
 *   réécrit sans le perdre, après `scannes`, seulement s'il n'est pas vide.
 */
export type BloqueInfo = { ik: string; pseudo: string; nom: string; depuis: number };
export type Contact = { ik: string; pseudo: string; verifie: boolean; depuis: number };
export type ConversationCoffre = { ik: string; sConv: string };
export type CoffrePrive = {
  salons: EntreePrivee[];
  recus: EntreePrivee[];
  rejoints: EntreePrivee[];
  envois: EntreePrivee[];
  pass?: EntreePrivee[];
  cleVerifiee?: string;
  identite?: string;
  contacts?: Contact[];
  refuses?: string[];
  bloques?: string[];
  boite?: string;
  qr?: string;
  entree?: string;
  niveau?: Niveau;
  conversations?: ConversationCoffre[];
  appareil?: string;
  /** Trousseau des clés de demandes (état du moteur, hex) : la clé courante et les anciennes encore gardées. */
  demandes?: string;
  bloquePar?: string[];
  scannes?: string[];
  bloquesInfos?: BloqueInfo[];
  /** Champs inconnus de la racine (version plus récente), réécrits en dernier. */
  inconnus?: Record<string, unknown>;
};
/** Mois « AAAA-MM » valide (2000 à 2999). */
export const MOIS_CLE = /^2\d{3}-(0[1-9]|1[0-2])$/;
const LISTES = ["salons", "recus", "rejoints", "envois"] as const;
/** Hex minuscule de 32 et de 16 octets exactement. */
const HEX32 = /^[0-9a-f]{64}$/;
const HEX16 = /^[0-9a-f]{32}$/;
/** Entrée d'annuaire signée : 1 + 1 à 64 + 32 + 4 + 64 octets (engine/salon/src/demande.rs). */
const ENTREE = /^(?:[0-9a-f]{2}){102,165}$/;
const JOUR_MAX = 2 ** 32 - 1;
/** Niveau d'une entrée d'annuaire (e2e/client/api.ts, Niveau). */
export type Niveau = "trouvable" | "introuvable";
const NIVEAUX: readonly string[] = ["trouvable", "introuvable"];

/** Liste d'`ik` (hex de 32 octets) sans doublon, sinon `null`. */
function iks(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !HEX32.test(x)) || new Set(v).size !== v.length) return null;
  return v as string[];
}

function bloquesInfos(v: unknown): BloqueInfo[] | null {
  if (!Array.isArray(v)) return null;
  const vus = new Set<string>();
  const out: BloqueInfo[] = [];
  for (const b of v) {
    if (!isObj(b) || Object.keys(b).length !== 4 || typeof b.ik !== "string" || !HEX32.test(b.ik) || vus.has(b.ik)) return null;
    if (typeof b.pseudo !== "string" || typeof b.nom !== "string") return null;
    if (!Number.isSafeInteger(b.depuis) || (b.depuis as number) < 0 || (b.depuis as number) > JOUR_MAX) return null;
    vus.add(b.ik);
    out.push({ ik: b.ik, pseudo: b.pseudo, nom: b.nom, depuis: b.depuis as number });
  }
  return out;
}

function contacts(v: unknown): Contact[] | null {
  if (!Array.isArray(v)) return null;
  const vus = new Set<string>();
  for (const c of v) {
    if (!isObj(c) || typeof c.ik !== "string" || !HEX32.test(c.ik) || vus.has(c.ik)) return null;
    if (typeof c.pseudo !== "string" || typeof c.verifie !== "boolean") return null;
    if (!Number.isSafeInteger(c.depuis) || (c.depuis as number) < 0 || (c.depuis as number) > JOUR_MAX) return null;
    vus.add(c.ik);
  }
  // Champs inconnus d'un contact (version future) gardés tels quels, comme les entrées des listes.
  return v as Contact[];
}

/** Conversations lues (JSON `s_conv`) ou à écrire (`sConv`) : `ik` unique, hex de 32 octets ; sinon `null`. */
function conversations(v: unknown, cle: "s_conv" | "sConv"): ConversationCoffre[] | null {
  if (!Array.isArray(v)) return null;
  const vus = new Set<string>();
  const out: ConversationCoffre[] = [];
  for (const c of v) {
    if (!isObj(c) || Object.keys(c).length !== 2 || typeof c.ik !== "string" || !HEX32.test(c.ik) || vus.has(c.ik)) return null;
    const s = c[cle];
    if (typeof s !== "string" || !HEX32.test(s)) return null;
    vus.add(c.ik);
    out.push({ ik: c.ik, sConv: s });
  }
  return out;
}

/**
 * Champs de la messagerie, dans l'ordre d'écriture : nom dans le JSON, lecteur (null : refus), liste
 * (vide : non écrite), et forme JSON si elle diffère.
 */
const MESSAGERIE = [
  ["identite", (v: unknown) => (typeof v === "string" && HEX32.test(v) ? v : null), false],
  ["contacts", contacts, true],
  ["refuses", iks, true],
  ["bloques", iks, true],
  ["boite", (v: unknown) => (typeof v === "string" && HEX32.test(v) ? v : null), false],
  ["qr", (v: unknown) => (typeof v === "string" && HEX16.test(v) ? v : null), false],
  ["entree", (v: unknown) => (typeof v === "string" && ENTREE.test(v) ? v : null), false],
  ["niveau", (v: unknown) => (typeof v === "string" && NIVEAUX.includes(v) ? (v as Niveau) : null), false],
  ["conversations", (v: unknown) => conversations(v, "s_conv"), true, (v: unknown) => conversations(v, "sConv")?.map((c) => ({ ik: c.ik, s_conv: c.sConv })) ?? null],
  ["appareil", (v: unknown) => (typeof v === "string" && /^(?:[0-9a-f]{2}){1,4096}$/.test(v) ? v : null), false],
  // 2 + 40 par clé, 255 clés au plus (engine/salon/src/demande.rs, Trousseau).
  ["demandes", (v: unknown) => (typeof v === "string" && /^[0-9a-f]{4}(?:[0-9a-f]{80}){1,255}$/.test(v) ? v : null), false],
] as const satisfies readonly (readonly [keyof CoffrePrive, (v: unknown) => unknown, boolean, ((v: unknown) => unknown)?])[];

const CONNUS: readonly string[] = ["v", ...LISTES, "pass", "cle_verifiee", ...MESSAGERIE.map(([k]) => k), "bloque_par", "scannes", "bloques_infos"];

export const priveVide = (): CoffrePrive => ({ salons: [], recus: [], rejoints: [], envois: [] });

const LANGUES = ["fr", "en"];
const enc = (v: unknown) => utf8(JSON.stringify(v));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function lireJson(b: Uint8Array): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b));
  } catch {
    throw illisible();
  }
  if (!isObj(v)) throw illisible();
  if (v.v !== 1) throw new Error(Number.isSafeInteger(v.v) ? "coffre_version" : "coffre_illisible");
  return v;
}

/** `{ inconnus }` : champs de la racine hors de `connus` ; `{}` s'il n'y en a pas. */
function inconnusDe(o: Record<string, unknown>, connus: readonly string[]): { inconnus?: Record<string, unknown> } {
  const l = Object.entries(o).filter(([k]) => !connus.includes(k));
  return l.length > 0 ? { inconnus: Object.fromEntries(l) } : {};
}

/** JSON du coffre de profil : v, pseudo, photo, langue, reglages (proposer_profil, theme et verrou s'ils sont choisis), pass, puis les champs inconnus. */
export function profilEnJson(p: Profil): Bytes {
  if (typeof p.pseudo !== "string" || p.pseudo === "" || !LANGUES.includes(p.langue)) throw new Error("profil_invalide");
  if (p.photo !== null && p.photo.length > PHOTO_MAX) throw new Error("photo_trop_grande");
  const reglages: Record<string, unknown> = { proposer_profil: true };
  if (p.reglages.theme !== undefined && THEMES.includes(p.reglages.theme)) reglages.theme = p.reglages.theme;
  if (p.reglages.verrou !== undefined) {
    const v = lireVerrou(p.reglages.verrou);
    if (v === null) throw new Error("profil_invalide");
    reglages.verrou = { actif: v.actif, delai: v.delai };
  }
  return enc({
    v: 1,
    pseudo: p.pseudo,
    photo: p.photo === null ? null : b64u(p.photo as Bytes),
    langue: p.langue,
    reglages,
    pass: typeof p.pass === "string" ? p.pass : null,
    ...p.inconnus,
  });
}

/** Coffre de profil lu ; champs facultatifs absents : valeurs par défaut ; champs inconnus de la racine gardés, ceux de `reglages` ignorés. */
export function profilDeJson(b: Uint8Array): Profil {
  const o = lireJson(b);
  if (typeof o.pseudo !== "string" || o.pseudo === "" || typeof o.langue !== "string" || !LANGUES.includes(o.langue)) throw illisible();
  let photo: Uint8Array | null = null;
  if (o.photo !== undefined && o.photo !== null) {
    if (typeof o.photo !== "string") throw illisible();
    try {
      photo = unb64u(o.photo);
    } catch {
      throw illisible();
    }
    if (photo.length > PHOTO_MAX) throw illisible();
  }
  const r = o.reglages === undefined ? {} : o.reglages;
  if (!isObj(r)) throw illisible();
  const bool = (k: string, d: boolean) => {
    if (r[k] === undefined) return d;
    if (typeof r[k] !== "boolean") throw illisible();
    return r[k] as boolean;
  };
  if (r.theme !== undefined && typeof r.theme !== "string") throw illisible();
  const theme = typeof r.theme === "string" && THEMES.includes(r.theme) ? (r.theme as ThemeCompte) : undefined;
  const verrou = r.verrou === undefined ? undefined : lireVerrou(r.verrou);
  if (verrou === null) throw illisible();
  if (o.pass !== undefined && o.pass !== null && typeof o.pass !== "string") throw illisible();
  return {
    pseudo: o.pseudo,
    photo,
    langue: o.langue,
    reglages: { proposerProfil: bool("proposer_profil", true), ...(theme && { theme }), ...(verrou && { verrou }) },
    pass: typeof o.pass === "string" ? o.pass : null,
    ...inconnusDe(o, CONNUS_PROFIL),
  };
}

function liste(v: unknown): EntreePrivee[] {
  if (!Array.isArray(v)) throw illisible();
  const ids = new Set<string>();
  for (const e of v) {
    if (!isObj(e) || typeof e.id !== "string" || e.id === "" || ids.has(e.id)) throw illisible();
    ids.add(e.id);
  }
  return v as EntreePrivee[];
}

export function priveEnJson(p: CoffrePrive): Bytes {
  const o: Record<string, unknown> = { v: 1, salons: liste(p.salons), recus: liste(p.recus), rejoints: liste(p.rejoints), envois: liste(p.envois) };
  if (p.pass !== undefined && p.pass.length > 0) o.pass = liste(p.pass);
  if (p.cleVerifiee !== undefined) {
    if (!MOIS_CLE.test(p.cleVerifiee)) throw new Error("coffre_invalide");
    o.cle_verifiee = p.cleVerifiee;
  }
  for (const [k, lire, estListe, enJson] of MESSAGERIE) {
    const v = p[k];
    // Liste vide : non écrite, comme `pass` (le coffre garde sa forme d'avant).
    if (v === undefined || (estListe && (v as unknown[]).length === 0)) continue;
    const lu = (enJson ?? lire)(v);
    if (lu === null) throw new Error("coffre_invalide");
    o[k] = lu;
  }
  if (p.bloquePar !== undefined && p.bloquePar.length > 0) {
    const l = iks(p.bloquePar);
    if (l === null) throw new Error("coffre_invalide");
    o.bloque_par = l;
  }
  if (p.scannes !== undefined && p.scannes.length > 0) {
    const l = iks(p.scannes);
    if (l === null) throw new Error("coffre_invalide");
    o.scannes = l;
  }
  if (p.bloquesInfos !== undefined && p.bloquesInfos.length > 0) {
    const l = bloquesInfos(p.bloquesInfos);
    if (l === null) throw new Error("coffre_invalide");
    o.bloques_infos = l;
  }
  return enc({ ...o, ...p.inconnus });
}

export function priveDeJson(b: Uint8Array): CoffrePrive {
  const o = lireJson(b);
  const out = priveVide();
  for (const k of LISTES) out[k] = liste(o[k]);
  if (o.pass !== undefined) out.pass = liste(o.pass);
  if (o.cle_verifiee !== undefined) {
    if (typeof o.cle_verifiee !== "string" || !MOIS_CLE.test(o.cle_verifiee)) throw illisible();
    out.cleVerifiee = o.cle_verifiee;
  }
  for (const [k, lire] of MESSAGERIE) {
    if (o[k] === undefined) continue;
    const lu = lire(o[k]);
    if (lu === null) throw illisible();
    (out as Record<string, unknown>)[k] = lu;
  }
  if (o.bloque_par !== undefined) {
    const l = iks(o.bloque_par);
    if (l === null) throw illisible();
    out.bloquePar = l;
  }
  if (o.scannes !== undefined) {
    const l = iks(o.scannes);
    if (l === null) throw illisible();
    out.scannes = l;
  }
  if (o.bloques_infos !== undefined) {
    const l = bloquesInfos(o.bloques_infos);
    if (l === null) throw illisible();
    out.bloquesInfos = l;
  }
  return { ...out, ...inconnusDe(o, CONNUS) };
}

// --- Écritures avec fusion -------------------------------------------------------------------

/** Accès au coffre du serveur (api.ts), pour une session. */
export type Transport = {
  lire(): Promise<{ blob: Uint8Array; gen: number }>;
  /** Nouveau gen ; 409 : CompteError("conflict") avec le gen du serveur. */
  ecrire(ifGen: number, blob: Bytes): Promise<number>;
};

export type Coffre<T> = {
  readonly valeur: T;
  readonly gen: number;
  /** Applique `patch` au contenu courant et l'écrit ; sur 409, relit et rejoue `patch`. */
  ecrire(patch: (v: T) => T): Promise<T>;
  /** Relit le coffre du serveur (gen plus petit que le plus grand vu : coffre_recule). */
  relire(): Promise<T>;
};

const ESSAIS = 3;

export function creerCoffre<T>(o: {
  sorte: Sorte;
  cle: CryptoKey;
  h: Uint8Array;
  transport: Transport;
  versJson: (v: T) => Bytes;
  deJson: (b: Uint8Array) => T;
  valeur: T;
  gen: number;
  /**
   * Gen authentifié (coffre déchiffré, ou écriture acceptée) plus grand que le plus grand vu :
   * la session le retient sur l'appareil AVANT que la valeur serve (D42-43 ; campagne d'essais du
   * 6 décembre, COMPTE-1 et 2 : un coffre plus ancien rendu plus tard est refusé, jamais fusionné).
   */
  surGen?: (g: number) => Promise<void>;
}): Coffre<T> {
  let valeur = o.valeur;
  let gen = o.gen;
  /** Plus grand gen vu (lu ou écrit) : jamais moins. */
  let vu = o.gen;
  const verifier = (g: number) => {
    if (g < vu) throw new Error("coffre_recule");
  };
  const voir = async (g: number) => {
    verifier(g);
    if (g > vu) {
      vu = g;
      await o.surGen?.(g);
    }
  };
  // L'une après l'autre : une lecture qui croise une écriture d'ici passerait pour un retour en arrière.
  let file: Promise<unknown> = Promise.resolve();
  const enFile = <R>(f: () => Promise<R>): Promise<R> => {
    const p = file.then(f);
    file = p.catch(() => undefined);
    return p;
  };
  async function lire(): Promise<T> {
    const r = await o.transport.lire();
    verifier(r.gen);
    // Retenu seulement une fois le coffre déchiffré : un gen inventé par le serveur (non
    // authentifié) ne bloque jamais l'appareil.
    const v = o.deJson(await ouvrir(o.sorte, o.cle, o.h, r.blob, r.gen));
    await voir(r.gen);
    valeur = v;
    gen = r.gen;
    return v;
  }
  return {
    get valeur() {
      return valeur;
    },
    get gen() {
      return gen;
    },
    relire: () => enFile(lire),
    ecrire: (patch) =>
      enFile(async () => {
        for (let i = 0; ; i++) {
          const next = patch(valeur);
          const blob = await sceller(o.sorte, o.cle, o.h, gen + 1, o.versJson(next));
          try {
            const g = await o.transport.ecrire(gen, blob);
            if (g !== gen + 1) throw new Error("reponse_invalide");
            await voir(g);
            valeur = next;
            gen = g;
            return next;
          } catch (e) {
            if (!(e instanceof CompteError && e.status === 409 && e.code === "conflict") || i + 1 >= ESSAIS) throw e;
            if (e.gen !== undefined) verifier(e.gen);
            await lire();
          }
        }
      }),
  };
}
