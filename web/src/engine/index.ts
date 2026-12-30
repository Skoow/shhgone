// Interface du moteur pour le site (spec moteur §6) : mêmes noms, signatures et erreurs que
// l'ancien moteur TypeScript (web/src/crypto/, web/src/transfer/link.ts, supprimés depuis).
// Changements de types inévitables (spec §6) : K_contenu, K_env, la graine R et la graine k d'un
// élément sont des poignées opaques du moteur, jamais des octets en JavaScript.
//
// - Ce que le site appelle de façon synchrone avant le chargement du moteur (constantes,
//   géométrie, base64url, origine, forme des liens, mot de passe généré) vit dans pure.ts, prouvé
//   égal au moteur sur les vecteurs communs (pure.test.ts).
// - Tout ce qui touche une clé passe par le moteur, chargé une fois au premier besoin
//   (loadEngine : fichier vérifié par son empreinte ; échec → Error("reseau")).
// - Panique du moteur (un bogue : aucune entrée ne doit en provoquer) : les opérations en cours
//   sont rejetées par Error("paquet_corrompu"), et une instance neuve est faite au prochain appel.
//   Les codes propres au moteur, inconnus de l'interface (aleatoire_indisponible,
//   chiffrement_echec, entree_invalide), deviennent paquet_corrompu à l'ouverture ; à l'envoi, ils
//   restent des erreurs inattendues (écran « erreur d'envoi » générique, flows/send.svelte.ts).
//   argon2_echec (mémoire refusée) reste tel quel : l'écran d'ouverture le dit.
import { passwordKey as kdfOpen, passwordKeyForCreate as kdfCreate } from "./argon2";
import { loadEngine, resetEngine, type Engine } from "./load";
import type { JsAccessKeys, JsContentKeys, JsElementSealer, JsReader, JsSeed } from "./pkg/shhdrop_wasm.js";
import { type KAcces, type KdfParams, type KeepTtl, type KLien, type KMdp, type KPreuve, type Manifest, type ManifestClean, type Palier, type Piece, PREVIEW_MAX, type Rights, type SGestion, utf8 } from "./pure";

export * from "./pure";
export { loadEngine } from "./load";

// --- Chargement, panique ------------------------------------------------------------------------

const STALE = "Invalid stale object from previous Wasm instance";
/** Codes propres au moteur, que l'interface ne connaît pas : à l'ouverture, paquet_corrompu. */
const ENGINE_ONLY = new Set(["aleatoire_indisponible", "chiffrement_echec", "entree_invalide"]);

let broken = false;
/**
 * Génération de l'instance : +1 à chaque instance neuve (après une panique). Les numéros de
 * scelleurs repartent de 1 dans une instance neuve : un scelleur d'une génération passée ne doit
 * jamais désigner celui, de même numéro, d'une autre (sealFinal le refuse).
 */
let gen = 0;
let armed: Engine["wasm"] | undefined;
/** Rejets des opérations du moteur en cours, appelés sur une panique. */
const pending = new Set<(e: Error) => void>();

const corrupt = () => new Error("paquet_corrompu");

function onPanic(): void {
  broken = true;
  for (const r of [...pending]) r(corrupt());
  pending.clear();
}

/** Le moteur chargé ; après une panique, une instance neuve du même module (une fois). */
async function engine(): Promise<Engine> {
  const e = await loadEngine();
  if (broken) {
    broken = false;
    resetEngine(e);
    gen++;
    armed = undefined;
  }
  if (armed !== e.wasm) {
    e.wasm.setPanicHandler(onPanic);
    armed = e.wasm;
  }
  return e;
}

/** Panique (RuntimeError) ou objet d'une instance remplacée : paquet_corrompu. */
function fault(x: unknown): unknown {
  if (x instanceof WebAssembly.RuntimeError) {
    broken = true;
    return corrupt();
  }
  if (x instanceof Error && x.message === STALE) return corrupt();
  return x;
}

/** Erreur d'ouverture : en plus, les codes propres au moteur deviennent paquet_corrompu. */
function openFault(x: unknown): unknown {
  const e = fault(x);
  return e instanceof Error && ENGINE_ONLY.has(e.message) ? corrupt() : e;
}

