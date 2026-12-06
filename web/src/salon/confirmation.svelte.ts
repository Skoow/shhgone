// Confirmation par passkey de la liste de « Salons » (décision du propriétaire du 6 décembre : code
// d'accès retiré, confirmation par passkey sur Salons ; remplace D42-70, D42-79, D42-88, D42-91,
// D42-105 ; conception du compte §5.7). Seulement la page « Salons » (/rooms) : « Partages » et
// « Paramètres » ne demandent rien.
// - La personne reste connectée. Au chargement d'une page ou d'un onglet, et après INACTIVITE_MS
//   sans activité (app/activite.ts : sauf envoi ou appel en cours ; onglet caché compris, vérifié
//   au retour), la liste est FERMÉE : K_L n'est pas en mémoire (storage/cle-liste.ts), retours et
//   noms des salons restent scellés (storage/salons-cle.ts) et la page montre seulement la carte
//   « Confirmez que c'est vous ».
// - Un seul geste : la cérémonie WebAuthn (get) avec les passkeys du COMPTE (cérémonie de
//   réauthentification chargée AVANT le geste, account/session.svelte.ts confirmerSalons ; aucune
//   requête entre le geste et la cérémonie ; sur ordinateur, le QR du téléphone par le navigateur,
//   ou une passkey d'ordinateur déjà existante ; aucune passkey créée). L'entrée PRF est le sel
//   propre à la liste (`sel`, public, gardé ici) ; l'assertion est vérifiée par le serveur.
// - Avec PRF : K_L s'ouvre par l'enveloppe gardée pour cette passkey. Sinon (pas de PRF, autre
//   passkey, première fois, ancien code d'accès) : K_L NEUVE, enveloppée par la sortie PRF s'il y
//   en a une, sinon tenue en mémoire seulement ; les entrées scellées par une autre clé perdent
//   leur scellé et sont refaites depuis le coffre privé du compte (refaireSalonsDepuisCoffre).
// - La sortie PRF ne quitte jamais l'appareil : dérivée par le moteur (HKDF) puis effacée.
// - Un salon ouvert (conversation) n'est pas coupé : seule la liste se ferme.
// - Migration de l'ancien code d'accès : son état (réglage « verrou ») est effacé à la première
//   lecture ; les salons qu'il avait scellés sont refaits depuis le coffre à la première confirmation.
// - Démo : la passkey simulée (account/navigateur.demo.ts), comme le reste du compte.
import { cleListeSalonsPrf } from "../engine/index";
import { confirmationSalonsPrete, confirmerSalons, preparerConfirmationSalons, refaireSalonsDepuisCoffre } from "../account/session.svelte";
import { ecrireReglage, lireReglage, relireListe, resceller } from "../storage/partages.svelte";
import { cleListe, poserCle, surOubli } from "../storage/cle-liste";
import { REGLAGE_ANCIEN_VERROU, REGLAGE_CLE_SALONS, envelopperPrf, lireEtatCle, nouvelEtat, nouvelleCleListe, ouvrirPrf, unb64u, type DerivationPrf, type EtatCle } from "../storage/salons-cle";
import { INACTIVITE_MS, activiteEnCours } from "../app/activite";

type Bytes = Uint8Array<ArrayBuffer>;
/** Ce que la confirmation demande au compte (account/session.svelte.ts), remplaçable en test. */
export type CompteConfirmation = {
  preparer(): Promise<void>;
  prete(): boolean;
  confirmer(sel: Uint8Array): Promise<{ credId: Bytes; prf: Bytes | null }>;
  refaire(): Promise<void>;
};
type Deps = { derivation: DerivationPrf; compte: CompteConfirmation; maintenant: () => number };
/** Site sans comptes (__COMPTES__ faux) : aucune liste de salons, rien du compte dans le site. */
const sansCompte: CompteConfirmation = {
  preparer: async () => {
    throw new Error("sans_compte");
  },
  prete: () => false,
  confirmer: async () => {
    throw new Error("sans_compte");
  },
  refaire: async () => undefined,
};
const defaut = (): Deps => ({
  derivation: cleListeSalonsPrf,
  compte: __COMPTES__ ? { preparer: preparerConfirmationSalons, prete: confirmationSalonsPrete, confirmer: confirmerSalons, refaire: refaireSalonsDepuisCoffre } : sansCompte,
  maintenant: () => Date.now(),
});
let deps: Deps = defaut();

export type ErreurConfirmation = "" | "reseau" | "echec" | "stockage";
export const confirmation = $state({
  /** « fermee » : carte affichée ; « ouverte » : K_L en mémoire, liste visible. */
  statut: "fermee" as "fermee" | "ouverte",
  /** Cérémonie chargée : le bouton peut lancer la passkey sans requête avant. */
  prete: false,
  enCours: false,
  erreur: "" as ErreurConfirmation,
});
let etat: EtatCle | null = null;

/** Tests : dépendances remplacées ; null : celles du site. */
export function configurerConfirmation(d: Partial<Deps> | null): void {
  deps = d === null ? defaut() : { ...defaut(), ...d };
  etat = null;
  poserCle(null);
  veille?.();
  Object.assign(confirmation, { statut: "fermee", prete: false, enCours: false, erreur: "" });
}

function refleter(): void {
  confirmation.statut = cleListe() ? "ouverte" : "fermee";
}

/**
 * État local de la clé (sel, enveloppe PRF), créé au besoin ; l'ancien code d'accès est effacé
 * (migration). Lecture et écriture locales seulement. null : l'appareil refuse d'écrire.
 */
