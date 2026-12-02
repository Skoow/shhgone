// Note de vente faite sur l'appareil, après un paiement reçu (conception du paiement §9.3, S4).
// Rien ne part au serveur : la note est assemblée ici, à partir du pass gardé sur cet appareil
// (offre, durée, moyen, date de commande) et de l'état du pass (fin de la période). Le serveur ne
// garde ni identité, ni montant, et n'apprend pas qu'une note a été faite. Le lieu de l'acheteur
// n'est ni demandé ni gardé (D42-45) : la note n'en dit rien. TVA (D42-53, 1er décembre 2026) :
// le vendeur est en franchise en base (art. 293 B du CGI), sans réglage : prix sans TVA, mention
// légale de la franchise, ni ventilation, ni taux, ni numéro de TVA intracommunautaire.
//
// Mentions du vendeur qui dépendent (nom, adresse, SIREN,
// numéro de la série continue) : « [À COMPLÉTER] » tant qu'il ne les a pas fournies (conception
// §13). Limite écrite : une série de numéros continue exige un registre tenu par le vendeur ;
// la note porte une référence unique tirée sur l'appareil, pas un numéro de cette série.
//
// Document HTML autonome : aucune ressource externe, aucun script, toutes les valeurs échappées,
// en français (langue des mentions légales), imprimable en PDF depuis le navigateur. Pas de CSP
// dans le fichier : la règle de check-dist (aucune balise CSP dans un build de production, trace
// de la démo) l'interdit ; rien dans la note n'en a besoin (aucun code, aucune adresse).
import { PAID } from "../limits";
import type { Moyen, OffrePayante } from "./api";

/**
 * Mentions du vendeur, entrepreneur individuel : nom suivi de « EI » (C. com.
 * R526-26), adresse, SIREN (conception §13) ; « [À COMPLÉTER : …] » tant qu'il ne les a pas
 * fournies (liste figée par routes/pages/content.test.ts, EMPLACEMENTS).
 */
export const VENDEUR = {
  nom: "[À COMPLÉTER : prénom et nom du vendeur] EI",
  adresse: "[À COMPLÉTER : adresse du vendeur]",
  siren: "[À COMPLÉTER : SIREN]",
  numero: "[À COMPLÉTER : numéro de la série continue des factures du vendeur]",
} as const;

export type NoteDonnees = {
  /** Identifiant de l'enregistrement du pass sur l'appareil (aléatoire, sans lien avec le pass). */
  id: string;
  offre: OffrePayante;
  /** Identifiant de la période : 30 = un mois, 365 = un an (de date à date, D42-43). */
  jours: 30 | 365;
  /** Moyen du paiement : la cryptomonnaie seulement (D42-44). */
  moyen: Moyen;
  /** Date de la commande (millisecondes). */
  cree: number;
  /** Dernier jour du pass, exclu (AAAA-MM-JJ, UTC), donné par le serveur. */
  fin: string;
  /** Date de la note (millisecondes). */
  maintenant: number;
};

/** Prix en centimes, sans TVA (franchise, D42-53) : celui de la page Offres (le serveur facture le même, offres.go). */
export function prix(offre: OffrePayante, jours: 30 | 365): number {
  return (jours === 30 ? PAID[offre].month : PAID[offre].year) * 100;
}

