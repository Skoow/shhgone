// Couche HTTP du paiement (conception du paiement §2, §5.6 ; serveur :
// server/internal/api/handlers_paiement.go). SEUL fichier du site qui écrit l'en-tête X-Shh-Pass
// (source-rules.test.ts), et seulement vers /api/payment/* :
// - le pass P (32 octets) part en base64url dans l'en-tête, jamais dans l'adresse ni dans un corps ;
// - credentials: "same-origin" (témoin de préproduction ; le site ne pose aucun cookie et Caddy
//   retire l'en-tête Cookie), sans redirection, rien dans l'adresse ;
// - aucune donnée personnelle : ni nom, ni e-mail, ni pays (D42-45 : le pays de l'acheteur n'est
//   plus demandé) ;
// - l'adresse de la page hébergée rendue par le serveur est revérifiée ici contre la liste fermée
//   des prestataires (adresseSure) avant toute redirection.
import { b64u, unb64u } from "../engine/pure";
import { signalerMaintenance } from "../maintenance/signal";
import { estDebit, noterDebit } from "../debit";

export type Net = { origin: string; fetch: typeof fetch };

export function netParDefaut(): Net {
  return { origin: globalThis.location?.origin ?? "", fetch: (...a) => globalThis.fetch(...a) };
}

/** Moyen de paiement, nom de l'API : la carte bancaire, en une fois (D42-121). */
export type Moyen = "carte";
export const MOYENS: readonly Moyen[] = ["carte"];
export type OffrePayante = "plus" | "pro";
/** Clé d'émission : d'une formule (jetons de partage) ou des appels (jetons d'appel, la même
 *  pour Plus et Pro ; décision du propriétaire du 6 décembre, campagne d'essais n° 30). */
export type UsageCle = OffrePayante | "appel";

/** Offre du serveur. Plus de régime de TVA (D42-53 : franchise en base, aucun réglage). */
export type OffreServeur = { moyens: Moyen[]; bientot: string[] };

/**
 * Débuts d'adresse des pages hébergées permises (conception §4.4), les mêmes que ceux du
 * prestataire côté serveur (Origines). Vide tant qu'aucun prestataire n'est choisi (D42-121) :
 * aucune redirection possible.
 */
export const ORIGINES: readonly string[] = [];

/** Adresse de redirection sûre : https, d'un prestataire de la liste, rien après l'origine qui sorte de son chemin. */
export function adresseSure(u: string, origines: readonly string[] = ORIGINES): boolean {
  if (u.length > 2048 || /[\u0000- \u007f-￿]/.test(u)) return false;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "" && origines.some((o) => u.startsWith(o) && u.length > o.length && url.origin + "/" === o);
}

type Obj = Record<string, unknown>;
const estObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const chaines = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Réseau figé : au-delà, une coupure, comme pour le compte (un appel attend son jeton). */
const DELAI_MS = 30_000;

async function appel(n: Net, route: string, init: RequestInit): Promise<Response | null> {
  try {
    const r = await n.fetch(`${n.origin}/api/payment${route}`, { ...init, credentials: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(DELAI_MS) });
    if (r.status === 429) await noterSiDebit(r);
    return r;
  } catch {
    return null;
  }
}

/** Refus 429 « rate » (limite générale des requêtes, 7 décembre) noté (debit.ts) ; le corps reste lisible. Rend vrai pour lui. */
async function noterSiDebit(r: Response): Promise<boolean> {
  const o = await json(r.clone());
  if (!estDebit(r.status, o?.error)) return false;
  const ra = Number(r.headers.get("Retry-After"));
  noterDebit(Number.isSafeInteger(o?.retry_after_s) ? (o?.retry_after_s as number) : Number.isFinite(ra) && ra > 0 ? ra : undefined);
  return true;
}

async function json(r: Response): Promise<Obj | null> {
  try {
    const o: unknown = await r.json();
    return estObj(o) ? o : null;
  } catch {
    return null;
  }
}

/** Offre du serveur ; null : paiement non ouvert sur ce serveur (aucun moyen), injoignable ou démo. */
export async function lireOffre(n: Net = netParDefaut()): Promise<OffreServeur | null> {
  const r = await appel(n, "", { method: "GET" });
  if (r === null || r.status !== 200) return null;
  const o = await json(r);
  if (o === null || o.v !== 1 || !chaines(o.moyens) || !chaines(o.bientot)) return null;
  // Paiement fermé sur ce serveur (P6 : 200 sans moyen, plus de 404) : comme une offre absente.
  if (o.moyens.length === 0) return null;
  return {
    moyens: o.moyens.filter((m): m is Moyen => (MOYENS as readonly string[]).includes(m)),
    bientot: o.bientot,
  };
}

