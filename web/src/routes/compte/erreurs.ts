// Textes des erreurs des pages du compte (conception compte §12, §21.15 ; conception du compte par
// passkey §3) : une erreur du module de compte (CompteError du serveur, ou code de l'appareil)
// devient le message exact, rattaché à son champ quand il en a un. Rien d'autre que des textes
// fixes et des nombres : jamais le pseudo, la clé ni la réponse brute du serveur.
// Annulation de la feuille de passkey (« annule ») : AUCUN message (conception §3).
import { formatClock, formatDayTime, formatDuration } from "../../i18n/format";
import { getLang, t, type Key } from "../../i18n/i18n.svelte";
import { texteBandeau } from "../../maintenance/etat.svelte";
import { texteDebit } from "../../ui/debit-texte";

export type Champ = "pseudo" | "cle" | "photo" | "nom";
export type Erreur = { champ?: Champ; texte: string };
/** Où l'erreur arrive : `identifiants` ne se dit pas de la même façon pour une passkey et pour une clé. */
export type Moment = "inscription" | "connexion" | "cle" | "parametres";

const CHAMP_CODE: Record<string, [Champ, Parameters<typeof t>[0]]> = {
  pseudo_longueur: ["pseudo", "account.err.pseudoLongueur"],
  pseudo_caracteres: ["pseudo", "account.err.pseudoCaracteres"],
  pseudo_reserve: ["pseudo", "account.err.pseudoReserve"],
  pseudo_pris: ["pseudo", "account.pseudo.taken"],
  photo_illisible: ["photo", "account.photo.err"],
  cle_recup_longueur: ["cle", "account.err.cle"],
  cle_recup_caractere: ["cle", "account.err.cle"],
  cle_recup_controle: ["cle", "account.err.cle"],
  cle_autre_compte: ["cle", "account.err.cleAutre"],
};

const LIMITE = {
  inscription: "account.err.limit.inscription",
  cle: "account.err.limit.cle",
  parametres: "account.err.limit",
} as const satisfies Record<Exclude<Moment, "connexion">, Parameters<typeof t>[0]>;

const ILLISIBLE = new Set(["coffre_illisible", "coffre_recule", "coffre_version", "enveloppe_invalide"]);

/** Code d'une erreur (serveur ou appareil), ou "" si ce n'en est pas une connue. */
export function codeDe(e: unknown): string {
  if (e instanceof Error && typeof (e as { code?: unknown }).code === "string") return (e as unknown as { code: string }).code;
  if (e instanceof Error && e.name === "LimitError") return (e as { debit?: unknown }).debit === true ? "rate" : "limit";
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
  if (mapped) return { champ: mapped[0], texte: t(mapped[1]) };
  switch (code) {
    case "identifiants":
      return moment === "cle" ? { champ: "cle", texte: t("account.err.cleInconnue") } : { texte: t("account.err.identifiants") };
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
      return { texte: texteDebit(x.retryAfterS) };
    case "limit":
    case "limite":
      // Connexion (décision du propriétaire du 15 décembre) : 20 échecs par heure ; au-delà, l'heure
      // du prochain essai, arrondie à la minute au-dessus. Inscription : la limite porte sur les
      // comptes créés depuis la connexion (essais du 28 novembre : « Trop de tentatives » ne disait
      // ni quoi, ni que tout un réseau compte ensemble). Clé de récupération : les essais ;
      // paramètres : les modifications du compte (7 décembre : chaque refus dit ce qui bloque).
      if (moment === "connexion")
        return { texte: t("account.err.limit.connexion", { heure: formatClock(Math.ceil((Date.now() + (x.retryAfterS ?? 60) * 1000) / 60_000) * 60_000, getLang()) }) };
      return { texte: t(LIMITE[moment], { duration: formatDuration(x.retryAfterS ?? 60, getLang()) }) };
    case "busy":
      return { texte: t(moment === "inscription" ? "account.err.busy" : "account.err.busyAutre") };
    case "reseau":
      return { texte: t("account.err.reseau") };
    case "maintenance":
      return { texte: texteBandeau() || t("account.err.busy") };
    case "recent":
    case "sans_passkey":
      return { texte: t("account.reauth.needed") };
    // Nouvel appareil (D42-119) : refusé par l'appareil habituel, une autre demande en cours, ou pause après un refus.
    case "appareil_refuse":
    case "demande_en_cours":
      return { texte: t(code === "appareil_refuse" ? "account.err.appareil_refuse" : "account.err.demande_en_cours") };
    case "pause_appareil": {
      const fin = (e as { fin?: number }).fin;
      return { texte: fin ? t("account.err.pause_appareil", { date: formatDayTime(fin * 1000, getLang()) }) : t("account.err.pause_appareil.court") };
    }
    case "derniere":
      return { texte: t("account.passkeys.last") };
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

/** « 2026-11 » → « novembre 2026 ». */
export function moisLong(m: string): string {
  const d = new Date(`${m}-01T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? m : new Intl.DateTimeFormat(getLang(), { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}
