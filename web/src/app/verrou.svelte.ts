// Verrou d'ouverture de l'app (décision du propriétaire du 16 décembre ; il remplace l'effacement de
// la clé des Salons après 60 min). Face ID, empreinte ou code du téléphone, par la passkey du compte :
// le même geste que la confirmation de la liste de « Salons » (salon/confirmation.svelte.ts, assertion
// vérifiée par le serveur, vérification de l'utilisateur exigée), aucune requête avant la cérémonie.
// - Réglage `{ actif, delai }` dans le coffre de profil (il suit la personne ; account/session.svelte.ts
//   `account.verrou`, copie de l'appareil avant la lecture du profil) ; absent : actif, 5 min.
// - Verrouillé à chaque chargement de page avec une session, et au retour après au moins le délai en
//   arrière-plan ; temps passé = le plus grand des écarts de l'horloge monotone et de l'heure murale
//   (une page gelée ou une heure reculée ne dispense pas). Déverrouillé après une connexion ou une
//   inscription (la passkey vient de servir).
// - L'arrière-plan causé par l'app elle-même (cérémonie de passkey en cours, app/arriere-plan.ts ;
//   sélecteur de fichier ou appareil photo ouvert par un champ de fichier) a 5 min de plus que le délai :
//   « Immédiat » ne reverrouille pas au retour de la feuille, mais une longue absence verrouille quand même.
// - Couvre les écrans du compte (Partages, Discussions, Compte, un salon ouvert depuis la liste),
//   jamais les pages ouvertes par un lien (réception d'un partage, entrée d'un salon par lien).
// - Désactiver ou allonger le délai demande la passkey ; activer ou raccourcir, non.
// Honnêtement : c'est un verrou d'écran, comme chez les autres messageries ; les clés restent sur
// l'appareil pour que les messages arrivent en arrière-plan.
import { account, confirmerParPasskey, ecrireReglageVerrou, surSessionOuverte, type ReglageVerrou } from "../account/session.svelte";
import { brancherVerrou, confirmer, type Resultat } from "../salon/confirmation.svelte";
import { _remettre, causeeParLApp, enAppel, noterFichier } from "./arriere-plan";
import type { Route } from "./router.svelte";

export type Instant = { mono: number; mur: number };

/** Verrouiller ? `cache` : instant du passage en arrière-plan ; null : chargement de la page. */
export function doitVerrouiller(cache: Instant | null, maintenant: Instant, delai: number): boolean {
  if (cache === null) return true;
  return Math.max(maintenant.mono - cache.mono, maintenant.mur - cache.mur) >= delai;
}

const COUVERTS: ReadonlySet<Route["name"]> = new Set(["envois", "salons", "salonnouveau", "compte"]);
/** Écran couvert par le verrou ; `salonDeLaListe` : le salon affiché a été ouvert depuis la liste. */
export const couvre = (route: Route["name"], salonDeLaListe: boolean): boolean => COUVERTS.has(route) || (route === "salon" && salonDeLaListe);

export const verrou = $state({ verrouille: true });

/** Verrou posé (session gardée sur l'appareil, même hors ligne ; réglage actif) ; réactif. */
export const verrouPose = (): boolean => verrou.verrouille && account.verrou.actif && account.sessionGardee;
/** Écran verrouillé à montrer sur cette route (réactif). */
export const verrouVisible = (route: Route["name"], salonDeLaListe: boolean): boolean => verrouPose() && couvre(route, salonDeLaListe);

type Deps = { instant: () => Instant; confirmer: () => Promise<Resultat>; passkey: () => Promise<void>; ecrire: (r: ReglageVerrou) => Promise<void> };
const defaut = (): Deps => ({ instant: () => ({ mono: performance.now(), mur: Date.now() }), confirmer, passkey: confirmerParPasskey, ecrire: ecrireReglageVerrou });
let deps = defaut();
/** Tests : dépendances remplacées ; null : celles du site. */
export function configurerVerrou(d: Partial<Deps> | null): void {
  deps = d === null ? defaut() : { ...defaut(), ...d };
  verrou.verrouille = true;
  parti = null;
  demande = null;
  clearInterval(suiviAppel);
  _remettre();
}

