// Interface du moteur pour le compte (conception 2026-11-22-compte-passkey-design.md §5) : le moteur
// (Rust, WebAssembly) est chargé une fois au premier besoin, fichier vérifié par son empreinte
// (échec → Error("reseau")).
// Panique du moteur (un bogue : aucune entrée ne doit en provoquer) : l'appel est rejeté par
// Error("paquet_corrompu"), et une instance neuve est faite au prochain appel.
import { loadEngine, resetEngine, type Engine } from "./load";
import { utf8 } from "./pure";

// --- Chargement, panique ------------------------------------------------------------------------

const STALE = "Invalid stale object from previous Wasm instance";
let broken = false;
let armed: Engine["wasm"] | undefined;

const corrupt = () => new Error("paquet_corrompu");

function onPanic(): void {
  broken = true;
}

/** Le moteur chargé ; après une panique, une instance neuve du même module (une fois). */
async function engine(): Promise<Engine> {
  const e = await loadEngine();
  if (broken) {
    broken = false;
    resetEngine(e);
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

/** Appel du moteur chargé ; instance arrêtée entre-temps par une panique : refusé (engine() en refait une). */
async function run<T>(f: (e: Engine) => T): Promise<T> {
  const e = await engine();
  if (broken) throw corrupt();
  try {
    return f(e);
  } catch (x) {
    throw fault(x);
  }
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