/**
 * Appel du moteur (synchrone ou non), suivi : une panique (même survenue dans une autre opération
 * asynchrone) le rejette par paquet_corrompu.
 */
function call<T>(f: () => T | Promise<T>, map: (x: unknown) => unknown = fault): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // Instance arrêtée par une panique : plus aucun appel dedans (engine() en refait une).
    if (broken) {
      reject(corrupt());
      return;
    }
    const r = (e: Error) => reject(e);
    pending.add(r);
    let p: Promise<T>;
    try {
      p = Promise.resolve(f());
    } catch (x) {
      pending.delete(r);
      reject(map(x));
      return;
    }
    p.then(
      (v) => {
        pending.delete(r);
        resolve(v);
      },
      (x: unknown) => {
        pending.delete(r);
        reject(map(x));
      },
    );
  });
}

/** Le moteur chargé, puis `f` suivi par `call`. */
async function run<T>(f: (e: Engine) => T | Promise<T>, map: (x: unknown) => unknown = fault): Promise<T> {
  const e = await engine();
  return call(() => f(e), map);
}

const forgotten = new WeakSet<object>();

/**
 * Oublie un objet du moteur (graine R, clés de contenu ou d'accès, lecteur) : ses clés sont
 * oubliées chez le fournisseur et ses secrets effacés dans le moteur. Sans effet la seconde fois,
 * ou pour un objet d'une instance remplacée.
 */
export function forget(x: { free(): void } | null | undefined): void {
  if (!x || forgotten.has(x)) return;
  forgotten.add(x);
  try {
    x.free();
  } catch {
    // instance remplacée après une panique : rien à oublier
  }
}

// --- Empreinte d'un fichier --------------------------------------------------------

/** Tranche lue à la fois : un fichier de 2 Go n'est jamais entier en mémoire. */
const HASH_CHUNK = 4 * 1024 * 1024;

/**
 * Empreinte SHA-256 d'un fichier, en hexadécimal minuscule (affichée sur sa ligne, avant l'envoi :
 * la personne peut la comparer avec celle du fichier reçu). Calculée dans le moteur (RustCrypto,
 * mêmes résultats que les apps), tranche par tranche ; chaque tranche lue est effacée ensuite.
 * Jamais envoyée au serveur.
 */
export function fileSha256(blob: Blob, signal?: AbortSignal): Promise<string> {
  return run(async (e) => {
    const h = new e.wasm.FileHasher();
    try {
      for (let at = 0; at < blob.size; at += HASH_CHUNK) {
        signal?.throwIfAborted();
        const part = new Uint8Array(await blob.slice(at, at + HASH_CHUNK).arrayBuffer());
        h.update(part);
        part.fill(0);
      }
      signal?.throwIfAborted();
      return Array.from(h.finish(), (b) => b.toString(16).padStart(2, "0")).join("");
    } finally {
      h.free();
    }
  });
}

// --- Dérivations (spec §29.2) -----------------------------------------------------------------

export type AccessKeysV = { kAcces: KAcces; vAcces: Uint8Array<ArrayBuffer> };

/** K_accès = HKDF(K_lien, « shhdrop/v2/acces »), V_accès = SHA-256(K_accès). */
export function deriveAccess(kLien: KLien): Promise<AccessKeysV> {
  return run((e) => {
    const r = e.wasm.deriveAccess(kLien);
    return { kAcces: r.kAcces as KAcces, vAcces: r.vAcces as Uint8Array<ArrayBuffer> };
  });
}

/** id du partage = HKDF(K_lien, « shhdrop/v2/id »), 16 octets. */
export function shareId(kLien: KLien): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.shareId(kLien) as Uint8Array<ArrayBuffer>);
}

/** K_mdp pour OUVRIR (paramètres lus sur le serveur), dans un Worker neuf ; l'appelant l'efface. */
export function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, params: KdfParams): Promise<KMdp> {
  return run(async (e) => (await kdfOpen(e, password, salt, params)) as KMdp);
}

/**
 * Partage sans mot de passe (D42-28) : K_sans = HKDF(K_lien, « shhdrop/v2/sans-mdp »), à la place
 * de K_mdp (même chaîne ensuite : accessKeys). Aucun Argon2id ; l'appelant l'efface.
 */
export function noPasswordKey(kLien: KLien): Promise<KMdp> {
  return run((e) => e.wasm.noPasswordKey(kLien) as KMdp);
}