/** Un achat = une période (un mois ou un an, de date à date) ; rien n'est reconduit (D42-44). */
export type Demande = { offre: OffrePayante; jours: 30 | 365; moyen: Moyen; renonciation: boolean };
/**
 * « compte » : session du compte absente ou échue (401 ; D42-65, une commande exige un compte) ;
 * « limite » : commandes de l'heure de la connexion ; « debit » : limite générale des requêtes
 * (429 « rate », 7 décembre).
 */
export type ErreurCommande = "refus" | "conflit" | "limite" | "debit" | "occupe" | "maintenance" | "prestataire" | "reseau" | "compte";
/** Preuve anti-robot ALTCHA (GET /api/captcha résolu), exigée par la commande. */
export type Preuve = { altcha: string; hp: string; shown_at: string };

const entetePass = (pass: Uint8Array<ArrayBuffer>) => {
  if (pass.length !== 32) throw new Error("pass_invalide");
  return { "X-Shh-Pass": b64u(pass) };
};

/**
 * Commande : adresse de la page hébergée du prestataire (déjà vérifiée), ou la raison du refus.
 * `session` : en-tête de la session du compte (account/api.ts, enteteSession), exigé par le
 * serveur depuis D42-65 ; seul account/session.svelte.ts appelle cette fonction (commanderOffre).
 */
export async function commander(pass: Uint8Array<ArrayBuffer>, d: Demande, preuve: Preuve, n: Net, session: Readonly<Record<string, string>>, origines: readonly string[] = ORIGINES): Promise<{ url: string } | { erreur: ErreurCommande }> {
  const r = await appel(n, "/order", {
    method: "POST",
    headers: { ...session, ...entetePass(pass), "Content-Type": "application/json" },
    body: JSON.stringify({
      offre: d.offre,
      jours: d.jours,
      moyen: d.moyen,
      renonciation: d.renonciation,
      altcha: preuve.altcha,
      hp: preuve.hp,
      shown_at: preuve.shown_at,
    }),
  });
  if (r === null) return { erreur: "reseau" };
  if (r.status === 200) {
    const o = await json(r);
    if (o !== null && typeof o.url === "string" && adresseSure(o.url, origines)) return { url: o.url };
    return { erreur: "prestataire" };
  }
  switch (r.status) {
    case 400:
      return { erreur: "refus" };
    case 401:
      return { erreur: "compte" };
    case 409:
      return { erreur: "conflit" };
    case 429:
      return { erreur: (await json(r))?.error === "rate" ? "debit" : "limite" };
    case 503: {
      // Redémarrage annoncé (D42-32) : aucune nouvelle commande d'ici la fin de la maintenance.
      const o = await json(r);
      signalerMaintenance(503, o);
      return { erreur: o?.error === "maintenance" ? "maintenance" : "occupe" };
    }
    default:
      return { erreur: "prestataire" };
  }
}

export type EtatPaiement = {
  etat: "attente" | "payee" | "non_aboutie" | "anomalie" | "revoquee" | "inconnue";
  offre: OffrePayante | null;
  /** Dernier jour du pass (AAAA-MM-JJ, UTC), exclu. */
  fin: string | null;
  droits: string[];
  /** D42-97 : jetons (10 Mo chacun) encore à obtenir du serveur dans la période en cours (pass payé seulement). */
  jetonsRestants?: number;
  /** D42-81 : jour (AAAA-MM-JJ, UTC) où cette réserve est remise à neuf (au plus `fin`). */
  recharge?: string;
  /** Décision du propriétaire du 6 décembre (campagne d'essais, n° 3) : jetons encore à obtenir
   *  aujourd'hui (limite du jour, jour de Paris ; au plus `jetonsRestants`). */
  jetonsJour?: number;
  /** OFFRES-12 : premier jour du pass (AAAA-MM-JJ, jour de Paris), imprimé tel quel par la note de vente. */
  debut?: string;
  /** OFFRES-16 : accès offert par l'exploitant (aucune commande, aucune note de vente). */
  offert?: boolean;
};
const ETATS: readonly EtatPaiement["etat"][] = ["attente", "payee", "non_aboutie", "anomalie", "revoquee", "inconnue"];

