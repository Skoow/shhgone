// Textes des erreurs des pages du compte (conception compte §12, §21.15 ; conception du compte par
// passkey §3) : une erreur du module de compte (CompteError du serveur, ou code de l'appareil)
// devient le message exact, rattaché à son champ quand il en a un. Rien d'autre que des textes
// fixes et des nombres : jamais le pseudo, la clé ni la réponse brute du serveur.
// Annulation de la feuille de passkey (« annule ») : AUCUN message (conception §3).
import { formatClock, formatDuration } from "../../i18n/format";
import { getLang, t, type Key } from "../../i18n/i18n.svelte";
import { texteBandeau } from "../../maintenance/etat.svelte";

export type Erreur = { champ?: "cle"; texte: string };
/**
 * Où l'erreur arrive, compte fermé (« connexion » par passkey, « cle ») ou ouvert (« parametres », « confirmer » par la
 * clé) : `identifiants` et les limites ne se disent pas de la même façon.
 */
export type Moment = "connexion" | "cle" | "parametres" | "confirmer";

const CHAMP_CODE: Record<string, Key> = {
  cle_recup_longueur: "account.err.cle",
  cle_recup_caractere: "account.err.cle",
  cle_recup_controle: "account.err.cle",
  cle_autre_compte: "account.err.cleAutre",
};

const ILLISIBLE = new Set(["coffre_illisible", "coffre_recule", "coffre_version", "enveloppe_invalide"]);

/** Code d'une erreur (serveur ou appareil), ou "" si ce n'en est pas une connue. */
export function codeDe(e: unknown): string {
  if (e instanceof Error && typeof (e as { code?: unknown }).code === "string") return (e as unknown as { code: string }).code;
  return e instanceof Error ? e.message : "";
}

/** La personne a fermé la feuille de passkey : rien à dire. */
export const annulee = (e: unknown): boolean => codeDe(e) === "annule";

/** Caractères d'une clé de récupération (moteur : RECUP_TEXTE_LEN, sans blancs ni tirets ; 27 pour une ancienne clé). */
const CLE_LEN = 32;

/**
 * `saisie` : la clé tapée, pour dire « vide » ou « il manque n caractères » plutôt que « mal
 * recopiée » (campagne d'essais du 6 décembre, COMPTE-18) ; même comptage que le moteur
 * (blancs et tirets retirés). Rien de la saisie n'est gardé ni affiché.
 */
