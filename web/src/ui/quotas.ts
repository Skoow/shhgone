// Barres de quota (demande du propriétaire du 9 décembre ; remplacent les cadrans ronds de D42-84
// et D42-89). Une barre montre ce qui est UTILISÉ : menthe d'ordinaire, ambre dès 80 %, rouge à
// 100 % (« Limite atteinte » et lien vers les offres). Quotas :
// - Gratuit : Envois du jour (sur 4 Go, D42-104 : Go de CETTE connexion, lus au serveur sans
//   session), Salons créés aujourd'hui (sur 1, D42-109), Fichiers des salons (sur 2 Go).
// - Plus, Pro : Envois du mois (150 ou 300 Go, estimés sur l'appareil sans requête : les lire au
//   serveur relierait le pass au compte), Envois du jour (15 ou 30 Go), Fichiers des salons (6 ou 10 Go).
// Usage inconnu de l'appareil (Envois du jour d'une offre payante, Fichiers des salons : seul le
// serveur les compte, et aucune route ne les dit) : la limite seule, sans barre ; jamais une barre
// vide qui laisserait croire à un usage nul.
// Utilisé par « Mes capacités » (style tableau), la page d'envoi et la création d'un salon (style ligne).
import { goDeJetons } from "../engine/pure";
import { formatClock, type Lang } from "../i18n/format";
import { t } from "../i18n/i18n.svelte";
import { GO_PAR_JOUR, PAID, PIECES_SALONS_GO, SALONS, type Formule } from "../limits";
import { dateParis, prochainMinuitParis } from "../jour-paris";

export type QuotaId = "jour" | "mois" | "salons" | "pieces";
export type Niveau = "normal" | "proche" | "atteint";

export type Quota = {
  id: QuotaId;
  lib: string;
  /** Utilisé et limite, dans la même unité ; utilisé null : inconnu sur cet appareil (pas de barre). */
  utilise: number | null;
  max: number;
  /** « 1,2 Go sur 4 Go », « 0 sur 1 » ; usage inconnu : « 4 Go par jour »… */
  valeur: string;
  /** Ligne secondaire courte (« De nouveau à 0 h 00 ») ou absente. */
  detail?: string;
  niveau: Niveau | null;
};

/** Seuils du propriétaire (9 décembre) : ambre dès 80 %, rouge à 100 %. */
export function niveauDe(utilise: number | null, max: number): Niveau | null {
  if (utilise === null || max <= 0) return null;
  if (utilise >= max) return "atteint";
  return utilise >= 0.8 * max ? "proche" : "normal";
}

/** Part utilisée, de 0 à 1 ; -1 si inconnue (pour comparer deux quotas). */
export const part = (q: Pick<Quota, "utilise" | "max">): number => (q.utilise === null || q.max <= 0 ? -1 : Math.min(1, Math.max(0, q.utilise / q.max)));

// D42-97 : Go au centième (1 jeton = 10 Mo).
const nombre = (n: number, lang: Lang) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(n);
/** Octets → Go (Gio) au centième inférieur : jamais plus que ce qui reste vraiment. */
const goDOctets = (octets: number) => Math.floor((octets / 1024 ** 3) * 100) / 100;
const leJour = (iso: string, lang: Lang) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const veille = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Heure, sur l'horloge de l'appareil, de la prochaine remise à zéro du jour : minuit à Paris. */
export function heureMinuitParis(lang: Lang, maintenant = Date.now()): string {
  return formatClock(prochainMinuitParis(maintenant), lang);
}

export type Usage = {
  /** Gratuit : octets encore possibles aujourd'hui depuis cette connexion (null : inconnu). */
  octetsJour?: number | null;
  /** Gratuit : plafond réel du jour dit par le serveur (ENVOI-1 ; null : 4 Go). */
  octetsMax?: number | null;
  /** Plus, Pro : jetons restants estimés et jour de la remise à neuf (null : inconnus). */
  go?: { reste: number; recharge: string; prochaine?: string | null } | null;
  /** Gratuit : salons créés aujourd'hui (jour de Paris) d'après la liste du compte (null : inconnu). */
  salonsAujourdhui?: number | null;
};