// --- Arrière-plan ---------------------------------------------------------------------------------
let parti: Instant | null = null;
/** Marge d'une période d'arrière-plan causée par l'app (contrôleur du lot, 17 décembre). */
const MARGE_APP_MS = 300_000;
let marge = 0;
/** Appel en cours, page cachée : le délai part de la fin de l'appel, suivie à cette cadence. */
const SUIVI_APPEL_MS = 10_000;
let suiviAppel: ReturnType<typeof setInterval> | undefined;

/** Réglage choisi, en cours d'enregistrement : il compte déjà. */
let demande: ReglageVerrou | null = null;

/** Page cachée (`visible` faux) ou revenue. */
export function changerVisibilite(visible: boolean): void {
  const t = deps.instant();
  if (!visible) {
    parti = t;
    clearInterval(suiviAppel);
    if (enAppel())
      suiviAppel = setInterval(() => {
        if (enAppel()) parti = deps.instant();
        else clearInterval(suiviAppel);
      }, SUIVI_APPEL_MS);
    marge = causeeParLApp(t.mono) ? MARGE_APP_MS : 0;
    return;
  }
  const p = parti;
  parti = null;
  clearInterval(suiviAppel);
  const r = demande ?? account.verrou;
  if (p && !enAppel() && r.actif && doitVerrouiller(p, t, r.delai + marge)) verrou.verrouille = true;
}

/**
 * Suit l'ouverture de la session, l'arrière-plan et les champs de fichier ; rend l'arrêt. Appelé
 * par App.svelte seulement avec __COMPTES__ (par routes/compte/pages.ts), avant la restauration.
 */
export function veillerVerrou(doc: Document = document): () => void {
  // La carte « Confirmez que c'est vous » (et « Reprendre ma place ») lève aussi le verrou.
  brancherVerrou({ pose: verrouPose, lever });
  const arret = surSessionOuverte((restauree) => {
    if (!restauree || !account.verrou.actif) verrou.verrouille = false;
  });
  const vis = () => changerVisibilite(doc.visibilityState === "visible");
  const clic = (e: Event) => {
    if (e.target instanceof HTMLInputElement && e.target.type === "file") noterFichier(deps.instant().mono);
  };
  doc.addEventListener("visibilitychange", vis);
  doc.addEventListener("click", clic, true);
  return () => {
    brancherVerrou(null);
    arret();
    doc.removeEventListener("visibilitychange", vis);
    doc.removeEventListener("click", clic, true);
  };
}

// --- Gestes ---------------------------------------------------------------------------------------

const deverrouillages = new Set<() => void>();
/** Appelé à chaque déverrouillage réussi ; rend l'arrêt. */
export function surDeverrouillage(f: () => void): () => void {
  deverrouillages.add(f);
  return () => void deverrouillages.delete(f);
}

function lever(): void {
  if (!verrou.verrouille) return;
  verrou.verrouille = false;
  for (const f of deverrouillages) f();
}

/** « Déverrouiller » : la cérémonie part tout de suite (préparée par l'écran verrouillé). */
export async function deverrouiller(): Promise<Resultat> {
  const r = await deps.confirmer();
  if (r === "ok") lever();
  return r;
}

/** Nouveau réglage : la passkey d'abord pour désactiver ou allonger le délai (erreur de la cérémonie levée). */
export async function changerReglage(r: ReglageVerrou): Promise<void> {
  const a = account.verrou;
  if (a.actif && (!r.actif || r.delai > a.delai)) await deps.passkey();
  // Avant l'écriture : un verrouillage survenu pendant qu'elle dure doit rester.
  verrou.verrouille = false;
  demande = r;
  try {
    await deps.ecrire(r);
  } finally {
    if (demande === r) demande = null;
  }
}