export function erreur(e: unknown, moment: Moment, saisie?: string): Erreur {
  const code = codeDe(e);
  const x = e as { retryAfterS?: number };
  if (code === "cle_recup_longueur" && saisie !== undefined) {
    const n = [...saisie].filter((c) => !/[\s\-‐-—−]/u.test(c)).length;
    if (n === 0) return { champ: "cle", texte: t("account.err.cle.vide") };
    if (n < CLE_LEN) return { champ: "cle", texte: t("account.err.cle.manque", { n: CLE_LEN - n }) };
  }
  const mapped = CHAMP_CODE[code];
  if (mapped) return { champ: "cle", texte: t(mapped) };
  switch (code) {
    case "identifiants":
      if (moment === "cle") return { champ: "cle", texte: t("account.err.cleInconnue") };
      if (moment === "confirmer") return { champ: "cle", texte: t("account.confirm.cleAutre") };
      return { texte: t(moment === "connexion" ? "account.err.identifiants" : "account.confirm.passkeyAutre") };
    // Compte banni, signature ou clé vérifiée par le serveur (D42-61, D42-167).
    case "banni": {
      const ban = (e as { ban?: { id: string; motif: number; efface?: string } }).ban;
      if (!ban) break;
      const p = { id: ban.id, motif: t(`report.cat.${ban.motif}` as Key) };
      return { texte: ban.efface ? t("account.err.banni", { ...p, date: jourLong(ban.efface) }) : t("account.err.banni.efface", p) };
    }
    case "not_found":
    case "aucune_etape":
      return { texte: t("account.err.etape") };
    // Limite générale des requêtes de la connexion (429 « rate », 7 décembre) : jamais « Trop de tentatives ».
    case "rate":
      return { texte: t("err.rate", { duration: formatDuration(x.retryAfterS ?? 60, getLang()) }) };
    case "limit":
    case "limite":
      // Connexion (décision du propriétaire du 15 décembre) : 20 échecs par heure ; au-delà, l'heure
      // du prochain essai, arrondie à la minute au-dessus ; clé de récupération : les essais ;
      // paramètres : les modifications du compte (7 décembre : chaque refus dit ce qui bloque).
      if (moment === "connexion")
        return { texte: t("account.err.limit.connexion", { heure: formatClock(Math.ceil((Date.now() + (x.retryAfterS ?? 60) * 1000) / 60_000) * 60_000, getLang()) }) };
      return { texte: t(moment === "cle" || moment === "confirmer" ? "account.err.limit.cle" : "account.err.limit", { duration: formatDuration(x.retryAfterS ?? 60, getLang()) }) };
    case "busy":
      return { texte: t("account.err.busyAutre") };
    case "reseau":
      return { texte: t("account.err.reseau") };
    case "closed":
      return { texte: t("ferme.title") };
    case "maintenance":
      return { texte: texteBandeau() || t("account.err.busyAutre") };
    case "recent":
      return { texte: t("account.reauth.needed") };
    case "sans_passkey":
      return { texte: t("account.passkeys.none") };
    case "attente":
      return { texte: t("account.err.attente") };
    case "demande":
      return { texte: t("account.err.demande") };
    case "derniere":
      return { texte: t("account.confirm.last") };
    case "passkeys_max":
      return { texte: t("account.passkeys.max") };
    case "deja_enregistree":
      return { texte: t("account.passkeys.deja") };
    case "webauthn_absent":
      return { texte: t("account.nopasskey") };
    case "webauthn_echec":
    case "options_invalides":
      return { texte: t("account.err.passkey") };
    // Preuve anti-robot (routes/compte/preuve.ts) : calcul impossible sur l'appareil, ou défi refusé.
    case "pow_indisponible":
    case "pow_echec":
      return { texte: t("err.captcha.local") };
    case "preuve_invalide":
      return { texte: t("err.captcha") };
  }
  // Coffre plus ancien que celui déjà vu ici (décision du propriétaire du 6 décembre, n° 12).
  if (code === "coffre_recule") return { texte: t("account.err.recule") };
  if (ILLISIBLE.has(code)) return { texte: t("account.err.coffre") };
  return { texte: t("account.err.autre") };
}

/** « 2026-11-21 » → « 21 novembre » (année ajoutée si ce n'est pas l'année en cours). */
export function jourLong(iso: string, now = new Date()): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const year = d.getUTCFullYear() !== now.getUTCFullYear();
  return new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(d);
}

/** Secondes Unix → « 31 décembre à 14:05 », heure de l'appareil. */
export const momentLong = (s: number): string => new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(s * 1000)).replace(/^(\d+) /u, "$1\u00a0");

/** « 2026-11 » → « novembre 2026 ». */
export function moisLong(m: string): string {
  const d = new Date(`${m}-01T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? m : new Intl.DateTimeFormat(getLang(), { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/** « 2026-12-30T16:48Z » → « aujourd'hui à 17:48 », « hier à 9:05 », sinon « 21 novembre à 17:48 », à l'heure d'ici. */
export function momentProche(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const jour = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const n = Math.round((jour(d) - jour(now)) / 86_400_000);
  const heure = new Intl.DateTimeFormat(getLang(), { hour: "numeric", minute: "2-digit" }).format(d);
  const an = d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
  const quand = n >= -1 ? new Intl.RelativeTimeFormat(getLang(), { numeric: "auto" }).format(Math.min(n, 0), "day") : new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", ...an }).format(d);
  return t("account.phone.at", { jour: quand, heure });
}