/** État du pass ; null si le serveur ne répond pas (réessayer plus tard). */
export async function lireEtat(pass: Uint8Array<ArrayBuffer>, n: Net = netParDefaut()): Promise<EtatPaiement | null> {
  const e = await lireEtatOuFerme(pass, n);
  return e === "ferme" ? null : e;
}

/** Comme lireEtat ; « ferme » : le serveur répond, mais sans paiement (route absente, 404 ;
 *  OFFRES-14, campagne d'essais du 6 décembre), à distinguer d'une panne. */
export async function lireEtatOuFerme(pass: Uint8Array<ArrayBuffer>, n: Net = netParDefaut()): Promise<EtatPaiement | "ferme" | null> {
  const r = await appel(n, "/status", { method: "POST", headers: entetePass(pass) });
  if (r?.status === 404) return "ferme";
  if (r === null || r.status !== 200) return null;
  const o = await json(r);
  if (
    o === null ||
    o.v !== 1 ||
    !(ETATS as readonly unknown[]).includes(o.etat) ||
    !(o.offre === null || o.offre === "plus" || o.offre === "pro") ||
    !(o.fin === null || (typeof o.fin === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.fin))) ||
    !chaines(o.droits)
  )
    return null;
  const e: EtatPaiement = { etat: o.etat as EtatPaiement["etat"], offre: o.offre as OffrePayante | null, fin: o.fin as string | null, droits: o.droits };
  // D42-81 : facultatifs (serveur plus ancien) ; ignorés s'ils sont mal formés.
  if (Number.isSafeInteger(o.jetons_restants) && (o.jetons_restants as number) >= 0 && typeof o.recharge === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.recharge)) {
    e.jetonsRestants = o.jetons_restants as number;
    e.recharge = o.recharge;
    if (Number.isSafeInteger(o.jetons_jour_restants) && (o.jetons_jour_restants as number) >= 0) e.jetonsJour = o.jetons_jour_restants as number;
  }
  // Campagne d'essais du 6 décembre : facultatifs (serveur plus ancien), ignorés s'ils sont mal formés.
  if (typeof o.debut === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.debut)) e.debut = o.debut;
  if (o.offert === true) e.offert = true;
  return e;
}

/**
 * Révocation par le porteur (suppression du compte, conception du paiement §5.6) : « ok » (révoqué,
 * déjà révoqué ou inconnu : le serveur répond pareil) ou « erreur » (réseau, limite, serveur).
 */
export async function revoquer(pass: Uint8Array<ArrayBuffer>, n: Net = netParDefaut()): Promise<"ok" | "erreur"> {
  const r = await appel(n, "/revoke", { method: "POST", headers: entetePass(pass) });
  return r?.status === 204 ? "ok" : "erreur";
}

// --- Jetons anonymes (conception du paiement §7) ---------------------------------------------

export type CleJetons = { jour: string; offre: UsageCle; spki: Uint8Array<ArrayBuffer> };

/** Clés publiques d'aujourd'hui à J+7 (S17 : comparées par jetons.ts à celles déjà vues) ; null si indisponibles. */
export async function lireCles(n: Net = netParDefaut()): Promise<{ emetteur: string; cles: CleJetons[] } | null> {
  const r = await appel(n, "/tokens/keys", { method: "GET" });
  if (r === null || r.status !== 200) return null;
  const o = await json(r);
  if (o === null || o.v !== 1 || typeof o.emetteur !== "string" || !Array.isArray(o.cles)) return null;
  // Émetteur épinglé (audit du 5 décembre) : l'hôte du site, comme le serveur le calcule (hôte de
  // SHH_ORIGIN, sans port). Un serveur qui servirait un émetteur propre à chaque acheteur, avec la
  // même clé, relierait l'achat à la dépense (SHA-256 du défi est en clair dans chaque jeton) ;
  // S17 ne compare que les clés.
  let hote: string;
  try {
    hote = new URL(n.origin).hostname;
  } catch {
    return null;
  }
  if (o.emetteur !== hote) return null;
  const cles: CleJetons[] = [];
  for (const c of o.cles as unknown[]) {
    if (!estObj(c) || typeof c.jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(c.jour) || (c.offre !== "plus" && c.offre !== "pro" && c.offre !== "appel") || typeof c.spki !== "string") return null;
    let spki: Uint8Array<ArrayBuffer>;
    try {
      spki = unb64u(c.spki);
    } catch {
      return null;
    }
    if (spki.length !== 342) return null;
    cles.push({ jour: c.jour, offre: c.offre, spki });
  }
  return { emetteur: o.emetteur, cles };
}