/** K_mdp pour CRÉER : mot de passe de la forme générée (sinon mot_de_passe_non_genere), KDF_CREATE. */
export function passwordKeyForCreate(password: string, salt: Uint8Array<ArrayBuffer>): Promise<KMdp> {
  return run(async (e) => (await kdfCreate(e, password, salt)) as KMdp);
}

// --- Compte : clés des coffres tirées de K_compte (conception du compte par passkey §5.1) -----------

/** K_prive = HKDF(K_compte, « shhdrop/v2/compte/blob ») ; l'appelant l'efface. */
export function clePrive(kCompte: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.clePrive(kCompte) as Uint8Array<ArrayBuffer>);
}

/** K_etiquette = HKDF(K_compte, « shhdrop/v2/compte/appareil ») ; l'appelant l'efface. */
export function cleAppareil(kCompte: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.cleAppareil(kCompte) as Uint8Array<ArrayBuffer>);
}

/** Règle du pseudo (engine/core/src/texte.rs), synchrone une fois le moteur chargé. */
export type MoteurPseudo = {
  /** Pseudo nettoyé (affichage), sinon pseudo_longueur ou pseudo_caracteres. */
  pseudoValide(s: string): string;
  /** Pour un pseudo choisi maintenant : 3 caractères au moins, sans « - » (D42-159). */
  pseudoNouveau(s: string): string;
  /** p_canon d'un pseudo valide (envoyé au serveur). */
  pseudoCanon(s: string): string;
  pseudoReserve(pCanon: string): boolean;
};
export function moteurPseudo(): Promise<MoteurPseudo> {
  // Instance arrêtée par une panique : plus aucun appel dedans.
  const g = <T>(f: (s: string) => T) => (s: string) => {
    if (broken) throw corrupt();
    return f(s);
  };
  return run(({ wasm }) => ({ pseudoValide: g(wasm.pseudoValide), pseudoNouveau: g(wasm.pseudoNouveau), pseudoCanon: g(wasm.pseudoCanon), pseudoReserve: g(wasm.pseudoReserve) }));
}

// --- Compte par passkey (conception 2026-11-22-compte-passkey-design.md §5 ; vecteurs
// engine/vectors/compte-v3.json) : le moteur dérive (HKDF, codage de la clé de récupération),
// WebCrypto chiffre (web/src/account/keys.ts). Les copies rendues sont effacées par l'appelant.

/** E_prf = SHA-256(« shhdrop/v3/compte/prf/1 ») : valeur de prf.eval.first (32 octets, publique). */
export function entreePrf(): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.entreePrf() as Uint8Array<ArrayBuffer>);
}

/** KEK_i = HKDF(P_i, « shhdrop/v3/compte/enveloppe/prf ») ; sortie PRF de 32 octets. */
export function kekPrf(p: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.kekPrf(p) as Uint8Array<ArrayBuffer>);
}

/** AD de l'enveloppe PRF : « SHH-CENV2 » ‖ h ‖ SHA-256(cred_id) ; sinon cred_id_invalide. */
export function adEnveloppePrf(h: Uint8Array, credId: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.adEnveloppePrf(h, credId) as Uint8Array<ArrayBuffer>);
}

/** AD de l'enveloppe de récupération : « SHH-CENV2 » ‖ h ‖ « recup ». */
export function adEnveloppeRecup(h: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.adEnveloppeRecup(h) as Uint8Array<ArrayBuffer>);
}

/** K_profil = HKDF(K_compte, « shhdrop/v3/compte/profil »). */
export function cleProfilCompte(kCompte: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.cleProfilCompte(kCompte) as Uint8Array<ArrayBuffer>);
}

/** Clé de récupération R (16 octets) affichée : 8 groupes « XXXX-…-XXXX ». */
export function cleRecupAffichage(r: Uint8Array): Promise<string> {
  return run((e) => e.wasm.cleRecupAffichage(r) as string);
}

/** R lue d'une saisie (tolérante) ; sinon cle_recup_longueur, cle_recup_caractere, cle_recup_controle. */
export function cleRecupLire(saisie: string): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => {
    const t = utf8(saisie);
    try {
      return e.wasm.cleRecupLire(t) as Uint8Array<ArrayBuffer>;
    } finally {
      t.fill(0);
    }
  });
}

