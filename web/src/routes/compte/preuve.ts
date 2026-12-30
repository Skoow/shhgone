// Preuve anti-robot de connexion/fin (après le geste) et de recup (décision du 26 novembre ;
// conception du compte par passkey §6.4). Le défi est lu et résolu en tâche de fond dès l'ouverture
// de l'écran (preparerPreuve), dans le Worker de captcha/pow ; il est renouvelé sans bruit avant son
// échéance tant que l'écran reste ouvert. Un défi sert une fois. Rien ne se passe ici entre un geste
// et navigator.credentials.
import { netParDefaut, type Preuve } from "../../account/api";
import { DEFI_MIN_MS, DEFI_VIE_MS, lireDefi, type Defi } from "../../captcha/defi";
import { solvePow } from "../../captcha/pow";

type Prete = {
  defi: Promise<Defi>;
  calcul: Promise<string>;
  arret: AbortController;
  /** Défi dont la preuve est calculée ; null avant. */
  resolu: Defi | null;
  /** Lecture ou calcul échoué : relancé au prochain preparerPreuve. */
  echec: boolean;
};
let prete: Prete | null = null;

/** Renouvelée quand il lui reste moins de 45 s : prête au clic sans attente. */
const RENOUVELER_RESTE_MS = 45_000;
/** Validité minimale pour partir. */
const RESTE_MIN_MS = 15_000;
const reste = (d: Defi) => d.recu + DEFI_VIE_MS - performance.now();

function lancer(): Prete {
  prete?.arret.abort();
  const arret = new AbortController();
  const defi = lireDefi(netParDefaut());
  const p: Prete = { defi, calcul: defi.then((d) => solvePow(d.challenge, arret.signal)), arret, resolu: null, echec: false };
  Promise.all([defi, p.calcul]).then(
    ([d]) => void (p.resolu = d),
    () => void (p.echec = true),
  );
  prete = p;
  return p;
}

/**
 * Lit un défi et lance son calcul en tâche de fond, s'il n'y en a pas déjà un encore valable
 * (à l'affichage d'un écran du compte, puis à intervalle régulier tant qu'il est ouvert).
 */
export function preparerPreuve(): void {
  if (prete === null || prete.echec || (prete.resolu && reste(prete.resolu) < RENOUVELER_RESTE_MS)) lancer();
}

/** La preuve est calculée et peut partir sans attendre (sinon l'écran dit « Vérification en cours… »). */
export function preuvePrete(): boolean {
  const d = prete?.resolu;
  return !!d && reste(d) >= RESTE_MIN_MS && performance.now() - d.recu >= DEFI_MIN_MS;
}

/** Champs anti-robot pour UNE requête ; erreurs : celles de lireDefi (réseau, limite) ou du calcul. */
export async function obtenirPreuve(): Promise<Preuve> {
  const neuve = () => {
    const p = lancer();
    prete = null;
    return p;
  };
  let p = prete ?? lancer();
  prete = null;
  let d: Defi;
  try {
    d = await p.defi;
  } catch {
    p = neuve(); // défi illisible (coupure) : un seul nouvel essai
    d = await p.defi;
  }
  if (reste(d) < RESTE_MIN_MS) {
    p = neuve();
    d = await p.defi;
  }
  const altcha = await p.calcul;
  const attente = d.recu + DEFI_MIN_MS - performance.now();
  if (attente > 0) await new Promise((r) => setTimeout(r, attente));
  return { altcha, hp: "", shown_at: d.shownAt };
}