/**
 * Émission : réponses (signatures aveugles) aux demandes, dans l'ordre ; « aucun » : pass sans
 * jetons disponibles (révoqué, échu, réserve du mois épuisée) ; « limite_jour » : limite du jour
 * atteinte, de nouveau à minuit, heure de Paris (décision du propriétaire du 6 décembre, n° 3) ;
 * null : autre échec.
 */
export async function emettre(pass: Uint8Array<ArrayBuffer>, requetes: Uint8Array<ArrayBuffer>[], n: Net = netParDefaut()): Promise<{ offre: OffrePayante; reponses: Uint8Array<ArrayBuffer>[] } | "aucun" | "limite_jour" | null> {
  const r = await appel(n, "/tokens", {
    method: "POST",
    headers: { ...entetePass(pass), "Content-Type": "application/json" },
    body: JSON.stringify({ requetes: requetes.map((x) => b64u(x)) }),
  });
  if (r?.status === 409) return (await json(r))?.error === "limite_jour" ? "limite_jour" : "aucun";
  if (r === null || r.status !== 200) return null;
  const o = await json(r);
  if (o === null || (o.offre !== "plus" && o.offre !== "pro") || !chaines(o.reponses) || o.reponses.length !== requetes.length) return null;
  try {
    return { offre: o.offre, reponses: o.reponses.map((x) => unb64u(x)) };
  } catch {
    return null;
  }
}

/**
 * Émission d'UN jeton d'appel (campagne d'essais n° 30 : {"usage":"appel"}) : réponse (signature
 * aveugle) ; `{ limite }` : plafond du jour atteint pour ce pass (secondes jusqu'à minuit à
 * Paris) ; « aucun » : pass non valable ou sans appels ; null : autre échec.
 */
export async function emettreAppel(pass: Uint8Array<ArrayBuffer>, requete: Uint8Array<ArrayBuffer>, n: Net = netParDefaut()): Promise<{ reponse: Uint8Array<ArrayBuffer> } | { limite: number } | "aucun" | null> {
  const r = await appel(n, "/tokens", {
    method: "POST",
    headers: { ...entetePass(pass), "Content-Type": "application/json" },
    body: JSON.stringify({ usage: "appel", requetes: [b64u(requete)] }),
  });
  if (r === null) return null;
  if (r.status === 409) {
    const o = await json(r);
    if (o?.error === "limite_appels") return { limite: Number.isSafeInteger(o.retry_after_s) && (o.retry_after_s as number) > 0 ? (o.retry_after_s as number) : 3600 };
    return "aucun";
  }
  if (r.status !== 200) return null;
  const o = await json(r);
  if (o === null || o.offre !== "appel" || !chaines(o.reponses) || o.reponses.length !== 1) return null;
  try {
    return { reponse: unb64u(o.reponses[0]!) };
  } catch {
    return null;
  }
}

/** Défi anti-robot (GET /api/captcha) pour une commande : réponse brute et instant de réception. */
export type Defi = { challenge: Record<string, unknown>; shownAt: string; receivedAt: number };

/**
 * Lit un défi pour `commander` (la page Offres est une page
 * d'information, elle ne doit pas tirer le moteur de chiffrement par transfer/). Même origine
 * seulement (credentials: "same-origin"), sans redirection. « limite » : 429 (limite générale des requêtes de la
 * connexion, notée dans debit.ts) ; null : autre échec (réseau, réponse mal formée).
 */
export async function lireDefi(n: Net = netParDefaut()): Promise<Defi | "limite" | null> {
  let r: Response;
  try {
    r = await n.fetch(n.origin + "/api/captcha", { method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store" });
  } catch {
    return null;
  }
  if (r.status === 429) {
    await noterSiDebit(r);
    return "limite";
  }
  if (!r.ok) return null;
  let o: unknown;
  try {
    o = await r.json();
  } catch {
    return null;
  }
  const receivedAt = performance.now();
  if (typeof o !== "object" || o === null) return null;
  const { shown_at, ...challenge } = o as Record<string, unknown>;
  if (typeof shown_at !== "string" || shown_at.length > 512) return null;
  return { challenge, shownAt: shown_at, receivedAt };
}
