// Données des deux seuls cadrans qui se consomment (D42-89, demande du propriétaire du
// 3 décembre) : Go du jour (Gratuit, D42-104 : Go restants du jour de CETTE connexion, lus au
// serveur par GET /api/shares/day-left sans session) ou Go du mois (Plus, Pro : Go restants
// estimés sur l'appareil, sans requête : les lire au serveur relierait le pass au compte). Plus de
// cadran des salons ouverts (D42-109, 8 décembre : plus de limite de salons ouverts à la fois).
// Utilisé par « Mes capacités » (Paramètres), la page d'envoi et la page Salons : mêmes textes.
import { goDeJetons } from "../engine/pure";
import { formatClock, type Lang } from "../i18n/format";
import { t } from "../i18n/i18n.svelte";
import { GO_PAR_JOUR, PAID, type Formule } from "../limits";
import { prochainMinuitParis } from "../jour-paris";

export type CadranDonnees = {
  id: "partages" | "go";
  lib: string;
  reste: number | null;
  max: number;
  texteReste: string;
  unite?: string;
  details: string[];
  texte: string;
};

// D42-97 : Go au centième (1 jeton = 10 Mo).
const nombre = (n: number, lang: Lang) => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(n);

/**
 * Heure, sur l'horloge de l'appareil, de la prochaine remise à zéro des compteurs du jour : minuit
 * à Paris (point 14 ; « 0 h 00 » à Paris, « 23 h 00 » à Londres l'hiver).
 */
export function heureMinuitParis(lang: Lang, maintenant = Date.now()): string {
  return formatClock(prochainMinuitParis(maintenant), lang);
}

/** « 2027-01-03 » → « 3 janv. » (jour de la remise à neuf, UTC). */
const leJour = (iso: string, lang: Lang) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
/** Veille d'un jour AAAA-MM-JJ (dernier jour d'une offre dont la fin est exclue). */
const veille = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

function phrase(lib: string, reste: string | null, max: string, retour?: string): string {
  if (reste === null) return t("capa.sr.inconnu", { lib, max });
  // Point final, sauf si le retour finit déjà par un point (« 3 janv. »).
  return `${t("capa.sr", { lib, reste, max })}${retour ? ` ${retour}${retour.endsWith(".") ? "" : "."}` : ""}`;
}

/** Octets → Go (Gio) au centième inférieur : jamais plus que ce qui reste vraiment. */
const goDOctets = (octets: number) => Math.floor((octets / 1024 ** 3) * 100) / 100;

/**
 * Cadran des Go : du jour en gratuit (D42-104, 4 Go par jour et par connexion), du mois en Plus
 * et Pro. `octetsJour` : octets gratuits encore possibles aujourd'hui depuis cette connexion
 * (null : inconnu) ; `go` : jetons restants estimés et jour de la remise à neuf (null : inconnus) ;
 * `octetsMax` : plafond réel du jour dit par le serveur (campagne d'essais, ENVOI-1 : plus bas que
 * 4 Go sur un petit serveur ; absent ou null : 4 Go). Jamais « utilisés » calculés sur 4 Go quand
 * le plafond est plus bas.
 */
export function cadranPartages(f: Formule, octetsJour: number | null, go: { reste: number; recharge: string; prochaine?: string | null } | null, lang: Lang, octetsMax: number | null = null): CadranDonnees {
  // « 300 Go » / « 300 GB » : nombre et unité jamais séparés (espace insécable de la langue).
  const enGo = (n: number) => t("capa.go.n", { n: nombre(n, lang) });
  if (f === "free") {
    const max = octetsMax === null ? GO_PAR_JOUR : Math.min(GO_PAR_JOUR, goDOctets(octetsMax));
    const reste = octetsJour === null ? null : Math.max(0, Math.min(goDOctets(octetsJour), max));
    const retour = t("capa.heure", { heure: heureMinuitParis(lang) });
    const lib = t("capa.partages");
    const maxTexte = enGo(max);
    return {
      id: "partages",
      lib,
      reste,
      max,
      texteReste: reste === null ? "—" : nombre(reste, lang),
      unite: t("capa.go.unite"),
      details: reste === null ? [t("capa.limite", { max: maxTexte })] : [t("capa.go.utilises", { go: enGo(Math.round((max - reste) * 100) / 100), max: maxTexte }), retour],
      texte: phrase(lib, reste === null ? null : enGo(reste), maxTexte, retour),
    };
  }
  const max = PAID[f].goMois;
  const reste = go === null ? null : Math.min(max, goDeJetons(go.reste));
  const lib = t("capa.go");
  // OFFRES-8 (campagne d'essais du 6 décembre) : plus de remise à neuf avant la fin de l'offre
  // (`prochaine` null) : « Offre jusqu'au … inclus », pas « Remis à neuf le … ».
  const retour = go ? (go.prochaine === null ? t("capa.fin", { date: leJour(veille(go.recharge), lang) }) : t("capa.date", { date: leJour(go.recharge, lang) })) : undefined;
  const maxTexte = enGo(max);
  // Décision du propriétaire du 6 décembre (campagne d'essais, n° 3) : limite du jour annoncée.
  const jour = t("capa.jour", { max: enGo(max / 10) });
  return {
    id: "go",
    lib,
    reste,
    max,
    // OFFRES-8 : à partir de 10 Go, entier inférieur (le chiffre tient dans le petit cadran ; jamais plus que le vrai reste).
    texteReste: reste === null ? "—" : nombre(reste >= 10 ? Math.floor(reste) : reste, lang),
    unite: t("capa.go.unite"),
    details: reste === null ? [t("capa.limite", { max: maxTexte }), jour] : [t("capa.go.utilises", { go: enGo(Math.max(0, max - reste)), max: maxTexte }), ...(retour ? [retour] : []), jour],
    texte: phrase(lib, reste === null ? null : enGo(reste), maxTexte, retour),
  };
}