async function lireEtat(): Promise<EtatCle | null> {
  if (etat) return etat;
  if ((await lireReglage(REGLAGE_ANCIEN_VERROU)) !== undefined) await ecrireReglage(REGLAGE_ANCIEN_VERROU, undefined);
  const lu = lireEtatCle(await lireReglage(REGLAGE_CLE_SALONS));
  if (lu) return (etat = lu);
  const neuf = nouvelEtat();
  if (!(await ecrireReglage(REGLAGE_CLE_SALONS, neuf))) return null;
  return (etat = neuf);
}

/**
 * Page « Salons » affichée, liste fermée : prépare la carte (état local, cérémonie chargée du
 * serveur avant le geste). Au mieux : un échec réseau est dit sur la carte, « Réessayer » le refait.
 */
export async function preparerConfirmation(): Promise<void> {
  refleter();
  if (confirmation.statut === "ouverte") return;
  confirmation.erreur = "";
  try {
    if (!(await lireEtat())) {
      confirmation.erreur = "stockage";
      return;
    }
    if (!deps.compte.prete()) await deps.compte.preparer();
    confirmation.prete = deps.compte.prete();
  } catch {
    confirmation.prete = false;
    confirmation.erreur = "reseau";
  }
}

export type Resultat = "ok" | "annule" | "pas_prete" | "reseau" | "echec" | "stockage";

/**
 * Geste « Confirmer avec ma passkey » : la cérémonie part tout de suite (aucune requête avant).
 * « ok » : liste ouverte (et refaite depuis le coffre si K_L est neuve).
 */
export async function confirmer(): Promise<Resultat> {
  const e = etat;
  if (!e || confirmation.enCours) return "pas_prete";
  confirmation.enCours = true;
  confirmation.erreur = "";
  let r: { credId: Bytes; prf: Bytes | null };
  try {
    r = await deps.compte.confirmer(unb64u(e.sel));
  } catch (x) {
    confirmation.enCours = false;
    confirmation.prete = false;
    const m = x instanceof Error ? x.message : "";
    if (m === "annule" || m === "pas_prete") return m;
    confirmation.erreur = m === "webauthn_echec" || m === "webauthn_absent" ? "echec" : "reseau";
    return confirmation.erreur as Resultat;
  }
  confirmation.prete = false;
  try {
    return await ouvrirListe(e, r.credId, r.prf);
  } finally {
    r.prf?.fill(0);
    confirmation.enCours = false;
  }
}

async function ouvrirListe(e: EtatCle, credId: Bytes, prf: Bytes | null): Promise<Resultat> {
  let k = prf ? await ouvrirPrf(e, credId, prf, deps.derivation).catch(() => null) : null;
  if (!k) {
    // K_L neuve : enveloppée par cette passkey si elle a rendu une sortie PRF ; sinon en mémoire
    // seulement (l'ancienne enveloppe, pour l'ancienne K_L, part).
    const n = await nouvelleCleListe();
    try {
      const suivant: EtatCle = prf ? await envelopperPrf(e, credId, n.brut, prf, deps.derivation) : { v: 2, sel: e.sel };
      if (!(await ecrireReglage(REGLAGE_CLE_SALONS, suivant))) {
        confirmation.erreur = "stockage";
        return "stockage";
      }
      etat = suivant;
    } finally {
      n.brut.fill(0);
    }
    k = n.cle;
  }
  poserCle(k);
  veiller();
  refleter();
  // Scellés illisibles oubliés, entrées encore en clair scellées ; puis retours et noms manquants
  // repris du coffre privé (et salons gardés ici pendant que la liste était fermée écrits au coffre).
  await resceller();
  await deps.compte.refaire().catch(() => undefined);
  await relireListe();
  return "ok";
}

/** Referme la liste tout de suite (inactivité) : K_L oubliée de la mémoire. */
export function fermerListe(): void {
  if (!cleListe()) return;
  poserCle(null);
  confirmation.prete = false;
  refleter();
  void relireListe();
}

// Déconnexion : la base du compte (état de la clé compris) est effacée ; la mémoire l'oublie aussi.
surOubli(() => {
  etat = null;
  confirmation.prete = false;
  refleter();
});

let veille: (() => void) | undefined;
let derniereActivite = 0;
/** Gestes qui comptent comme une activité (n° 11). */
const GESTES = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
/**
 * Après INACTIVITE_MS sans geste, la liste se referme, sauf pendant un envoi ou un appel (n° 11) ;
 * vérifié chaque minute et au retour sur l'onglet (les minuteries dorment en arrière-plan).
 */
function veiller(): void {
  if (typeof document === "undefined") return;
  derniereActivite = deps.maintenant();
  if (veille) return;
  const geste = () => {
    derniereActivite = deps.maintenant();
  };
  const retour = () => {
    if (document.visibilityState === "visible") verifierInactivite();
  };
  for (const g of GESTES) document.addEventListener(g, geste, { passive: true, capture: true });
  const chaqueMinute = setInterval(verifierInactivite, 60_000);
  document.addEventListener("visibilitychange", retour);
  veille = () => {
    document.removeEventListener("visibilitychange", retour);
    for (const g of GESTES) document.removeEventListener(g, geste, { capture: true });
    clearInterval(chaqueMinute);
    veille = undefined;
  };
}

/** Contrôle d'inactivité (la minuterie d'une minute et le retour sur l'onglet l'appellent ; les tests aussi). */
export function verifierInactivite(): void {
  if (!cleListe()) return;
  if (activiteEnCours()) {
    derniereActivite = deps.maintenant();
    return;
  }
  if (deps.maintenant() - derniereActivite >= INACTIVITE_MS) fermerListe();
}