/** A_r (envoyé à recup seulement), v_r = SHA-256(A_r), KEK_r (jamais envoyée). */
export function cleRecupDerivees(r: Uint8Array): Promise<{ aR: Uint8Array<ArrayBuffer>; vR: Uint8Array<ArrayBuffer>; kekR: Uint8Array<ArrayBuffer> }> {
  return run((e) => e.wasm.cleRecupDerivees(r) as { aR: Uint8Array<ArrayBuffer>; vR: Uint8Array<ArrayBuffer>; kekR: Uint8Array<ArrayBuffer> });
}

// --- Graine, clés, enveloppe ---------------------------------------------------------------------

/** Graine de contenu R : opaque (jamais en clair en JavaScript) ; `free()` l'efface. */
export type Seed = JsSeed;
/** Clés de contenu : K_contenu chez le fournisseur (poignée opaque) et engagement (public). */
export type ContentKeys = JsContentKeys;
/** K_env (poignée opaque), K_preuve et V_preuve (copies que l'appelant efface). */
export type AccessKeys = { kEnv: JsAccessKeys; kPreuve: KPreuve; vPreuve: Uint8Array<ArrayBuffer> };

/** Nouvelle graine R (aléa de crypto.getRandomValues, par le fournisseur). */
export function newSeed(): Promise<Seed> {
  return run((e) => e.wasm.newSeed(e.provider));
}

/**
 * Pièces du salon seulement (spec salon v3 §3.4) : R en clair (32 octets) pour le
 * message MLS qui l'accompagne. SECRET : copie que l'appelant met à zéro. Jamais pour un partage.
 */
export function seedBytes(r: Seed): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.seedBytes(r) as Uint8Array<ArrayBuffer>);
}

/** Pièces du salon : R lue dans un message (clés d'ouverture seulement, comme après `open`). */
export function seedFromBytes(r: Uint8Array): Promise<Seed> {
  return run((e) => e.wasm.seedFromBytes(e.provider, r));
}

/**
 * Preuve de membre du salon (spec §39.13.3, D41-26) : clé locale K_m =
 * HKDF(Argon2id(mot de passe, sel_m) ‖ K_lien, « shhdrop/v2/salon/membre-local »), 32 octets, et
 * index de l'entrée = HKDF(K_lien, « shhdrop/v2/salon/membre-index »), 16 octets (le stockage ne
 * montre ni le salon ni son lien). HKDF du moteur (RustCrypto) ; copies que l'appelant efface.
 */
export function cleMembreLocal(kArgon: Uint8Array, kLien: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => {
    const ikm = new Uint8Array(kArgon.length + kLien.length);
    ikm.set(kArgon, 0);
    ikm.set(kLien, kArgon.length);
    try {
      return e.wasm.hkdf(ikm, "shhdrop/v2/salon/membre-local", 32) as Uint8Array<ArrayBuffer>;
    } finally {
      ikm.fill(0);
    }
  });
}
export function indexMembre(kLien: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.hkdf(kLien, "shhdrop/v2/salon/membre-index", 16) as Uint8Array<ArrayBuffer>);
}

/**
 * Liste de « Salons » (décision du propriétaire du 6 décembre : code d'accès retiré, confirmation
 * par passkey sur Salons) : clé d'enveloppe de K_L tirée de la sortie PRF d'une passkey du compte,
 * évaluée avec un sel propre à cet usage (storage/salons-cle.ts) = HKDF(P, « shhdrop/v3/salons/
 * liste/prf »), 32 octets. HKDF du moteur (RustCrypto) ; copie que l'appelant efface. Format local
 * à l'appareil (aucun échange avec le serveur ni les apps).
 */
export function cleListeSalonsPrf(p: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run((e) => e.wasm.hkdf(p, "shhdrop/v3/salons/liste/prf", 32) as Uint8Array<ArrayBuffer>);
}

/** K_contenu et engagement d'une R neuve, une seule fois par R (cle_deja_utilisee ensuite). */
export function contentKeys(r: Seed): Promise<ContentKeys> {
  return run((e) => e.wasm.contentKeys(r));
}