const eur = (c: number) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, "0")} €`;
const jour = (ms: number) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(ms));
const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NOMS: Record<OffrePayante, string> = { plus: "Shhgone Plus", pro: "Shhgone Pro" };
// Prestataire du paiement nommé (D42-54) : OxaPay, seul moyen.
const MOYENS: Record<Moyen, string> = { crypto: "cryptomonnaie, par OxaPay" };
const JOUR_MS = 86400000;
/** Conditions de vente (page Conditions d'utilisation), en texte : la note n'a aucun lien. */
export const CONDITIONS_URL = "https://shhgone.com/terms";

/** Référence unique de la note, tirée sur l'appareil (pas un numéro de la série continue). */
export const reference = (d: Pick<NoteDonnees, "id" | "cree">) =>
  `SG-${new Date(d.cree).toISOString().slice(0, 10).replaceAll("-", "")}-${d.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 10).toUpperCase()}`;

/** Nom du fichier téléchargé. */
export const nomFichier = (d: Pick<NoteDonnees, "maintenant">) => `note-de-vente-shhgone-${new Date(d.maintenant).toISOString().slice(0, 10)}.html`;

/** Lignes de la note (texte, sans HTML) : testées telles quelles, puis mises en page. */
export function lignes(d: NoteDonnees): { titre: string; vendeur: string[]; vente: [string, string][]; mentions: string[] } {
  const montant = prix(d.offre, d.jours);
  const finMs = Date.parse(d.fin + "T00:00:00Z");
  // Période de date à date (D42-43) : un mois ou un an du calendrier avant la fin, au quantième
  // de la commande (le 31 : dernier jour des mois plus courts), comme le serveur (ajouterMois).
  const f = new Date(finMs);
  const mois = f.getUTCFullYear() * 12 + f.getUTCMonth() - (d.jours === 30 ? 1 : 12);
  const dernier = new Date(Date.UTC(Math.floor(mois / 12), (mois % 12) + 1, 0)).getUTCDate();
  const debutMs = Date.UTC(Math.floor(mois / 12), mois % 12, Math.min(new Date(d.cree).getUTCDate(), dernier));
  const vente: [string, string][] = [
    ["Numéro", VENDEUR.numero],
    ["Référence", reference(d)],
    ["Date de la note", jour(d.maintenant)],
    ["Date de la commande", jour(d.cree)],
    ["Client", "particulier ; Shhgone ne recueille pas son identité (nom porté à sa demande seulement)"],
    ["Désignation", `${NOMS[d.offre]}, ${d.jours === 30 ? "1 mois" : "1 an"}, paiement unique`],
    ["Période", `du ${jour(debutMs)} au ${jour(finMs - JOUR_MS)} inclus`],
    ["Quantité", "1"],
    ["Moyen de paiement", MOYENS[d.moyen]],
    // Franchise en base (D42-53) : un seul prix, sans TVA ; ni HT, ni TTC, ni taux.
    ["Prix", eur(montant)],
    ["Total", eur(montant)],
  ];
  const mentions = [
    "TVA non applicable, art. 293 B du CGI.",
    "Paiement reçu : rien ne reste dû.",
    "Paiement unique : aucune reconduction, rien n'est prélevé ensuite.",
    // D42-56 : confirmation sur support durable de la case d'achat (exécution immédiate et
    // renonciation expresse au droit de rétractation).
    "Exécution immédiate demandée et renonciation expresse au droit de rétractation par le client.",
    `Conditions de vente : ${CONDITIONS_URL}`,
    "Note établie sur l'appareil du client à partir de sa commande ; le vendeur tient son propre registre des ventes.",
  ];
  const vendeur = [VENDEUR.nom, VENDEUR.adresse, `SIREN : ${VENDEUR.siren}`];
  return { titre: "Note de vente", vendeur, vente, mentions };
}

/** Document HTML autonome (aucune ressource externe, aucun script). */
export function noteHtml(d: NoteDonnees): string {
  const l = lignes(d);
  const lignesVente = l.vente.map(([k, v]) => `<tr><th scope="row">${echapper(k)}</th><td>${echapper(v)}</td></tr>`).join("\n");
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${echapper(l.titre)} ${echapper(reference(d))}</title>
<style>
body { font: 15px/1.5 system-ui, sans-serif; color: #111; background: #fff; max-width: 42rem; margin: 2rem auto; padding: 0 1rem; }
h1 { font-size: 1.4rem; margin: 0 0 1rem; }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
th, td { text-align: left; vertical-align: top; padding: .35rem .5rem; border-bottom: 1px solid #ddd; }
th { width: 40%; font-weight: 600; }
.vendeur { margin: 0; }
ul { padding-left: 1.2rem; }
</style>
</head>
<body>
<h1>${echapper(l.titre)}</h1>
<p class="vendeur">${l.vendeur.map(echapper).join("<br>")}</p>
<table>
${lignesVente}
</table>
<ul>
${l.mentions.map((m) => `<li>${echapper(m)}</li>`).join("\n")}
</ul>
</body>
</html>
`;
}

/** Téléchargement sur l'appareil (lien <a download> sur un Blob, révoqué après une minute). */
export function telechargerNote(d: NoteDonnees): void {
  const url = URL.createObjectURL(new Blob([noteHtml(d)], { type: "text/html;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier(d);
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