/** Tous les quotas d'une offre, dans l'ordre d'affichage. */
export function quotasDe(f: Formule, u: Usage, lang: Lang): Quota[] {
  const go = (n: number) => t("capa.go.n", { n: nombre(n, lang) });
  const sur = (a: string, b: string) => t("quota.sur", { u: a, max: b });
  const fait = (q: Omit<Quota, "niveau">): Quota => ({ ...q, niveau: niveauDe(q.utilise, q.max) });
  const pieces = fait({ id: "pieces", lib: t("quota.pieces"), utilise: null, max: PIECES_SALONS_GO[f], valeur: t("quota.total", { max: go(PIECES_SALONS_GO[f]) }) });
  const minuit = t("capa.heure", { heure: heureMinuitParis(lang) });
  if (f === "free") {
    const max = u.octetsMax == null ? GO_PAR_JOUR : Math.min(GO_PAR_JOUR, goDOctets(u.octetsMax));
    const reste = u.octetsJour == null ? null : Math.max(0, Math.min(goDOctets(u.octetsJour), max));
    const utilise = reste === null ? null : Math.round((max - reste) * 100) / 100;
    const n = u.salonsAujourdhui ?? null;
    const salons = SALONS.free.parJour;
    return [
      fait({ id: "jour", lib: t("quota.jour"), utilise, max, valeur: utilise === null ? t("quota.parJour", { max: go(max) }) : sur(go(utilise), go(max)), detail: minuit }),
      fait({ id: "salons", lib: t("quota.salons"), utilise: n === null ? null : Math.min(n, salons), max: salons, valeur: n === null ? t("quota.parJour", { max: String(salons) }) : sur(String(Math.min(n, salons)), String(salons)), detail: n !== null && n >= salons ? minuit : undefined }),
      pieces,
    ];
  }
  const max = PAID[f].goMois;
  const reste = u.go == null ? null : Math.min(max, goDeJetons(u.go.reste));
  const utilise = reste === null ? null : Math.max(0, Math.round((max - reste) * 100) / 100);
  // OFFRES-8 : plus de remise à neuf avant la fin de l'offre : « Offre jusqu'au … inclus ».
  const retour = u.go ? (u.go.prochaine === null ? t("capa.fin", { date: leJour(veille(u.go.recharge), lang) }) : t("capa.date", { date: leJour(u.go.recharge, lang) })) : undefined;
  return [
    fait({ id: "mois", lib: t("quota.mois"), utilise, max, valeur: utilise === null ? t("quota.total", { max: go(max) }) : sur(go(utilise), go(max)), detail: retour }),
    // Décision du 6 décembre (n° 3) : au plus un dixième du mois par jour ; usage du jour compté au serveur seulement.
    fait({ id: "jour", lib: t("quota.jour"), utilise: null, max: max / 10, valeur: t("quota.parJour", { max: go(max / 10) }) }),
    pieces,
  ];
}

/** Page d'envoi : « Envois du jour », plus « Envois du mois » s'il est plus près de sa limite. */
export function quotasEnvoi(qs: readonly Quota[]): Quota[] {
  const jour = qs.find((q) => q.id === "jour");
  const mois = qs.find((q) => q.id === "mois");
  if (!jour) return mois ? [mois] : [];
  return mois && part(mois) > part(jour) ? [jour, mois] : [jour];
}

/** Salons créés aujourd'hui (jour de Paris) d'après les dates de création de la liste du compte. */
export function salonsDuJour(crees: readonly { cree: number }[], maintenant = Date.now()): number {
  const auj = dateParis(maintenant);
  return crees.filter((s) => Number.isFinite(s.cree) && dateParis(s.cree) === auj).length;
}