/** Clés d'ouverture : engagement de l'en-tête vérifié contre R, sinon paquet_corrompu. */
export function contentKeysChecked(r: Seed, engagement: Uint8Array): Promise<ContentKeys> {
  return run((e) => e.wasm.contentKeysChecked(r, engagement), openFault);
}

/** K_env, K_preuve, V_preuve tirés de K_lien et K_mdp (ni l'une ni l'autre n'est modifiée). */
export function accessKeys(kLien: KLien, kMdp: KMdp): Promise<AccessKeys> {
  return run(async (e) => {
    const kEnv = await e.wasm.accessKeys(e.provider, kLien, kMdp);
    return { kEnv, kPreuve: kEnv.kPreuve as KPreuve, vPreuve: kEnv.vPreuve as Uint8Array<ArrayBuffer> };
  });
}

/** Enveloppe E (60 octets) de R sous K_env ; données authentifiées : id et en-tête. */
export function seal(kEnv: JsAccessKeys, r: Seed, id: Uint8Array, header: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return run(async (e) => (await e.wasm.seal(kEnv, r, id, header)) as Uint8Array<ArrayBuffer>);
}

/** Déballe R ; tout défaut (taille, id, en-tête, E, K_env) : paquet_corrompu. */
export function open(kEnv: JsAccessKeys, env: Uint8Array, id: Uint8Array, header: Uint8Array): Promise<Seed> {
  return run((e) => e.wasm.open(kEnv, env, id, header), openFault);
}

/** En-tête en clair du segment 0 et engagement (non authentifiés ici) ; sinon paquet_corrompu. */
export function readHeader(seg0: Uint8Array): Promise<{ header: Uint8Array<ArrayBuffer>; engagement: Uint8Array<ArrayBuffer> }> {
  return run((e) => e.wasm.readHeader(seg0) as { header: Uint8Array<ArrayBuffer>; engagement: Uint8Array<ArrayBuffer> }, openFault);
}

// --- Ouverture en flux ---------------------------------------------------------------------------

export type ContainerReader = {
  manifest: Manifest;
  /** Copie de l'élément i, pour l'aperçu ; refusé au-delà de PREVIEW_MAX (« trop_gros_pour_apercu »). */
  item(i: number): Promise<Uint8Array<ArrayBuffer>>;
  /** Déchiffre l'élément i tranche par tranche vers `sink` (copies), dans l'ordre. */
  streamItem(i: number, sink: (chunk: Uint8Array<ArrayBuffer>) => Promise<void> | void): Promise<void>;
  /** Met à zéro le segment chiffré en cache (le manifeste reste : chaînes JavaScript). */
  wipe(): void;
  /** Oublie le lecteur et les clés de ses éléments (chez le fournisseur) ; il ne lit plus rien ensuite. */
  free(): void;
};

/**
 * Copie de l'élément i pour l'aperçu, assemblée en JavaScript à partir de streamItem : la copie
 * entière n'existe qu'une fois (jamais aussi dans la mémoire du moteur, qui ne garde pas ses
 * pages). Mêmes refus que le lecteur : element_inexistant, trop_gros_pour_apercu au-delà de
 * PREVIEW_MAX (fichier) ou si la mémoire est refusée, paquet_corrompu.
 */
async function collect(rd: JsReader, manifest: Manifest, i: number): Promise<Uint8Array<ArrayBuffer>> {
  const e = Number.isInteger(i) ? manifest.items[i] : undefined;
  if (e?.kind === "file" && e.size > PREVIEW_MAX) throw new Error("trop_gros_pour_apercu");
  let out: Uint8Array<ArrayBuffer>;
  try {
    out = new Uint8Array(e?.size ?? 0);
  } catch {
    throw new Error("trop_gros_pour_apercu");
  }
  let at = 0;
  try {
    await rd.streamItem(i, (c: Uint8Array) => {
      if (c.length > out.length - at) throw corrupt();
      out.set(c, at);
      at += c.length;
      c.fill(0); // tranche donnée au puits (morceau entier : le tampon de WebCrypto lui-même)
    });
    if (at !== out.length) throw corrupt();
    return out;
  } catch (x) {
    out.fill(0);
    throw x;
  }
}

