// Données des deux seuls cadrans qui se consomment (D42-89, demande du propriétaire du
// 3 décembre) : partages (Gratuit : partages restants du jour de CETTE connexion, lus au serveur
// par GET /api/shares/day-left sans session) ou Go (Plus, Pro : Go restants estimés sur
// l'appareil, sans requête : les lire au serveur relierait le pass au compte), et salons ouverts
// (reste = salons ouverts à la fois de l'offre − salons ouverts, lus dans GET /api/account).
// Utilisé par « Mes capacités » (Paramètres), la page d'envoi et la page Salons : mêmes textes.
import { goDeJetons } from "../engine/pure";
import { formatClock, type Lang } from "../i18n/format";
import { t } from "../i18n/i18n.svelte";
import { CREATES_PER_DAY, PAID, type Formule } from "../limits";
import { prochainMinuitParis } from "../jour-paris";

export type CadranDonnees = {
  id: "partages" | "go" | "salons";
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

function phrase(lib: string, reste: string | null, max: string, retour?: string): string {
  if (reste === null) return t("capa.sr.inconnu", { lib, max });
  // Point final, sauf si le retour finit déjà par un point (« 3 janv. »).
  return `${t("capa.sr", { lib, reste, max })}${retour ? ` ${retour}${retour.endsWith(".") ? "" : "."}` : ""}`;
}

/**
 * Cadran des partages (Gratuit) ou des Go (Plus, Pro). `creations` : partages gratuits encore
 * possibles aujourd'hui depuis cette connexion (null : inconnu) ; `go` : jetons restants estimés
 * et jour de la remise à neuf (null : inconnus).
 */
export function cadranPartages(f: Formule, creations: number | null, go: { reste: number; recharge: string } | null, lang: Lang): CadranDonnees {
  if (f === "free") {
    const max = CREATES_PER_DAY;
    const reste = creations === null ? null : Math.max(0, Math.min(creations, max));
    const retour = t("capa.heure", { heure: heureMinuitParis(lang) });
    const lib = t("capa.partages");
    return {
      id: "partages",
      lib,
      reste,
      max,
      texteReste: reste === null ? "—" : String(reste),
      details: reste === null ? [t("capa.limite", { max: String(max) })] : [t("capa.utilises", { n: max - reste, max }), retour],
      texte: phrase(lib, reste === null ? null : String(reste), String(max), retour),
    };
  }
  const max = PAID[f].goMois;
  const reste = go === null ? null : Math.min(max, goDeJetons(go.reste));
  const lib = t("capa.go");
  const retour = go ? t("capa.date", { date: leJour(go.recharge, lang) }) : undefined;
  // « 300 Go » / « 300 GB » : nombre et unité jamais séparés (espace insécable de la langue).
  const enGo = (n: number) => t("capa.go.n", { n: nombre(n, lang) });
  const maxTexte = enGo(max);
  return {
    id: "go",
    lib,
    reste,
    max,
    texteReste: reste === null ? "—" : nombre(reste, lang),
    unite: t("capa.go.unite"),
    details: reste === null ? [t("capa.limite", { max: maxTexte })] : [t("capa.go.utilises", { go: enGo(Math.max(0, max - reste)), max: maxTexte }), ...(retour ? [retour] : [])],
    texte: phrase(lib, reste === null ? null : enGo(reste), maxTexte, retour),
  };
}

/** Cadran des salons ouverts : limite de l'offre (serveur) moins les salons ouverts ; null : état pas encore lu. */
export function cadranSalons(etat: { limites: { salons: number }; salonsActifs: number } | null): CadranDonnees {
  const lib = t("capa.salons");
  if (!etat) return { id: "salons", lib, reste: null, max: 0, texteReste: "—", details: [], texte: t("capa.sr.inconnu", { lib, max: "—" }) };
  const max = etat.limites.salons;
  const ouverts = Math.max(0, Math.min(etat.salonsActifs, max));
  const reste = max - ouverts;
  return {
    id: "salons",
    lib,
    reste,
    max,
    texteReste: String(reste),
    details: [t("capa.ouverts", { n: ouverts, max })],
    texte: phrase(lib, String(reste), String(max)),
  };
}