/**
 * Ouvre un paquet en flux (`keys` : contentKeysChecked) : en-tête, engagement, palier et
 * manifeste vérifiés par le moteur. Les rejets de `fetchSegment` et de `sink` sont rendus tels
 * quels ; un défaut du paquet est paquet_corrompu.
 */
export async function openStream(fetchSegment: (n: number) => Promise<Uint8Array>, bucket: number, keys: ContentKeys): Promise<ContainerReader> {
  const rd: JsReader = await run((e) => e.wasm.openReader(keys, fetchSegment, bucket), openFault);
  const manifest = rd.manifest() as Manifest;
  let freed = false;
  const alive = () => {
    if (freed) throw new Error("cles_effacees");
  };
  return {
    manifest,
    item: (i) => call(() => (alive(), collect(rd, manifest, i)), openFault),
    streamItem: (i, sink) => call(() => (alive(), rd.streamItem(i, sink as (c: Uint8Array) => Promise<void> | void)), openFault),
    wipe: () => {
      if (freed) return;
      try {
        rd.wipe();
      } catch {
        // instance remplacée après une panique : plus rien en cache
      }
    },
    free: () => {
      freed = true;
      forget(rd);
    },
  };
}

// --- Envoi : éléments et manifeste final ----------------------------------------------------------

export type ElementSealer = {
  /** Plages à envoyer, dans l'ordre (une par segment touché). */
  pieces: Piece[];
  /** Chiffre la j-ième plage, une seule fois (segment_deja_produit ensuite). */
  piece(j: number): Promise<Uint8Array<ArrayBuffer>>;
  /** Oublie la clé et sa graine (l'élément ne peut plus entrer dans un manifeste). */
  forget(): void;
  /** Numéro du scelleur dans le moteur : sealFinal en reprend la graine, tant qu'il n'est pas oublié. */
  readonly id: number;
};

/** Génération, taille et place de chaque scelleur, vérifiées par sealFinal (hors de l'objet rendu). */
const sealers = new WeakMap<ElementSealer, { gen: number; size: number; first: number }>();

/**
 * Prépare l'élément `blob` placé au morceau `first` (clé neuve à chaque appel). Le Blob est lu
 * par plages (4 Mio au plus) ; un File modifié depuis l'ajout fait échouer la lecture.
 */
export async function elementSealer(blob: Blob, first: number, palier: Palier = 0): Promise<ElementSealer> {
  const size = blob.size;
  const made = await run((e) => {
    const g = gen;
    return e.wasm.elementSealer(e.provider, size, first, palier).then((el: JsElementSealer) => ({ el, gen: g }));
  });
  const el = made.el;
  const pieces = el.pieces() as Piece[];
  let gone = false;
  const out: ElementSealer = {
    pieces,
    id: el.id,
    async piece(j: number): Promise<Uint8Array<ArrayBuffer>> {
      if (gone) throw new Error("cle_oubliee");
      const [lo, hi] = await call(() => el.range(j));
      const part = new Uint8Array(await blob.slice(lo, hi).arrayBuffer());
      try {
        if (part.length !== hi - lo) throw new Error("lecture_incomplete");
        return (await call(() => el.piece(j, part))) as Uint8Array<ArrayBuffer>;
      } finally {
        part.fill(0);
      }
    },
    forget() {
      if (gone) return;
      gone = true;
      try {
        el.free();
      } catch {
        // instance remplacée : rien à oublier
      }
    },
  };
  sealers.set(out, { gen: made.gen, size, first });
  return out;
}

/**
 * Worker de chiffrement des pièces du salon (SM-1) : module compilé déjà vérifié et lanceur du
 * Worker, ou null (développement, tests, démo : chiffrement dans la page).
 */
export async function travailleurPieces(): Promise<{ module: WebAssembly.Module; start: () => Promise<Worker> } | null> {
  const e = await engine();
  return e.startPieces ? { module: e.module, start: e.startPieces } : null;
}

/**
 * Nom du partage tel que le moteur l'écrit dans le manifeste et le relit : nettoyé
 * (blancs regroupés, commandes, inversions de sens et invisibles retirés, NFC), ou undefined s'il
 * ne reste rien ou s'il dépasse TITLE_MAX points de code.
 */
export function cleanTitle(raw: string): Promise<string | undefined> {
  return run((e) => e.wasm.cleanTitle(raw) ?? undefined);
}

/**
 * Élément gardé, déjà envoyé sous sa clé (spec §41.14) : `sealer` est le scelleur qui l'a
 * chiffré, dont le moteur reprend la graine k (jamais lue par JavaScript).
 */
export type FinalEntry =
  | { kind: "text"; name: string; mime: string; size: number; /** premier morceau */ first: number; sealer: ElementSealer }
  | { kind: "file"; name: string; mime: string; size: number; /** premier morceau */ first: number; sealer: ElementSealer; clean?: ManifestClean; /** SHA-256 du fichier envoyé, hexadécimal minuscule */ sha256?: string };

/**
 * Manifeste des éléments gardés, dans l'ordre donné, palier final, en-tête et morceau chiffré du
 * manifeste. Refus : « vide », « droits_invalides », « manifeste_trop_gros », « texte_trop_long »,
 * « trop_gros », « chevauchement », « cle_deja_utilisee ». Une entrée dont la taille ou la place
 * diffère de celles de son scelleur : « entree_invalide » ; un scelleur d'une instance remplacée
 * après une panique (sa graine est perdue, son numéro peut désigner un autre élément) :
 * « paquet_corrompu », jamais un manifeste qui désignerait la graine d'un autre élément.
 */
export function sealFinal(
  entries: FinalEntry[],
  keys: ContentKeys,
  opts: {
    rights?: Rights;
    keepTtlH?: KeepTtl;
    /** Nom du partage, nettoyé par le moteur ; « titre_trop_long » au-delà de TITLE_MAX. */ title?: string;
    palier?: Palier;
    /** D42-99 : taille réelle (⌈fin des données / 64 Kio⌉ + 1 morceaux) au lieu du palier ; absent : palier. */
    sansBourrage?: boolean;
  },
): Promise<{ bucket: number; header: Uint8Array<ArrayBuffer>; tail: Uint8Array<ArrayBuffer> }> {
  return run(async (e) => {
    for (const x of entries) {
      const m = sealers.get(x.sealer);
      if (!m || m.gen !== gen) throw corrupt();
      if (m.size !== x.size || m.first !== x.first) throw new Error("entree_invalide");
    }
    const list = entries.map(({ sealer, ...x }) => ({ ...x, sealer: sealer.id }));
    const fin = await e.wasm.sealFinal(list, keys, opts.rights, opts.keepTtlH, opts.title, opts.palier ?? 0, opts.sansBourrage ?? false);
    return fin as { bucket: number; header: Uint8Array<ArrayBuffer>; tail: Uint8Array<ArrayBuffer> };
  });
}

// --- Liens (spec §32) : clé lue et écrite par le moteur ------------------------------------------

/** Lien analysé : K_lien pour un lien de partage, S_gestion pour un lien de gestion. */
export type ParsedLink = { kind: "s"; origin: string; kLien: KLien; noPassword: boolean } | { kind: "m"; origin: string; sGestion: SGestion };

/** Analyse un lien (forme de linkForm), clé décodée par le moteur ; sinon lien_invalide. */
export function parseLink(url: string, base = "/"): Promise<ParsedLink> {
  return run((e) => {
    const bytes = utf8(url);
    try {
      const p = e.wasm.parseLink(bytes, base);
      return p.kind === "s"
        ? { kind: "s", origin: p.origin, kLien: p.kLien as KLien, noPassword: p.noPassword === true }
        : { kind: "m", origin: p.origin, sGestion: p.sGestion as SGestion };
    } finally {
      bytes.fill(0);
    }
  });
}

/** `${origin}${base}s#<K_lien>`. */
export function shareLink(origin: string, kLien: KLien, base = "/"): Promise<string> {
  return run((e) => String(e.wasm.shareLink(origin, kLien, base)));
}

/** `${origin}${base}s#l<K_lien>` : partage sans mot de passe (D42-28), marque dans le fragment. */
export function shareLinkNoPassword(origin: string, kLien: KLien, base = "/"): Promise<string> {
  return run((e) => String(e.wasm.shareLinkNoPassword(origin, kLien, base)));
}

/** `${origin}${base}s#m<S_gestion>`. */
export function manageLink(origin: string, sGestion: SGestion, base = "/"): Promise<string> {
  return run((e) => String(e.wasm.manageLink(origin, sGestion, base)));
}

